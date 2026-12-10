"""Downloads the Xbox app is doing: which game, and how far along, to the byte.

Two places, neither of which needs administrator rights:
- Gaming Services keeps a record per install in HKLM\\SOFTWARE\\Microsoft\\GamingServices\\StreamingCheckpoints: JSON
  with the package, its state ("Running"), the Store id and the total size. Its own "StreamedBytes" stays at 0 while
  the download runs, so it says which game, not how far.
- Windows downloads the game through Delivery Optimization (the service Windows Update uses), which counts every byte.
  Its figures come from the Get-DeliveryOptimizationStatus command. Junction keeps one PowerShell running for that while
  an Xbox download is under way (starting one every couple of seconds would be slow), and stops it afterwards.
Delivery Optimization names files, not games: the download is the one whose size matches the install's.
"""
import json
import logging
import os
import subprocess
import threading
import time
import winreg

CHECKPOINTS = r"SOFTWARE\Microsoft\GamingServices\StreamingCheckpoints"
SIZE_MATCH = 0.002   # Gaming Services' total and Delivery Optimization's file size differ by a few MB at most
QUIET_STOP = 30      # seconds without an Xbox download before the PowerShell is stopped
STALE = 15           # seconds after which a Delivery Optimization reading counts as gone

log = logging.getLogger("junction")

# The PowerShell side: every 2 seconds, one line of JSON with the downloads Delivery Optimization has under way. It
# stops by itself when Junction is gone, so it's never left running.
_SCRIPT = r"""
$ErrorActionPreference = 'SilentlyContinue'
while ($true) {
  if (-not (Get-Process -Id %d -ErrorAction SilentlyContinue)) { exit }
  $d = @(Get-DeliveryOptimizationStatus | Where-Object { $_.FileSize -gt 50MB } |
         Select-Object FileId, FileSize, TotalBytesDownloaded, @{n='Status';e={[string]$_.Status}})
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -InputObject $d))
  [Console]::Out.Flush()
  Start-Sleep -Seconds 2
}
"""


def installs():
    """[{"package", "store", "total", "state"}] for each install Gaming Services has under way (not idle ones)."""
    out = []
    try:
        key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, CHECKPOINTS)
    except OSError:
        return out
    with key:
        i = 0
        while True:
            try:
                name, value, _ = winreg.EnumValue(key, i)
            except OSError:
                break
            i += 1
            try:
                rec = json.loads(value)
            except (TypeError, ValueError):
                continue
            if not isinstance(rec, dict) or rec.get("State") in (None, "Idle"):
                continue
            progress = ((rec.get("Status") or {}).get("Progress") or {}).get("Package") or {}
            total = progress.get("TotalBytes") or 0
            if not total:
                try:
                    total = int(((rec.get("EstimatedProgress") or {}).get("PackageTotalBytes") or "0"), 16)
                except ValueError:
                    total = 0
            out.append({"package": name.split("#", 1)[-1], "store": (rec.get("Request") or {}).get("StoreId"),
                        "total": int(total), "streamed": int(progress.get("StreamedBytes") or 0),
                        "state": rec.get("State"), "operation": (rec.get("Status") or {}).get("Operation")})
    return out


class _Counter:
    """The PowerShell that reads Delivery Optimization, running only while it's needed."""

    def __init__(self):
        self.lock = threading.Lock()
        self.proc = None
        self.latest, self.at = [], 0.0
        self.wanted = 0.0

    def files(self):
        """Delivery Optimization's downloads (fresh ones), starting the reader if it isn't running."""
        with self.lock:
            self.wanted = time.time()
            if self.proc is None or self.proc.poll() is not None:
                self._start()
            return self.latest if time.time() - self.at < STALE else []

    def _start(self):
        try:
            self.proc = subprocess.Popen(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                 "-Command", _SCRIPT % os.getpid()],
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
                text=True, encoding="utf-8", errors="replace", creationflags=subprocess.CREATE_NO_WINDOW)
        except OSError as e:
            log.warning("Couldn't read Xbox download progress: %s", e)
            self.proc = None
            return
        threading.Thread(target=self._read, args=(self.proc,), daemon=True).start()
        threading.Thread(target=self._stop_when_quiet, args=(self.proc,), daemon=True).start()

    def _read(self, proc):
        for line in proc.stdout:
            try:
                data = json.loads(line)
            except ValueError:
                continue
            if isinstance(data, dict):
                data = [data]
            if isinstance(data, list):
                with self.lock:
                    self.latest, self.at = [d for d in data if isinstance(d, dict)], time.time()

    def _stop_when_quiet(self, proc):
        while proc.poll() is None:
            time.sleep(5)
            if time.time() - self.wanted > QUIET_STOP:
                proc.kill()
                with self.lock:
                    if self.proc is proc:
                        self.proc, self.latest = None, []

    def stop(self):
        with self.lock:
            if self.proc and self.proc.poll() is None:
                self.proc.kill()
            self.proc = None


_counter = _Counter()
stop = _counter.stop


def match(install, files):
    """The Delivery Optimization file that is this install's download: the nearest in size, within SIZE_MATCH."""
    total = install["total"]
    if not total:
        return None
    near = [f for f in files if isinstance(f.get("FileSize"), (int, float)) and abs(f["FileSize"] - total) <= total * SIZE_MATCH]
    return min(near, key=lambda f: abs(f["FileSize"] - total)) if near else None


def downloads(name_of, installed):
    """[{id, name, done, total, paused, update}] like steam_downloads, for the Xbox app's downloads.
    name_of(package family, store id): the game's name. installed(identity): whether this game is installed already."""
    under_way = installs()
    if not under_way:
        return []
    files = _counter.files()
    found = {id(inst): match(inst, files) for inst in under_way}
    # An update downloads only what changed, so its file is smaller than the game Gaming Services gives the size of.
    # When one install found no file and one download is left over that is smaller, that's the update.
    taken = {id(f) for f in found.values() if f}
    left = [f for f in files if id(f) not in taken and f.get("Status") in ("Downloading", "Caching")]
    lost = [inst for inst in under_way if not found[id(inst)]]
    if len(lost) == 1 and len(left) == 1 and isinstance(left[0].get("FileSize"), (int, float)) \
            and 0 < left[0]["FileSize"] < lost[0]["total"]:
        found[id(lost[0])] = left[0]
    out = []
    for inst in under_way:
        f = found[id(inst)]
        identity = inst["package"].split("_", 1)[0]
        total = int(f["FileSize"]) if f else inst["total"]
        done = int(f.get("TotalBytesDownloaded") or 0) if f else inst["streamed"]
        running = inst["state"] == "Running" and (f is None or f.get("Status") in ("Downloading", "Caching", "Complete"))
        if not total:
            continue
        out.append({"id": f"xbox:{identity}", "name": name_of(inst["package"], inst["store"]) or identity,
                    "done": min(done, total), "total": total, "paused": not running, "update": installed(identity)})
    return out
