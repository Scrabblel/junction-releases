"""Starting a game from outside Junction: the taskbar's jump list (right-click Junction's taskbar button) and desktop
shortcuts. Both run `Junction.exe --play <game id>`, which hands the game to the Junction that's running (or starts
one in the tray first) and starts it as if Play was pressed there.
"""
import logging
import os
import subprocess
import sys
import threading

from . import config

_log = logging.getLogger("junction")
SKIP_EXE = ("unins", "crash", "report", "setup", "redist", "vc_", "dxsetup", "helper", "cleanup", "dotnet", "touchup", "easyanticheat",
            "battleye", "beservice", "vconsole", "server", "editor", "benchmark")
SKIP_DIRS = ("__installer", "_commonredist", "redist", "installer", "support", "easyanticheat", "battleye", "directx")


def command(game_id):
    """(program, arguments, folder) that start this game through Junction."""
    if getattr(sys, "frozen", False):
        return sys.executable, f'--play "{game_id}"', os.path.dirname(sys.executable)
    # From the source: pythonw (no console window) running the app module, from the project folder.
    exe = sys.executable
    w = os.path.join(os.path.dirname(exe), "pythonw.exe")
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return (w if os.path.isfile(w) else exe), f'-m junction.app --play "{game_id}"', root


_icons = {}


def icon_for(g):
    """The game's own program, for its icon: the one its launcher starts, or else the biggest program in its folder
    (not an uninstaller or a crash reporter). Junction's icon when there's none."""
    key = (g.get("id"), g.get("installDir"))
    if key not in _icons:
        _icons[key] = _find_icon(g)
    return _icons[key]


def _find_icon(g):
    launch = g.get("launch") or ""
    if launch.lower().endswith(".exe") and os.path.isfile(launch):
        return launch
    folder = g.get("installDir") or ""
    best = None
    try:
        for root, dirs, files in os.walk(folder):
            depth = root[len(folder):].count(os.sep)
            dirs[:] = [] if depth >= 3 else [d for d in dirs if d.lower() not in SKIP_DIRS and not d.lower().startswith("redist")]
            for f in files:
                low = f.lower()
                if low.endswith(".exe") and not any(s in low for s in SKIP_EXE):
                    p = os.path.join(root, f)
                    size = os.path.getsize(p)
                    if not best or size > best[0]:
                        best = (size, p)
    except OSError:
        pass
    return best[1] if best else command("")[0]


def _known_folder(guid):
    import ctypes
    import uuid
    g = (ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID(guid).bytes_le)
    out = ctypes.c_wchar_p()
    if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(g), 0, None, ctypes.byref(out)) != 0:
        return None
    path = out.value
    ctypes.windll.ole32.CoTaskMemFree(out)
    return path


def desktop_shortcut(g):
    """A shortcut on the desktop that starts the game through Junction. Returns its path."""
    desktop = _known_folder("B4BFCC3A-DB2C-424C-B029-7FE99A87C641") or os.path.join(os.path.expanduser("~"), "Desktop")
    name = "".join(c for c in g["name"] if c not in '<>:"/\\|?*').strip(" .") or "Game"
    path = os.path.join(desktop, f"{name}.lnk")
    exe, args, cwd = command(g["id"])
    # Windows' own shortcut maker, through PowerShell; the values go in as environment variables, so no name or path
    # can break the command.
    env = dict(os.environ, J_PATH=path, J_TARGET=exe, J_ARGS=args, J_DIR=cwd, J_ICON=f"{icon_for(g)},0",
               J_DESC=f"Play {g['name']} with Junction")
    script = ("$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:J_PATH); $s.TargetPath = $env:J_TARGET; "
              "$s.Arguments = $env:J_ARGS; $s.WorkingDirectory = $env:J_DIR; $s.IconLocation = $env:J_ICON; "
              "$s.Description = $env:J_DESC; $s.Save()")
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
                       env=env, capture_output=True, text=True, timeout=30, creationflags=0x08000000)  # CREATE_NO_WINDOW
    if r.returncode != 0 or not os.path.isfile(path):
        raise OSError(r.stderr.strip()[-300:] or "the shortcut wasn't made")
    return path


_jump_lock = threading.Lock()
_jump_last = None


def jump_list(games):
    """Junction's taskbar button: right-click it to start one of these games ([(id, name, game)], newest first).
    Done on its own thread (Windows wants this from an STA thread); only when the list changed."""
    global _jump_last
    key = [(i, n) for i, n, _ in games]
    if key == _jump_last:
        return
    _jump_last = key

    def work():
        try:
            import clr
            for n in ("WindowsBase", "PresentationCore", "PresentationFramework"):
                clr.AddReference(f"{n}, Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35")
            from System.Windows.Shell import JumpList, JumpTask
            jl = JumpList()
            jl.ShowRecentCategory = jl.ShowFrequentCategory = False
            for game_id, name, g in games:
                exe, args, cwd = command(game_id)
                t = JumpTask()
                t.Title, t.Description = name, f"Play {name}"
                t.ApplicationPath, t.Arguments, t.WorkingDirectory = exe, args, cwd
                t.IconResourcePath, t.IconResourceIndex = icon_for(g), 0
                t.CustomCategory = "Recently played"
                jl.JumpItems.Add(t)
            jl.Apply()
        except Exception as e:  # noqa: BLE001 - Junction works without it
            _log.warning("Jump list not updated: %s: %s", type(e).__name__, e)

    def sta():
        from System.Threading import ApartmentState, Thread, ThreadStart
        with _jump_lock:
            th = Thread(ThreadStart(work))
            th.SetApartmentState(ApartmentState.STA)
            th.Start()
            th.Join()

    threading.Thread(target=sta, daemon=True).start()


# ---------- a second start with --play: the request goes to the Junction that's running ----------

def request_file():
    return os.path.join(config.CACHE_DIR, "play-request.txt")
