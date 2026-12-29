"""The live library for the desktop app: the same data as web/library.json, built on this PC.

Two steps, so the window has something to show quickly:
- scan(): launchers, owned games, Steam accounts, art and store details. Takes seconds.
- enrich(): launcher play time, achievements, disk space, DLC sales, friends, profile pictures and news.
  Slower; runs in the background after a scan.

Art stays as web addresses here (the app can load pictures from Steam itself); the artifact export
in tools/ shrinks and embeds them instead.
"""
import base64
import concurrent.futures
import logging
import mimetypes
import os
import re
import time
import urllib.error
import urllib.request

from . import (art, config, ea_account, epic_account, extras, launchers, owned_local, steam_owned, steam_switch, stores,
               ubisoft_account)
from .config import NET_ERRORS

log = logging.getLogger("junction")


def _log(progress, msg):
    if progress:
        progress(msg)


def file_uri(path):
    """A small local picture (a launcher's game icon) as a data: URI."""
    try:
        with open(path, "rb") as f:
            data = f.read()
    except OSError:
        return None
    if len(data) > 400_000:
        return None
    kind = mimetypes.guess_type(path)[0] or "image/png"
    return f"data:{kind};base64," + base64.b64encode(data).decode()


def web_uri(url, timeout=15):
    """A small picture from the web as a data: URI (friends' avatars), or None."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=art.UA), timeout=timeout) as r:
            return "data:image/jpeg;base64," + base64.b64encode(r.read()).decode()
    except Exception:  # noqa: BLE001 - a missing picture is never worth failing for
        return None


NOT_ON_STEAM_FOR = 30 * 86400  # seconds before a game Steam didn't have is looked up again


def _steam_appids(games, progress):
    """Find the Steam app id of games from other launchers, for art and genres. Lookups are cached."""
    known = config.read_cache("appids.json", {})
    version = known.get("_v")
    if known.get("_v") not in (2, 3):  # before 1.0.1 a remaster could match the original: look edition names up again
        known = {n: a for n, a in known.items() if n != "_v" and not art._EDITION.search(n.lower())}
        known["_v"] = 2
    # Before 1.3.1 one could still match the other ("Mafia" and its Definitive Edition), and stayed that way: the ones
    # where only one of the names says remaster are looked up again, once.
    doubt = set()
    if known["_v"] < 3:
        ids = {n: a for n, a in known.items() if isinstance(a, int) and n != "_v"}
        try:
            on_steam = {i["appid"]: i.get("name") or "" for i in art.steam_items(sorted(set(ids.values())))} if ids else {}
            doubt = {n for n, a in ids.items() if a in on_steam and art.remade(on_steam[a]) != art.remade(n)}
            known["_v"] = 3
        except (*NET_ERRORS, ValueError, TimeoutError):
            pass  # next time
    # When Steam last didn't have a game: it may have come there since, so that's asked again after a month.
    now, none = time.time(), known.setdefault("_none", {})
    for name, appid in known.items():
        if appid is None:
            none.setdefault(name, now)
    missing = [g for g in games if g["artAppId"] is None
               and (g["name"] not in known or g["name"] in doubt or now - none.get(g["name"], now) > NOT_ON_STEAM_FOR)]
    if missing:
        _log(progress, f"Looking up {len(missing)} games on Steam")
    def look(name):
        try:
            return name, art.find_steam_appid(name), True
        except (*NET_ERRORS, ValueError, TimeoutError):
            return name, None, False
    # A few at a time: Steam's store search slows down when asked too fast.
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for name, appid, ok in pool.map(look, dict.fromkeys(g["name"] for g in missing)):
            if ok:
                known[name] = appid
                none.pop(name, None)
                if appid is None:
                    none[name] = now
            elif name in doubt:
                known["_v"] = 2  # what it had stays for now, and it's looked up next time
    if missing or doubt or known["_v"] != version:
        config.write_cache("appids.json", known)
    for g in games:
        if g["artAppId"] is None:
            g["artAppId"] = known.get(g["name"])


def _logos_that_exist(appids):
    """Steam's classic logo address is a guess for newer games; check each once and remember."""
    seen = config.read_cache("logos.json", {})
    todo = [a for a in appids if str(a) not in seen]

    def head(appid):
        req = urllib.request.Request(art.art_url(appid, "logo"), headers=art.UA, method="HEAD")
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return appid, r.status == 200
        except urllib.error.HTTPError as e:
            return appid, False if e.code == 404 else None
        except Exception:  # noqa: BLE001 - no answer: check again next time
            return appid, None
    if todo:
        with concurrent.futures.ThreadPoolExecutor(12) as pool:
            for appid, ok in pool.map(head, todo):
                if ok is not None:
                    seen[str(appid)] = ok
        config.write_cache("logos.json", seen)
    return {int(a) for a, ok in seen.items() if ok}


def _remembered(file, keys, ask, max_age, scope=""):
    """{key: value} for these keys, asking only for the ones not asked in the last `max_age` seconds. ask(keys) gives
    {key: value} and leaves out what it got no answer for: that keeps its last value. `scope`: what else the answers
    depend on (a country); another one starts over."""
    kept = config.read_cache(file) or {}
    known = kept.get("known") or {} if kept.get("scope") == scope else {}
    now, keys = time.time(), list(keys)
    todo = [k for k in keys if str(k) not in known or not 0 <= now - known[str(k)][0] < max_age]
    if todo:
        known.update({str(k): [now, v] for k, v in ask(todo).items()})
        known = {str(k): known[str(k)] for k in keys if str(k) in known}
        config.write_cache(file, {"scope": scope, "known": known})
    return {k: known[str(k)][1] for k in keys if str(k) in known}


def accounts_and_keys(settings):
    """[(account settings)], {steamid: api key}. An account without a key borrows another account's."""
    accs = steam_owned.steam_accounts(settings)
    spare = next((a["apiKey"].strip() for a in accs if (a.get("apiKey") or "").strip()), "")
    return accs, {str(a["steamId"]): (a.get("apiKey") or "").strip() or spare for a in accs}


_grid_known = None


def _grid_cover(key, name, max_age=7 * 86400):
    """A SteamGridDB cover by name, remembered in the cache (a miss too, for a week)."""
    global _grid_known
    if _grid_known is None:
        _grid_known = config.read_cache("griddb.json", {})
    hit = _grid_known.get(name)
    if hit and (hit[0] or time.time() - hit[1] < max_age):
        return hit[0]
    try:
        cover = extras.steamgriddb_cover(key, name)
    except (*NET_ERRORS, KeyError, TypeError):  # no answer isn't "it has no cover": ask again next time
        return None
    _grid_known[name] = [cover or "", time.time()]
    try:
        config.write_cache("griddb.json", _grid_known)
    except OSError:
        pass
    return cover


def scan(settings=None, progress=None):
    """Scan this PC. Returns (library dict for the page, the raw game records)."""
    settings = settings if settings is not None else config.load_settings()
    _log(progress, "Finding installed games")
    result = launchers.find_all()
    games = result["games"]
    _log(progress, "Reading your Steam accounts")
    accounts = steam_owned.add_accounts(games, settings)
    _log(progress, "Reading the other launchers")
    owned = owned_local.add_owned(games)
    _steam_appids(games, progress)

    appids = {g["artAppId"] for g in games if g["artAppId"]}
    _log(progress, "Fetching art and genres")
    try:
        urls = art.steam_art(list(appids))
    except (*NET_ERRORS, ValueError, TimeoutError):
        urls = None
    try:
        details = stores.steam_details(appids)
    except (*NET_ERRORS, ValueError, TimeoutError):
        details = None
    unanswered = urls is None or details is None  # the page keeps the art and genres it had (see keep_art)
    urls, details = urls or {}, details or {}
    logos = _logos_that_exist(sorted(a for a in appids if urls.get(a, {}).get("hero")))

    grid_key = (settings.get("steamGridDbKey") or "").strip()
    out = []
    for g in games:
        u = urls.get(g["artAppId"], {}) if g["artAppId"] else {}
        images = {}
        if not g["installed"] and g.get("coverUrl"):  # the launcher's own cover is always the right game
            images["cover"] = g["coverUrl"]
        for kind in ("cover", "hero", "header"):
            if kind not in images and u.get(kind):
                images[kind] = u[kind]
        for kind, address in (g.get("spareArt") or {}).items():
            images.setdefault(kind, address)
        if g["artAppId"] in logos and u.get("logo"):
            images["logo"] = u["logo"]
        if g.get("localArt"):
            icon = file_uri(g["localArt"])
            if icon:
                images["icon"] = icon
        if grid_key and not unanswered and not images.get("cover") and not images.get("header"):
            cover = _grid_cover(grid_key, g["name"])
            if cover:
                images["cover"] = cover
        d = details.get(g["artAppId"], {})
        out.append({
            "id": g["id"], "name": g["name"], "launcher": g["launcher"], "installed": g["installed"],
            "installDir": g["installDir"], "launch": g["launch"]["target"],
            "steamAppId": g["artAppId"], "playtimeMinutes": g["playtimeMinutes"],
            "lastPlayed": g["lastPlayed"], "hiddenByDefault": g["hiddenByDefault"],
            "owners": g["owners"], **({"alias": g["alias"]} if g.get("alias") else {}), "art": images, "media": None, "achievements": None,
            **{k: d.get(k) for k in ("tags", "released", "score", "scoreCount")},
        })
    lib = {"scannedAt": int(time.time()), "launchers": launchers.LAUNCHERS,
           "steamAccounts": accounts, "ownedSources": owned, "steamSignedIn": steam_switch.signed_in_steamid(),
           "games": out, "errors": result["errors"], "clientsOnPc": launchers.clients_on_pc()}
    if unanswered:
        keep_art(lib, config.read_cache("library.json"))
    return lib, games


def keep_art(lib, old):
    """Steam didn't answer: the art, genres and scores of the last scan, for games that are still the same on Steam."""
    prev = {g["id"]: g for g in (old or {}).get("games") or []}
    for g in lib["games"]:
        p = prev.get(g["id"])
        if not p or not g["steamAppId"] or p.get("steamAppId") != g["steamAppId"]:
            continue
        g["art"] = {**(p.get("art") or {}), **g["art"]}
        for k in ("tags", "released", "score", "scoreCount"):
            if g.get(k) is None:
                g[k] = p.get(k)


def folder_size(path):
    total, stack = 0, [path]
    while stack:
        try:
            with os.scandir(stack.pop()) as it:
                for e in it:
                    try:
                        if e.is_dir(follow_symlinks=False):
                            stack.append(e.path)
                        else:
                            total += e.stat(follow_symlinks=False).st_size
                    except OSError:
                        pass
        except OSError:
            pass
    return total


def add_sizes(lib, max_age=86400):
    """Disk space of installed games. Folder sizes are remembered for a day."""
    known = config.read_cache("sizes.json", {})
    now = time.time()
    for g in lib["games"]:
        d = g.get("installDir") if g["installed"] else None
        if not d:
            g["sizeBytes"] = None
            continue
        hit = known.get(d)
        if not hit or now - hit[1] > max_age:
            hit = known[d] = [folder_size(d), now]
        g["sizeBytes"] = hit[0]
    config.write_cache("sizes.json", known)


def _ubisoft_times(games):
    """Ubisoft's play time: what Ubisoft Connect last saved on this PC, and (signed in) what Ubisoft counts now.
    Either one going wrong keeps the other."""
    try:
        times = owned_local.ubisoft_playtime()
    except Exception as e:  # noqa: BLE001 - a changed file format
        log.warning("Ubisoft play time on this PC couldn't be read: %s: %s", type(e).__name__, e)
        times = {}
    try:
        times.update(ubisoft_account.playtime({g["id"].split(":", 1)[1]: g["name"] for g in games
                                               if g["launcher"] == "ubisoft"}))
    except Exception as e:  # noqa: BLE001 - what's on this PC is still something
        log.warning("Ubisoft play time from Ubisoft: %s: %s", type(e).__name__, e)
    return times


def add_launcher_playtime(games):
    """Play time the launchers count themselves: GOG Galaxy, Ubisoft Connect (up to date when signed in), Epic and EA
    (when signed in), and Battle.net's last played.
    `playtimeFrom: "launcher"` tells playtime.apply() that this total already holds any time Junction counted."""
    by_id, by_name = (lambda g: g["id"].split(":", 1)[1]), (lambda g: art.title_key(g["name"]))
    readers = {"gog": (owned_local.gog_playtime, by_id), "ubisoft": (lambda: _ubisoft_times(games), by_id),
               "epic": (epic_account.playtime, by_id), "ea": (ea_account.playtime, by_name),
               "battlenet": (lambda: {k: (None, t) for k, t in owned_local.battlenet_last_played().items()},
                             lambda g: launchers.bnet_product(by_id(g)))}
    present = {g["launcher"] for g in games}
    for launcher, (read, key) in readers.items():
        if launcher not in present:  # no games of it: nothing to ask it
            continue
        try:
            times = read()
        except Exception as e:  # noqa: BLE001 - a changed file format or an expired sign-in must not stop the rest
            log.warning("Play time from %s: %s: %s", launcher, type(e).__name__, e)
            continue
        for g in games:
            hit = g["launcher"] == launcher and times.get(key(g))
            if not hit:
                continue
            minutes, last = hit
            if minutes:
                g["playtimeMinutes"], g["playtimeFrom"] = minutes, "launcher"
            g["lastPlayed"] = max(g.get("lastPlayed") or 0, last or 0) or None


_friends_games = {}  # {friend id: {appid, ...}} from the last time Steam told


def friend_owners(friends, appids):
    """{"appid": [place in `friends`, ...]}: which friends own each of these games."""
    wanted, owners = set(appids), {}
    for i, fr in enumerate(friends or []):
        for a in wanted & _friends_games.get(fr["id"], set()):
            owners.setdefault(str(a), []).append(i)
    return owners


def game_appids(lib):
    return {int(g["steamAppId"]) for g in lib["games"] if g.get("steamAppId")}


def add_extras(lib, settings=None, inline=web_uri, store_appids=(), progress=None):
    """DLC on sale, Steam friends and your own profile pictures (also used by tools/export_extras.py)."""
    settings = settings if settings is not None else config.load_settings()
    games = lib["games"]

    _log(progress, "Checking DLC sales")
    appids = sorted({g["steamAppId"] for g in games if g["launcher"] == "steam" and g.get("steamAppId")
                     and (g.get("playtimeMinutes") or g["installed"])})
    sales = _remembered("dlc_sales.json", appids, extras.steam_dlc_sales, 3 * 3600, scope=config.country())
    had = lib.get("dlcSales") or {}
    lib["dlcSales"] = {str(a): v for a in appids if (v := sales.get(a, had.get(str(a))))}

    _log(progress, "Loading Steam friends")
    accs, keys = accounts_and_keys(settings)
    spare = next(iter(k for k in keys.values() if k), "")
    known = config.read_cache("friends_games.json") or {}
    try:
        friends, owned = extras.steam_friends({k: v for k, v in keys.items() if v}, keys, known)
        config.write_cache("friends_games.json", known)
    except NET_ERRORS:
        friends, owned = None, {}  # Steam didn't answer: keep the friends you had
    mine = extras.steam_profiles(spare, [str(a["steamId"]) for a in lib.get("steamAccounts") or []])
    for a in lib.get("steamAccounts") or []:
        pic = (mine.get(str(a["steamId"])) or {}).get("avatar")
        # Without an answer from Steam, the picture you had stays.
        a["avatar"] = (inline(pic) if inline else pic) if pic else a.get("avatar")
    mine = game_appids(lib)
    for fr in friends or []:
        if inline and fr["avatar"]:
            fr["avatar"] = inline(fr["avatar"])
        fr["owns"] = len(mine & set(owned.get(fr["id"], ())))
    if friends is not None:
        _friends_games.clear()
        _friends_games.update({f: set(appids or ()) for f, appids in owned.items()})
        lib["friends"] = friends
        lib["friendOwners"] = friend_owners(friends, mine | {int(a) for a in store_appids})


def add_news(lib):
    """Each Steam game's latest developer announcements."""
    appids = sorted({g["steamAppId"] for g in lib["games"] if g.get("steamAppId")})
    news, had = _remembered("news.json", appids, extras.steam_news, 6 * 3600), lib.get("news") or {}
    lib["news"] = {str(a): n for a in appids if (n := news.get(a, had.get(str(a))))}


def epic_namespace(g):
    """An Epic game's catalogue namespace, from the launcher link Junction made for it (see launchers.find_epic)."""
    m = re.match(r"com\.epicgames\.launcher://apps/([^%/?]+)%3A", g.get("launch") or "")
    return m.group(1) if m else None


def _signed_in_counts(games, launcher, key, read, unplayed=False):
    """game["achievements"] = {launcher: [unlocked, total]} for the played games of a launcher you sign in to.
    `key(game)` names a game the way `read(keys)` answers: {key: [unlocked, total], or None when the launcher didn't
    answer for that game}, games without achievements left out, {} when not signed in.
    `unplayed`: games without play time are asked too, and counted when you unlocked something in them (like GOG's)."""
    mine = [g for g in games if g["launcher"] == launcher]
    asked = {g["id"]: k for g in mine if (unplayed or g.get("playtimeMinutes")) and (k := key(g))}
    if not asked:
        return
    try:
        counts = read(sorted(set(asked.values())))
    except Exception:  # noqa: BLE001 - the sign-in ran out or the launcher didn't answer: keep the counts there were
        return
    for g in mine:
        n = counts.get(asked.get(g["id"]), False)
        if n is None:
            continue
        if n and not n[0] and not g.get("playtimeMinutes"):
            n = False  # not played, nothing unlocked
        g["achievements"] = {launcher: n} if n else None


def add_achievement_counts(lib, settings=None, fresh=False):
    """game["achievements"] = {whose: [unlocked, total]}: per Steam account for played Steam games, "gog" for GOG
    games you played or unlocked something in (from Galaxy, on this PC), "epic" and "ea" for played Epic and EA games
    (signed in), and "ubisoft" for Ubisoft games you played or unlocked something in (signed in: Ubisoft answers for
    all of them in one go). `fresh`: ask Steam again, also for games not played since the last time."""
    settings = settings if settings is not None else config.load_settings()
    _, keys = accounts_and_keys(settings)
    try:
        gog = owned_local.gog_achievements() if any(g["launcher"] == "gog" for g in lib["games"]) else None
    except Exception:  # noqa: BLE001 - a changed database keeps the counts it had
        gog = None
    for g in lib["games"]:
        mine = gog.get(g["id"].split(":", 1)[1]) if gog is not None and g["launcher"] == "gog" else None
        done = sum(1 for a in mine or [] if a[5])
        if mine and (done or g.get("playtimeMinutes")):
            g["achievements"] = {"gog": [done, len(mine)]}
        elif gog is not None and g["launcher"] == "gog":
            g["achievements"] = None
    _signed_in_counts(lib["games"], "epic", epic_namespace, epic_account.achievement_counts)
    _signed_in_counts(lib["games"], "ea", lambda g: art.title_key(g["name"]), ea_account.achievement_counts)
    ubisoft = {g["id"].split(":", 1)[1]: g["name"] for g in lib["games"] if g["launcher"] == "ubisoft"}
    _signed_in_counts(lib["games"], "ubisoft", lambda g: g["id"].split(":", 1)[1],
                      lambda ids: ubisoft_account.achievement_counts({p: ubisoft[p] for p in ids}), unplayed=True)
    steam =[g for g in lib["games"] if g["launcher"] == "steam"]
    shim = [{"launcher": g["launcher"], "playtimeMinutes": g.get("playtimeMinutes"), "owners": g.get("owners") or [],
             "lastPlayed": g.get("lastPlayed"), "artAppId": g.get("steamAppId")} for g in steam]
    known = config.read_cache("achievement_counts.json") or {}
    extras.achievements(shim, keys, known, max_age=0 if fresh else 3 * 86400)
    config.write_cache("achievement_counts.json", known)
    for g, s in zip(steam, shim):
        # Steam not answering for a game keeps the counts it had, but only for accounts still listed with a key
        # (a removed account's counts go).
        kept = {sid: v for sid, v in (g.get("achievements") or {}).items() if keys.get(sid)}
        kept.update(s.get("achievements") or {})
        g["achievements"] = kept or None


# Launchers whose own play time Junction reads (Steam, and add_launcher_playtime's). The others' games are timed by
# Junction itself, which counts a session the moment it ends.
REREAD = ("steam", "gog", "ubisoft", "epic", "ea", "battlenet")


def reread(game, settings=None):
    """One game's play time, last played and achievement count read again from its launcher, for after it closed.
    Returns those fields as they are now (the same values as before when the launcher didn't answer)."""
    settings = settings if settings is not None else config.load_settings()
    g = {k: (list(v) if isinstance(v, list) else dict(v) if isinstance(v, dict) else v) for k, v in game.items()}
    if g["launcher"] == "steam":
        minutes, last = steam_owned.played(g["steamAppId"], g.get("owners"), settings)
        if minutes:  # (never less: an account that didn't answer isn't in it)
            g["playtimeMinutes"] = max(minutes, g.get("playtimeMinutes") or 0)
        g["lastPlayed"] = max(g.get("lastPlayed") or 0, last or 0) or None
    else:
        add_launcher_playtime([g])
    add_achievement_counts({"games": [g]}, settings, fresh=True)
    return {k: g.get(k) for k in ("playtimeMinutes", "playtimeFrom", "lastPlayed", "achievements")}


def enrich(lib, settings=None, store_appids=(), progress=None):
    """Everything slower than a scan. Changes `lib` in place."""
    settings = settings if settings is not None else config.load_settings()
    steps = [
        # Play time first: which games count as played decides whose achievements are counted.
        ("Reading launcher play time", lambda: add_launcher_playtime(lib["games"])),
        ("Measuring installed games", lambda: add_sizes(lib)),
        # A few questions to Steam, so before the hundreds about achievements and news, which it can cut off.
        ("Friends, DLC sales and profile pictures",
         lambda: add_extras(lib, settings, inline=None, store_appids=store_appids, progress=progress)),
        ("Counting achievements", lambda: add_achievement_counts(lib, settings)),
        ("Loading news", lambda: add_news(lib)),
    ]
    for label, step in steps:
        _log(progress, label)
        try:
            step()
        except Exception as e:  # noqa: BLE001 - one failed extra never loses the others
            lib.setdefault("errors", {})[label] = f"{type(e).__name__}: {e}"


# ---------- per-game details, loaded when a game page asks ----------

NEW_CDN = "https://shared.akamai.steamstatic.com/community_assets/images/apps/"
OLD_CDN = "https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/"


def achievements_for(appid, owners, settings=None):
    """One game's achievements in the page's format, with icon addresses instead of sprite sheets."""
    settings = settings if settings is not None else config.load_settings()
    _, keys = accounts_and_keys(settings)
    key = next((keys[s] for s in owners if keys.get(s)), next(iter(k for k in keys.values() if k), ""))
    if not key:
        return None
    v = extras.achievement_list(key, appid, [s for s in owners if s] or list(keys))
    if not v:
        return None
    fix = lambda u: (u or "").replace(OLD_CDN, NEW_CDN) or None  # noqa: E731 - newer icons only live there
    return {
        # [name, description, hidden, % of players, sheet, slot, icon, grey icon]
        "list": [[a["name"], a["desc"], int(a["hidden"]), a["pct"], -1, -1, fix(a["icon"]), fix(a["icongray"])]
                 for a in v["list"]],
        "who": v["who"],
    }


def gog_achievements_for(product):
    """One GOG game's achievements from Galaxy, in the same format, under "gog" as whose they are."""
    v = owned_local.gog_achievements(product).get(str(product))
    if not v:
        return None
    return {"list": [[name, desc, 0, pct, -1, -1, icon, gray] for name, desc, pct, icon, gray, _ in v],
            "who": {"gog": [at for *_, at in v]}}


def media_for(appid):
    return extras.steam_media([int(appid)]).get(int(appid))
