"""Find installed games across the PC game launchers on this Windows machine.

Each finder returns a list of game dicts with the same shape (see _game). Nothing here
needs a login: everything is read from the registry and the launchers' local files.
"""
import glob
import json
import os
import re
import string
import winreg

from . import config

LAUNCHERS = {
    "steam": "Steam",
    "epic": "Epic Games",
    "gog": "GOG Galaxy",
    "ubisoft": "Ubisoft Connect",
    "ea": "EA app",
    "battlenet": "Battle.net",
    "rockstar": "Rockstar Games",
    "xbox": "Xbox",
    "manual": "Added by you",
}

HKCU, HKLM = winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE
UNINSTALL_KEYS = [
    (HKLM, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    (HKLM, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
    (HKCU, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
]

# Steam entries that are runtimes or tools rather than games.
STEAM_SKIP_IDS = {"228980", "1070560", "1391110", "1628350", "1493710"}
STEAM_SKIP_NAME = re.compile(r"redistributable|steamworks|^proton (?:\d|experimental|hotfix|next|easyanticheat|battleye)|steam linux runtime|dedicated server|\bsdk\b"
                             r"|staging branch| - unstable$| RU$", re.I)
# Installed through Steam but not games: listed, hidden until the user un-hides them.
STEAM_TOOL_IDS = {"431960", "250820"}  # Wallpaper Engine, SteamVR

_BNET_LOCALE = re.compile(r"_(enus|engb|dede|frfr|eses|esmx|itit|ptbr|ruru|kokr|zhtw|zhcn|plpl|jajp)$")


def bnet_product(uid):
    """A Battle.net install id without its language: "wow_enus" -> "wow"."""
    return _BNET_LOCALE.sub("", (uid or "").lower())


# Battle.net uninstall --uid values mapped to the product codes `Battle.net.exe --exec="launch X"` takes.
BNET_CODES = {
    "wow": "WoW", "wow_classic": "WoWC", "odin": "ODIN", "d3": "D3", "diablo3": "D3",
    "fenris": "Fen", "osi": "OSI", "anbs": "ANBS", "pro": "Pro", "prometheus": "Pro",
    "hs_beta": "WTCG", "heroes": "Hero", "s1": "S1", "s2": "S2", "w3": "W3",
    "viper": "VIPR", "zeus": "ZEUS", "lazarus": "LAZR", "fore": "FORE", "auks": "AUKS",
    "wlby": "WLBY", "rtro": "RTRO",
}


# ---------- small helpers ----------

def _reg_values(root, path):
    """A registry key's text values. Everything Junction reads there is a path or a name, so a value of another
    kind (a number where a launcher usually writes text) is left out instead of breaking that launcher's games."""
    try:
        with winreg.OpenKey(root, path) as key:
            values, i = {}, 0
            while True:
                try:
                    name, value, _ = winreg.EnumValue(key, i)
                except OSError:
                    return values
                if isinstance(value, str):
                    values[name] = value
                i += 1
    except OSError:
        return None


def _reg_subkeys(root, path):
    try:
        with winreg.OpenKey(root, path) as key:
            names, i = [], 0
            while True:
                try:
                    names.append(winreg.EnumKey(key, i))
                except OSError:
                    return names
                i += 1
    except OSError:
        return []


def _uninstall_entries():
    for root, path in UNINSTALL_KEYS:
        for sub in _reg_subkeys(root, path):
            values = _reg_values(root, path + "\\" + sub)
            if values and values.get("DisplayName"):
                yield sub, values


def _exe_from_icon(icon):
    """DisplayIcon looks like '"C:\\Game\\game.exe",0'; return the bare path."""
    if not icon:
        return None
    path = icon.split(",")[0].strip().strip('"')
    return path if path.lower().endswith(".exe") and os.path.isfile(path) else None


def _clean_name(name):
    return re.sub(r"\s+", " ", re.sub(r"[™®©]", "", name or "")).strip()


def _game(launcher, key, name, launch, install_dir=None, art_appid=None,
          playtime=None, last_played=None, local_art=None, hidden_by_default=False):
    return {
        "id": f"{launcher}:{key}",
        "name": _clean_name(name),
        "launcher": launcher,
        "installDir": install_dir,
        "launch": launch,
        "artAppId": art_appid,
        "playtimeMinutes": playtime,
        "lastPlayed": last_played,
        "localArt": local_art,
        "hiddenByDefault": hidden_by_default,
        "installed": True,
        "owners": [],  # SteamIDs of the accounts that own it (Steam games only)
    }


_VDF_TOKEN = re.compile(r'"((?:\\.|[^"\\])*)"|([{}])')


def parse_vdf(text):
    """Parse Valve's KeyValues text format (libraryfolders.vdf, *.acf) into nested dicts."""
    stack, key = [{}], None
    for m in _VDF_TOKEN.finditer(text):
        word, brace = m.group(1), m.group(2)
        if brace == "{":
            child = {}
            stack[-1][key] = child
            stack.append(child)
            key = None
        elif brace == "}":
            if len(stack) > 1:
                stack.pop()
            key = None
        elif key is None:
            key = word.replace("\\\\", "\\")
        else:
            stack[-1][key] = word.replace("\\\\", "\\")
            key = None
    return stack[0]


def _ci(d, key):
    """Case-insensitive dict lookup; Steam's files mix 'apps' and 'Apps'."""
    if not isinstance(d, dict):
        return None
    for k, v in d.items():
        if k.lower() == key.lower():
            return v
    return None


def _read(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read()


# ---------- Steam ----------

def _steam_root():
    path = (_reg_values(HKCU, r"Software\Valve\Steam") or {}).get("SteamPath")
    if not path:
        path = (_reg_values(HKLM, r"SOFTWARE\WOW6432Node\Valve\Steam") or {}).get("InstallPath")
    return os.path.normpath(path) if path and os.path.isdir(path) else None


STEAMID64_BASE = 76561197960265728


def _my_steam_users():
    """The userdata folder names (account ids) of the Steam accounts that count: the ones listed in Junction and the
    ones Steam remembers on this PC, except the ones removed in Junction (when neither is known: every account here
    except the removed ones)."""
    try:
        from . import steam_switch
        s = config.load_settings()
    except Exception:  # noqa: BLE001
        return None, set()
    accs = s.get("steamAccounts")
    if accs is None and s.get("steamId"):
        accs = [{"steamId": s["steamId"]}]
    try:
        accs = list(accs or []) + [{"steamId": sid} for sid in steam_switch.remembered_accounts()]
    except (OSError, ValueError):
        pass
    removed = {str(h.get("steamId")) for h in s.get("hiddenSteamAccounts") or []}
    to_id = lambda sid: str(int(sid) - STEAMID64_BASE)  # noqa: E731
    mine = {to_id(a["steamId"]) for a in accs or [] if str(a.get("steamId") or "").strip().isdigit()
            and str(a["steamId"]).strip() not in removed}
    return (mine or None), {to_id(r) for r in removed if r.isdigit()}


def _steam_stats(root):
    """Playtime (minutes) and last played time per app, summed over your Steam accounts on this PC.
    Other people's accounts on the same PC, and accounts removed in Junction, don't count."""
    stats = {}
    only, removed = _my_steam_users()
    for cfg in glob.glob(os.path.join(root, "userdata", "*", "config", "localconfig.vdf")):
        user = os.path.basename(os.path.dirname(os.path.dirname(cfg)))
        if (only is not None and user not in only) or user in removed:
            continue
        try:
            data = parse_vdf(_read(cfg))
        except OSError:
            continue
        node = _ci(data, "UserLocalConfigStore")
        for part in ("Software", "Valve", "Steam", "apps"):
            node = _ci(node, part)
        for appid, info in (node or {}).items():
            if not isinstance(info, dict):
                continue
            s = stats.setdefault(appid, {"playtime": 0, "last_played": 0})
            s["playtime"] += int(info.get("Playtime") or 0)
            s["last_played"] = max(s["last_played"], int(info.get("LastPlayed") or 0))
    return stats


def _number(text):
    return int(text) if str(text or "").isdigit() else 0


def _app_state(acf):
    """What Steam wrote about one game; {} when the file just went, or is damaged: one game never costs you the rest."""
    try:
        state = _ci(parse_vdf(config.read_held(lambda: _read(acf))), "AppState")
    except (FileNotFoundError, ValueError, IndexError, KeyError):
        return {}
    return state if isinstance(state, dict) else {}


def find_steam():
    root = _steam_root()
    if not root:
        return []
    libraries = [root]
    folders_file = os.path.join(root, "steamapps", "libraryfolders.vdf")
    if os.path.isfile(folders_file):
        for entry in (_ci(parse_vdf(_read(folders_file)), "libraryfolders") or {}).values():
            path = _ci(entry, "path")
            if path and os.path.normpath(path).lower() not in (l.lower() for l in libraries):
                libraries.append(os.path.normpath(path))

    stats = _steam_stats(root)
    games, seen = [], set()
    for lib in libraries:
        for acf in glob.glob(os.path.join(lib, "steamapps", "appmanifest_*.acf")):
            state = _app_state(acf)
            appid, name = state.get("appid"), state.get("name") or ""
            if not str(appid or "").isdigit() or appid in seen or appid in STEAM_SKIP_IDS or STEAM_SKIP_NAME.search(name):
                continue
            if not _number(state.get("StateFlags")) & 4:  # 4 = fully installed
                continue
            seen.add(appid)
            s = stats.get(appid, {})
            games.append(_game(
                "steam", appid, name,
                launch={"type": "uri", "target": f"steam://rungameid/{appid}"},
                install_dir=os.path.join(lib, "steamapps", "common", state.get("installdir", "")),
                art_appid=int(appid),
                playtime=s.get("playtime") or None,
                last_played=s.get("last_played") or None,
                hidden_by_default=appid in STEAM_TOOL_IDS,
            ))
    return games


def steam_downloads():
    """Games Steam is downloading or updating right now, or that wait for an update: [{id, name, done, total, paused,
    update}] in bytes. `update`: the game is installed and this is an update, not its first download.

    Steam writes progress into each game's appmanifest while it downloads (BytesDownloaded of
    BytesToDownload), so this is as fresh as Steam's last write, usually a few seconds.
    """
    root = _steam_root()
    if not root:
        return []
    libraries = [root]
    folders_file = os.path.join(root, "steamapps", "libraryfolders.vdf")
    if os.path.isfile(folders_file):
        for entry in (_ci(parse_vdf(_read(folders_file)), "libraryfolders") or {}).values():
            path = _ci(entry, "path")
            if path:
                libraries.append(os.path.normpath(path))
    out = []
    for lib in dict.fromkeys(l.lower() for l in libraries):
        for acf in glob.glob(os.path.join(lib, "steamapps", "appmanifest_*.acf")):
            state = _app_state(acf)
            total, done = _number(state.get("BytesToDownload")), _number(state.get("BytesDownloaded"))
            flags = _number(state.get("StateFlags"))
            if total and done < total and flags & (2 | 1024):  # 2 = update required, 1024 = update running
                try:
                    built = int(state.get("buildid") or 0)  # a first download has no build yet
                except ValueError:
                    built = 0
                exact = _steam_downloaded(lib, root, state.get("appid"))
                if exact is not None:
                    done = min(max(done, exact), total)
                out.append({"id": f"steam:{state.get('appid')}", "name": _clean_name(state.get("name")),
                            "done": done, "total": total, "paused": not flags & 1024,
                            "update": bool(flags & 4 or built)})  # 4 = fully installed
    return out


# Steam writes BytesDownloaded into the appmanifest only now and then (at the start, when paused, at the end), so
# a running download would look stuck. What it does write every few seconds: for each depot of the game,
# steamapps\downloading\state_<app>_<depot>.patch gets one 24-byte record per piece ("chunk") it has finished: the
# piece's SHA-1 and 4 more bytes, after a 24-byte header ("MO42", 4 zero bytes, the depot manifest's id, ...). The
# depot manifest (depotcache\<depot>_<manifest id>.manifest) lists every piece with its download size. Adding up the
# finished ones gives what Steam itself counts. Neither file is documented: when they don't look like this,
# Junction goes back to the appmanifest's figure.
_PIECE_SIZES = {}   # manifest path: (modified, {piece SHA-1: download size})
_PIECES_READ = {}   # state file: (manifest id, records counted, bytes counted), so a poll only adds the new records


def _pb_varint(b, i):
    value = shift = 0
    while True:
        c = b[i]
        i += 1
        value |= (c & 0x7F) << shift
        shift += 7
        if c < 0x80:
            return value, i


def _pb_fields(b):
    """(field number, value) for each field of a protobuf message: an int, or bytes for the other wire types."""
    i, n = 0, len(b)
    while i < n:
        key, i = _pb_varint(b, i)
        number, wire = key >> 3, key & 7
        if wire == 0:
            value, i = _pb_varint(b, i)
        elif wire == 1:
            value, i = b[i:i + 8], i + 8
        elif wire == 5:
            value, i = b[i:i + 4], i + 4
        elif wire == 2:
            length, i = _pb_varint(b, i)
            value, i = b[i:i + length], i + length
        else:
            raise ValueError("unknown protobuf wire type")
        yield number, value


def _depot_piece_sizes(path):
    """{piece SHA-1: download size} from a depot manifest: magic 0x71F617D0, the payload's length, then the payload
    (protobuf: files = 1, each with pieces = 6: sha = 1, size = 4, download size = 5)."""
    import struct
    modified = os.path.getmtime(path)
    hit = _PIECE_SIZES.get(path)
    if hit and hit[0] == modified:
        return hit[1]
    with open(path, "rb") as f:
        b = f.read()
    magic, length = struct.unpack_from("<II", b, 0)
    if magic != 0x71F617D0:
        raise ValueError("not a depot manifest")
    sizes = {}
    for number, mapping in _pb_fields(b[8:8 + length]):
        if number == 1:
            for n2, piece in _pb_fields(mapping):
                if n2 == 6:
                    p = dict(_pb_fields(piece))
                    if isinstance(p.get(1), bytes):
                        sizes[p[1]] = p.get(5) or p.get(4) or 0
    _PIECE_SIZES[path] = (modified, sizes)
    return sizes


def _steam_downloaded(library, root, appid):
    """The bytes Steam has downloaded of this game so far, counted as Steam counts them, or None when that can't be
    read (no download under way, or files that don't look as expected)."""
    import struct
    if not appid:
        return None
    states = glob.glob(os.path.join(library, "steamapps", "downloading", f"state_{appid}_*.patch"))
    if not states:
        return None
    caches = [os.path.join(root, "depotcache"), os.path.join(root, "steamapps", "depotcache"),
              os.path.join(library, "steamapps", "depotcache")]
    total = 0
    try:
        for state in states:
            depot = os.path.basename(state)[:-len(".patch")].rsplit("_", 1)[1]
            with open(state, "rb") as f:
                b = f.read()
            if len(b) < 24 or b[:4] != b"MO42" or len(b) % 24:
                return None
            records = (len(b) - 24) // 24
            if not records:
                continue
            gid = struct.unpack_from("<Q", b, 8)[0]
            manifest = next((p for p in (os.path.join(c, f"{depot}_{gid}.manifest") for c in caches)
                             if os.path.isfile(p)), None)
            if not manifest:
                return None
            sizes = _depot_piece_sizes(manifest)
            seen = _PIECES_READ.get(state)
            start, done = (seen[1], seen[2]) if seen and seen[0] == gid and seen[1] <= records else (0, 0)
            unknown = 0
            for i in range(start, records):
                size = sizes.get(b[24 + i * 24:44 + i * 24])
                if size is None:
                    unknown += 1
                else:
                    done += size
            if unknown > max(3, (records - start) // 100):  # not pieces of this manifest: the format changed
                return None
            _PIECES_READ[state] = (gid, records, done)
            total += done
    except (OSError, ValueError, IndexError, struct.error):
        return None
    return total


def update_uri(game):
    """Where a game's waiting update is started, or None when its launcher has no such place. Steam has no link that
    starts one game's update, but its Downloads page lists waiting updates with an Update button. Xbox games update
    through the Microsoft Store, whose Downloads page shows the update and its progress."""
    if game.get("launcher") == "steam":
        return "steam://open/downloads"
    if game.get("launcher") == "xbox":
        return "ms-windows-store://downloadsandupdates"
    return None


# ---------- Epic Games ----------

def _epic_manifests():
    """The Epic Games Launcher's file for each installed game (not DLC, not half-installed ones)."""
    base = (_reg_values(HKLM, r"SOFTWARE\WOW6432Node\Epic Games\EpicGamesLauncher") or {}).get("AppDataPath")
    base = base or r"C:\ProgramData\Epic\EpicGamesLauncher\Data"
    for item in glob.glob(os.path.join(base, "Manifests", "*.item")):
        try:
            m = json.loads(_read(item))
        except (OSError, ValueError):
            continue
        if not isinstance(m, dict) or not isinstance(m.get("InstallLocation"), str):  # one odd file skips that game only
            continue
        app = m.get("AppName")
        if m.get("bIsIncompleteInstall") or "games" not in (m.get("AppCategories") or []):
            continue
        if m.get("MainGameAppName") and m["MainGameAppName"] != app:  # DLC
            continue
        if not m["InstallLocation"] or not os.path.isdir(m["InstallLocation"]):
            continue
        yield m


def epic_versions():
    """{Epic app name: the version installed}, as the Epic Games Launcher wrote it when it last installed or updated
    the game."""
    return {m["AppName"]: m["AppVersionString"] for m in _epic_manifests()
            if isinstance(m.get("AppName"), str) and isinstance(m.get("AppVersionString"), str) and m["AppVersionString"]}


def find_epic():
    games = []
    for m in _epic_manifests():
        app, loc = m.get("AppName"), m["InstallLocation"]
        target = (f"com.epicgames.launcher://apps/{m.get('CatalogNamespace')}%3A"
                  f"{m.get('CatalogItemId')}%3A{app}?action=launch&silent=true")
        games.append(_game("epic", app, m.get("DisplayName") or app,
                           launch={"type": "uri", "target": target}, install_dir=loc))
    return games


# ---------- GOG Galaxy ----------

def find_gog():
    base = r"SOFTWARE\WOW6432Node\GOG.com"
    client_dir = (_reg_values(HKLM, base + r"\GalaxyClient\paths") or {}).get("client")
    client_exe = (_reg_values(HKLM, base + r"\GalaxyClient") or {}).get("clientExecutable") or "GalaxyClient.exe"
    galaxy = os.path.join(client_dir, client_exe) if client_dir else None
    if galaxy and not os.path.isfile(galaxy):
        galaxy = None

    games = []
    for gid in _reg_subkeys(HKLM, base + r"\Games"):
        v = _reg_values(HKLM, base + "\\Games\\" + gid) or {}
        path = v.get("path")
        if v.get("dependsOn") or not path or not os.path.isdir(path):  # dependsOn = DLC
            continue
        if galaxy:  # through Galaxy, so it tracks playtime and syncs saves
            launch = {"type": "cmd", "target": f'"{galaxy}" /command=runGame /gameId={gid} /path="{path}"'}
        elif v.get("exe"):
            launch = {"type": "exe", "target": v["exe"], "cwd": v.get("workingDir") or path}
        else:
            continue
        games.append(_game("gog", gid, v.get("gameName") or os.path.basename(path), launch=launch, install_dir=path))
    return games


# ---------- Ubisoft Connect ----------

def find_ubisoft():
    names = {}
    for sub, v in _uninstall_entries():
        m = re.match(r"Uplay Install (\d+)$", sub)
        if m:
            names[m.group(1)] = v["DisplayName"]

    base = r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs"
    games = []
    for uid in _reg_subkeys(HKLM, base):
        install = (_reg_values(HKLM, base + "\\" + uid) or {}).get("InstallDir")
        if not install or not os.path.isdir(install):
            continue
        install = os.path.normpath(install)
        games.append(_game("ubisoft", uid, names.get(uid) or os.path.basename(install),
                           launch={"type": "uri", "target": f"uplay://launch/{uid}/0"}, install_dir=install))
    return games


# ---------- EA app ----------

def find_ea():
    games = []
    for sub, v in _uninstall_entries():
        if "eainstaller" not in (v.get("UninstallString") or "").lower():
            continue
        exe = _exe_from_icon(v.get("DisplayIcon"))
        if not exe:
            continue
        # EA games hand off to the EA app themselves when started directly.
        games.append(_game("ea", sub.strip("{}"), v["DisplayName"],
                           launch={"type": "exe", "target": exe, "cwd": os.path.dirname(exe)},
                           install_dir=(v.get("InstallLocation") or os.path.dirname(exe)).rstrip("\\")))
    return games


# ---------- Battle.net ----------

def find_battlenet():
    entries = [(sub, v) for sub, v in _uninstall_entries()
               if "blizzard uninstaller" in (v.get("UninstallString") or "").lower()]
    bnet = None
    for sub, v in entries:
        if "--uid=battle.net" in v["UninstallString"].lower():
            candidate = os.path.join(v.get("InstallLocation") or "", "Battle.net.exe")
            bnet = candidate if os.path.isfile(candidate) else None
    bnet = bnet or next((p for p in (r"C:\Program Files (x86)\Battle.net\Battle.net.exe",) if os.path.isfile(p)), None)

    games = []
    for sub, v in entries:
        m = re.search(r"--uid=(\S+)", v["UninstallString"])
        uid = m.group(1).strip('"').lower() if m else None
        if not uid or uid == "battle.net":
            continue
        exe = _exe_from_icon(v.get("DisplayIcon"))
        code = BNET_CODES.get(uid) or BNET_CODES.get(bnet_product(uid))
        if bnet and code:
            launch = {"type": "cmd", "target": f'"{bnet}" --exec="launch {code}"'}
        elif exe:
            launch = {"type": "exe", "target": exe, "cwd": os.path.dirname(exe)}
        else:
            continue
        games.append(_game("battlenet", uid, v["DisplayName"], launch=launch, install_dir=v.get("InstallLocation")))
    return games


# ---------- Rockstar Games Launcher ----------

def find_rockstar():
    """Games installed from Rockstar's own store. Only those leave an `uninstall.exe -uninstall=<title>` entry;
    Rockstar games bought on Steam or Epic are found there instead, so nothing is listed twice."""
    folder = (_reg_values(HKLM, r"SOFTWARE\WOW6432Node\Rockstar Games\Launcher") or {}).get("InstallFolder")
    patcher = os.path.join(folder, "LauncherPatcher.exe") if folder else None
    games = []
    for sub, v in _uninstall_entries():
        m = re.search(r"rockstar games\\launcher\\uninstall\.exe\"?\s.*?-uninstall=(\w+)", v.get("UninstallString") or "", re.I)
        if not m or m.group(1).lower() == "launcher":
            continue
        title = m.group(1).lower()
        exe = _exe_from_icon(v.get("DisplayIcon"))
        install = (v.get("InstallLocation") or "").strip().strip('"').rstrip("\\") or (os.path.dirname(exe) if exe else None)
        if patcher and os.path.isfile(patcher):  # what Rockstar's own desktop shortcuts run
            launch = {"type": "cmd", "target": f'"{patcher}" -minmodeApp={title}'}
        elif exe:  # Rockstar games hand off to the launcher themselves when started directly
            launch = {"type": "exe", "target": exe, "cwd": os.path.dirname(exe)}
        else:
            continue
        games.append(_game("rockstar", title, v["DisplayName"], launch=launch, install_dir=install))
    # Newer installs (GTA V Enhanced) leave no uninstall entry, only Rockstar's own key with the game's folder in
    # InstallFolder. A copy from Steam or Epic has InstallFolderSteam or InstallFolderEpic there instead: it's found
    # under that launcher.
    seen = {os.path.normcase(g["installDir"]) for g in games if g["installDir"]}
    if folder:
        seen.add(os.path.normcase(folder.strip('"').rstrip("\\")))
    for sub in _reg_subkeys(HKLM, ROCKSTAR_KEY):
        if sub.lower() in ROCKSTAR_NOT_GAMES:
            continue
        install = ((_reg_values(HKLM, ROCKSTAR_KEY + "\\" + sub) or {}).get("InstallFolder") or "").strip().strip('"').rstrip("\\")
        if not install or os.path.normcase(install) in seen or not os.path.isdir(install):
            continue
        exe = _rockstar_exe(install)
        if exe:
            seen.add(os.path.normcase(install))
            games.append(_game("rockstar", re.sub(r"\W+", "", sub.lower()), os.path.basename(install),
                               launch={"type": "exe", "target": exe, "cwd": install}, install_dir=install))
    return games


ROCKSTAR_KEY = r"SOFTWARE\WOW6432Node\Rockstar Games"
ROCKSTAR_NOT_GAMES = {"launcher", "rockstar games social club", "social club", "steam", "epic"}


def _rockstar_exe(folder):
    """The program that starts a Rockstar game from its folder: Rockstar's own Play… starter when there is one, else
    the biggest program, the game itself (it hands off to the launcher when started directly)."""
    try:
        exes = [e for e in os.scandir(folder) if e.is_file() and e.name.lower().endswith(".exe")
                and not re.search(r"uninst|crash|report|redist|setup|patch|install", e.name, re.I)]
        play = [e for e in exes if e.name.lower().startswith("play")]
        best = play or sorted(exes, key=lambda e: e.stat().st_size, reverse=True)
    except OSError:
        return None
    return best[0].path if best else None


# ---------- Xbox / Microsoft Store (PC Game Pass) ----------

def _local(tag):
    return tag.split("}")[-1]


def _package_string(package, value):
    """A game's name can be a reference into its own language files ("ms-resource:IDS_Title2") instead of the name.
    Windows looks it up for the installed package; None when it can't."""
    import ctypes
    from ctypes import wintypes
    key = value[len("ms-resource:"):]
    if key.startswith("//"):
        tries = [value]  # a full reference already
    else:
        key = key.lstrip("/")
        tries = ([f"ms-resource:///Resources/{key}"] if "/" not in key else []) + [f"ms-resource:///{key}", value]
    load = ctypes.windll.shlwapi.SHLoadIndirectString
    load.argtypes = [wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.UINT, ctypes.c_void_p]
    for ref in tries:
        buf = ctypes.create_unicode_buffer(512)
        if load(f"@{{{package}?{ref}}}", buf, len(buf), None) == 0:
            text = buf.value.strip()
            if text and not text.lower().startswith("ms-resource:"):
                return text
    return None


def _xbox_roots():
    """The folders the Xbox app installs games in. Each drive's hidden .GamingRoot file names its folder (chosen in
    the Xbox app's settings): "RGBX", a count, then that many folder names in UTF-16, each ending in a zero."""
    roots = []
    for drive in string.ascii_uppercase:
        names = []
        try:
            with open(f"{drive}:\\.GamingRoot", "rb") as f:
                data = f.read(4096)
            if data[:4] == b"RGBX" and len(data) >= 8:
                count = int.from_bytes(data[4:8], "little")
                names = data[8:].decode("utf-16-le", "ignore").split("\0")[:count]
        except OSError:
            pass
        for name in [n.strip().strip("\\/") for n in names if n.strip()] or ["XboxGames"]:
            root = os.path.join(f"{drive}:\\", name)
            if root.lower() not in (r.lower() for r in roots) and os.path.isdir(root):
                roots.append(root)
    return roots


def find_xbox():
    import xml.etree.ElementTree as ET

    packages = _reg_subkeys(HKCU, r"Software\Classes\Local Settings\Software\Microsoft\Windows"
                                  r"\CurrentVersion\AppModel\Repository\Packages")
    games = []
    for root in _xbox_roots():
        try:
            folders = os.listdir(root)
        except OSError:
            continue
        for folder in folders:
            content = os.path.join(root, folder, "Content")
            cfg = os.path.join(content, "MicrosoftGame.config")
            if not os.path.isfile(cfg):
                continue
            try:
                tree = ET.parse(cfg).getroot()
            except (ET.ParseError, OSError):
                continue
            nodes = {}
            for el in tree.iter():
                nodes.setdefault(_local(el.tag), el)
            exe, identity, visuals = nodes.get("Executable"), nodes.get("Identity"), nodes.get("ShellVisuals")
            if exe is None or identity is None:  # expansions have no executable of their own
                continue
            ident = identity.get("Name")
            if not ident:
                continue
            full = next((p for p in packages if p.startswith(ident + "_")), None)
            if not full:
                continue
            parts = full.split("_")
            family = f"{parts[0]}_{parts[-1]}"

            app_id = exe.get("Id") or "Game"
            manifest = os.path.join(content, "appxmanifest.xml")
            try:
                m = re.search(r'<Application\s[^>]*\bId="([^"]+)"', _read(manifest))
                app_id = m.group(1) if m else app_id
            except OSError:  # no appxmanifest.xml: the config's Id
                pass

            name = exe.get("OverrideDisplayName") or (visuals.get("DefaultDisplayName") if visuals is not None else None) or folder
            if name.lower().startswith("ms-resource:"):
                name = _package_string(full, name) or folder  # the install folder is named after the game too
            logo = None
            if visuals is not None:
                for attr in ("Square480x480Logo", "Square150x150Logo", "StoreLogo"):
                    rel = visuals.get(attr)
                    if rel and os.path.isfile(os.path.join(content, rel)):
                        logo = os.path.join(content, rel)
                        break
            games.append(_game("xbox", ident, name,
                               launch={"type": "cmd", "target": f'explorer.exe "shell:AppsFolder\\{family}!{app_id}"'},
                               install_dir=content, local_art=logo))
    return games


FINDERS = {
    "steam": find_steam, "epic": find_epic, "gog": find_gog, "ubisoft": find_ubisoft,
    "ea": find_ea, "battlenet": find_battlenet, "rockstar": find_rockstar, "xbox": find_xbox,
}


# The launchers' own apps, by their name in Windows' installed programs (uninstalling removes the entry).
CLIENT_NAMES = {"epic": "epic games launcher", "ea": "ea app", "ubisoft": "ubisoft connect"}


def clients_on_pc():
    """Which of these launchers' own apps are installed here, e.g. ["ea", "epic"]."""
    names = {(v.get("DisplayName") or "").strip().lower() for _, v in _uninstall_entries()}
    return sorted(k for k, n in CLIENT_NAMES.items() if n in names)


# ---------- uninstalling ----------

def _split_command(cmd):
    """'"C:\\x\\unins000.exe" /SILENT' -> ('C:\\x\\unins000.exe', '/SILENT'): an uninstall string as program + arguments."""
    cmd = (cmd or "").strip()
    m = re.match(r'"([^"]+)"\s*(.*)$', cmd) or re.match(r"(.+?\.exe)\b\s*(.*)$", cmd, re.I)
    return (m.group(1), m.group(2).strip()) if m else (None, None)


def _entry_for_dir(folder):
    """Windows' uninstall entry for whatever is installed in this folder."""
    folder = os.path.normcase(os.path.normpath(folder or "")).rstrip("\\")
    for _, v in _uninstall_entries():
        loc = (v.get("InstallLocation") or "").strip().strip('"')
        if folder and loc and os.path.normcase(os.path.normpath(loc)).rstrip("\\") == folder and v.get("UninstallString"):
            return v


def uninstall_for(game):
    """How to uninstall this installed game: through its own launcher, never by deleting files.
    {"type": "uri"|"cmd", "target", "how": "uninstall"|"open", "where"}: "open" only opens the launcher (or Windows'
    list of apps), where the person picks Uninstall themselves, because that launcher can't be asked from outside."""
    launcher, key = game.get("launcher"), (game.get("id") or "").split(":", 1)[-1]
    folder = game.get("installDir")

    def entry(match):
        return next((v for sub, v in _uninstall_entries() if v.get("UninstallString") and match(sub, v)), None)

    def run(v):
        return {"type": "cmd", "target": v["UninstallString"], "how": "uninstall"} if v else None

    found = None
    if launcher == "steam":
        found = {"type": "uri", "target": f"steam://uninstall/{key}", "how": "uninstall"}
    elif launcher == "ubisoft":
        found = {"type": "uri", "target": f"uplay://uninstall/{key}", "how": "uninstall"}
    elif launcher == "epic":
        # The Epic Games Launcher has no way to be asked to uninstall a game: open its library instead.
        found = {"type": "uri", "target": "com.epicgames.launcher://store/library", "how": "open", "where": "Epic Games Launcher"}
    elif launcher == "gog":
        unins = os.path.join(folder or "", "unins000.exe")
        found = ({"type": "exe", "target": unins, "how": "uninstall"} if folder and os.path.isfile(unins)
                 else run(entry(lambda sub, v: sub.lower() == f"{key}_is1")))
    elif launcher == "ea":
        found = run(entry(lambda sub, v: sub.strip("{}").lower() == key.lower()))
    elif launcher == "battlenet":
        found = run(entry(lambda sub, v: f"--uid={key}" in v["UninstallString"].lower()))
    elif launcher == "rockstar":
        found = run(entry(lambda sub, v: re.search(rf"-uninstall={re.escape(key)}\b", v["UninstallString"], re.I)))
    elif launcher == "xbox":
        # Store apps are uninstalled in Windows' own list of installed apps.
        found = {"type": "uri", "target": "ms-settings:appsfeatures", "how": "open", "where": "Windows Settings"}
    if not found and launcher != "manual" and folder:
        found = run(_entry_for_dir(folder))
    return found


def find_all():
    """Run every finder. One broken launcher never stops the others."""
    games, errors = [], {}
    for launcher, finder in FINDERS.items():
        try:
            games.extend(finder())
        except Exception as e:  # noqa: BLE001 - report and keep going
            errors[launcher] = f"{type(e).__name__}: {e}"
    games.sort(key=lambda g: g["name"].lower())
    return {"games": games, "errors": errors}


if __name__ == "__main__":
    result = find_all()
    for g in result["games"]:
        print(f'{g["launcher"]:<10} {g["name"]:<45} {g["launch"]["target"][:90]}')
    print(f'\n{len(result["games"])} games', result["errors"] or "")
