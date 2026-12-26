"""A backup of what's yours in Junction, in one file: for a new PC, or after something went wrong.

In it: favourites, collections and the look (preferences), covers you picked, notes, the play time Junction counted, and
the settings. Not in it: API keys and launcher sign-ins, which Windows keeps readable on this PC only, and the programs
you allowed to start: a backup is a file like any other, so it never gives a program permission to run.

The file is a zip with those as JSON files. Restoring first saves how things are now (before-restore-<when>.zip, next to
the settings; the last five are kept). Preferences, covers and settings then become the backup's; notes and play time are put together, so nothing
counted since the backup is lost.
"""
import json
import math
import os
import re
import time
import zipfile

from . import config, overlay, playtime

FORMAT = 1
MAIN = "backup.json"           # says it's a Junction backup, from when and from which version
BEFORE, KEEP_BEFORE = "before-restore", 5  # what the copy made before a restore starts with, and how many stay
# The settings a backup holds, besides the Steam accounts (without their keys).
SETTINGS = {"country": str, "closeToTray": bool, "trayNotice": bool, "dealAlerts": bool, "skipSteamPicker": bool,
            "startInTray": bool, "guideButton": bool, "overlay": bool}
ACCOUNTS = ("steamAccounts", "hiddenSteamAccounts")


class NotABackup(ValueError):
    """The file can't be restored; the message says why, for the person."""


# ---------- saving ----------

def _again(read):
    """read(), once more when it gave Unread: a damaged file is put aside the first time and is simply gone after that.
    One that another program holds stays Unread, and saving is refused."""
    data = read()
    return read() if isinstance(data, config.Unread) else data


def _accounts(rows):
    """Steam accounts as they go in and come out of a backup: whose they are, never their keys."""
    return [{"steamId": str(a["steamId"]), "name": str(a.get("name") or a["steamId"])[:80]} for a in rows or []
            if isinstance(a, dict) and re.fullmatch(r"\d{17}", str(a.get("steamId") or ""))]


def _collect():
    parts = {name: _again(lambda n=name: config.read_page_file(n)) for name in config.PAGE_FILES}
    parts["playtime"] = _again(playtime.load)
    s = _again(config.load_settings)
    for data in (*parts.values(), s):
        config.refuse_unread(data, "own files")  # (before the "or {}" below, which would make it plain "nothing")
    parts = {name: data or {} for name, data in parts.items()}
    parts["settings"] = {**{k: s[k] for k, kind in SETTINGS.items() if isinstance(s.get(k), kind)},
                         **{k: _accounts(s.get(k)) for k in ACCOUNTS}}
    return parts


def save(path):
    """Write a backup to `path`, in one step: a failed one never leaves half a file there."""
    parts = _collect()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    try:
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(MAIN, json.dumps({"app": "Junction", "format": FORMAT, "version": config.VERSION, "made": int(time.time())}))
            for name, data in parts.items():
                z.writestr(f"{name}.json", json.dumps(data, ensure_ascii=False, indent=1))
        config.replace_file(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


# ---------- reading one ----------

def read(path):
    """The backup in `path`: {"made", "version", "prefs", "covers", "notes", "playtime", "settings"}. Raises NotABackup."""
    try:
        with zipfile.ZipFile(path) as z:
            def part(name):
                info = z.getinfo(name)
                if info.file_size > config.PAGE_FILE_MAX:
                    raise NotABackup("This backup is damaged, so Junction can't restore it.")
                data = json.loads(z.read(info))
                if not isinstance(data, dict):
                    raise ValueError(name)
                return data
            names = set(z.namelist())
            if MAIN not in names:
                raise NotABackup("This isn't a Junction backup.")
            main = part(MAIN)
            if main.get("app") != "Junction" or not isinstance(main.get("format"), int):
                raise NotABackup("This isn't a Junction backup.")
            if main["format"] > FORMAT:
                raise NotABackup("A newer Junction made this backup. Update Junction first, then restore it.")
            out = {name: part(f"{name}.json") if f"{name}.json" in names else {}
                   for name in (*config.PAGE_FILES, "playtime", "settings")}
    except NotABackup:
        raise
    except zipfile.BadZipFile:
        raise NotABackup("This isn't a Junction backup.") from None
    except OSError:
        raise NotABackup("Junction couldn't read that file.") from None
    except Exception:  # noqa: BLE001 - cut off, changed by hand, or packed in a way Python can't read
        raise NotABackup("This backup is damaged, so Junction can't restore it.") from None
    out["playtime"] = {str(k): _clean(e) for k, e in out["playtime"].items() if isinstance(e, dict)}
    out["notes"] = {str(k): {"text": n["text"][:4000], "at": int(_num(n.get("at")))} for k, n in out["notes"].items()
                    if isinstance(n, dict) and isinstance(n.get("text"), str) and n["text"].strip()}
    return {**out, "made": int(_num(main.get("made"))), "version": str(main.get("version") or "")[:20]}


def about(b):
    """What the page tells about a backup before you restore it."""
    size = lambda v: len(v) if isinstance(v, (list, dict)) else 0  # noqa: E731
    p = b["prefs"]
    # The copies of one game share their note, so the same text counts once.
    return {"made": b["made"], "version": b["version"], "favorites": size(p.get("favorites")), "collections": size(p.get("collections")),
            "covers": size(b["covers"]), "notes": len({n["text"] for n in b["notes"].values()}),
            "played": sum(1 for e in b["playtime"].values() if e.get("minutes") or e.get("earlier") or e.get("seen")),
            "accounts": len(_accounts(b["settings"].get("steamAccounts")))}


# ---------- putting it back ----------

def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v > 0 else 0


def _clean(e):
    """One game's play time from a backup, with only what playtime.py keeps, and only sensible values."""
    out = {k: round(float(_num(e.get(k))), 2) for k in ("minutes", "earlier") if _num(e.get(k))}
    out.update({k: int(_num(e.get(k))) for k in ("sessions", "lastPlayed", "undatedAt") if _num(e.get(k))})
    for k in ("days", "seen"):
        days = {d: round(float(_num(m)), 2) for d, m in (e[k] if isinstance(e.get(k), dict) else {}).items()
                if re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])", str(d)) and _num(m)}
        if days:
            out[k] = days
    runs = [[int(r[0]), int(r[1])] for r in (e["runs"] if isinstance(e.get("runs"), list) else [])
            if isinstance(r, list) and len(r) == 2 and _num(r[0]) and _num(r[1]) and r[1] > r[0]]
    if runs:
        out["runs"] = runs[-400:]
    return out


def merge_play(now, was):
    """One game's play time now and in the backup, as one. The same day is in both when the backup is from this PC, so
    days take the longer of the two; days only one of them has are kept. The same goes for the time from before Junction
    kept days. So restoring twice changes nothing, and it never takes time away."""
    if not now or not was:
        return dict(now or was)
    out = {**was, **now}
    for k in ("days", "seen"):
        a, b = now.get(k) or {}, was.get(k) or {}
        if a or b:
            out[k] = {d: max(a.get(d, 0), b.get(d, 0)) for d in sorted({*a, *b})}
    undated = [max(0, (e.get("minutes") or 0) - sum((e.get("days") or {}).values())) for e in (now, was)]
    if "minutes" in out:  # Steam and GOG games only have their days here, no total
        out["minutes"] = round(max(undated) + sum((out.get("days") or {}).values()), 2)
        out["sessions"] = 0  # (the most of the two, below)
    for k in ("sessions", "lastPlayed"):
        if k in out:
            out[k] = max(now.get(k) or 0, was.get(k) or 0)
    runs = []
    for a, b in sorted([*(now.get("runs") or []), *(was.get("runs") or [])]):
        if runs and a < runs[-1][1]:  # the same session in both
            runs[-1][1] = max(runs[-1][1], b)
        else:
            runs.append([a, b])
    if runs:
        out["runs"] = runs[-400:]
    return out


def _restore_settings(new):
    with config.settings_lock:
        s = config.load_settings()
        config.refuse_unread(s, "settings")
        s.update({k: new[k] for k, kind in SETTINGS.items() if isinstance(new.get(k), kind)
                  and (k != "country" or re.fullmatch("[A-Z]{2}", new[k]))})
        # Accounts Junction has now stay as they are, with their keys; the backup's others come back without one.
        known = {str(a.get("steamId")) for k in ACCOUNTS for a in s.get(k) or [] if isinstance(a, dict)}
        for k in ACCOUNTS:
            more = [a for a in _accounts(new.get(k)) if a["steamId"] not in known]
            known |= {a["steamId"] for a in more}
            if more:
                s[k] = [*(s.get(k) or []), *more]
        config.save_settings(s)


def _drop_old_copies():
    """Only the last few copies made before a restore stay (their names sort by date)."""
    try:
        mine = sorted(n for n in os.listdir(config.SETTINGS_DIR) if re.fullmatch(BEFORE + r"-[\d-]+\.zip", n))
        for n in mine[:-KEEP_BEFORE]:
            os.remove(os.path.join(config.SETTINGS_DIR, n))
    except OSError:
        pass


def restore(b):
    """Put a backup (from read()) back. Raises OSError when a file can't be read or saved just now."""
    save(os.path.join(config.SETTINGS_DIR, f"{BEFORE}-{time.strftime('%Y-%m-%d-%H%M%S')}.zip"))
    _drop_old_copies()
    with playtime._lock:  # a game may be running, and its time is saved every minute
        now = playtime.load()
        config.refuse_unread(now, "play time")
        playtime._save({**now, **{g: merge_play(now.get(g) or {}, e) for g, e in b["playtime"].items()}})
    with overlay._note_lock:
        notes = _again(lambda: config.read_page_file("notes"))
        config.refuse_unread(notes, "notes")
        notes = notes or {}
        for k, n in b["notes"].items():
            if (notes.get(k) or {}).get("at", 0) <= n["at"]:
                notes[k] = n
        config.write_page_file("notes", notes)
    # Covers are pictures inside the file; an address on the internet has no business there.
    config.write_page_file("covers", {k: v for k, v in b["covers"].items() if isinstance(v, str) and v.startswith("data:image/")})
    if b["prefs"]:
        config.write_page_file("prefs", b["prefs"])
    _restore_settings(b["settings"])
