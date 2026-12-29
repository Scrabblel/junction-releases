"""Junction's desktop window: web/index.html in a native window, with this API behind it.

    python -m junction.app

The page calls these methods through window.pywebview.api (see `host` in web/index.html).
The window opens on the last scan straight away and refreshes it in the background; when fresh
data is ready, the page is told to redraw.
"""
import copy
import ctypes
import datetime
import json
import logging
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import traceback
import urllib.parse
import webbrowser
from concurrent.futures import ThreadPoolExecutor

import webview

from . import (art, backup, config, ea_account, ending, epic_account, keys, launchers, library, live_store, logs, overlay, pad, playtime,
               page, recap, running, shortcuts, signins, startup, steam_switch, titlebar, ubisoft_account, updates, xbox_progress)

log = logging.getLogger("junction")

LIB_VERSION = 1          # bump when the cached library's shape changes
ACH_TTL = 10 * 60        # seconds a game's achievements stay cached
# After a game closes its launcher counts the session a little later: its hours and achievements are read again this
# many seconds after it closed, the second time only when the first didn't show new hours yet.
REREAD_AFTER = (60, 300)
STEAM_LOOK_EVERY = 5     # seconds between looks at which Steam game runs (also ones started outside Junction)
EPIC_UPDATES_FIRST, EPIC_UPDATES_EVERY = 60, 30 * 60  # seconds before Epic's newest versions are asked, and between
WATCH_EVERY = 5          # seconds between checks for games installed or removed while the app is open
STORE_CHECK = 30 * 60    # seconds between checks whether the Store's prices are due again (also while in the tray)
HUNG_RELOAD_AFTER = 15   # seconds after WebView2 says the page stopped responding before Junction looks again
_STARTED = time.time()
RESTART_AFTER = 5        # seconds without a shutdown going on before Junction starts again after losing WebView2
PAGE_RELOADS = 3         # automatic page reloads per 10 minutes at most: more, and something keeps breaking it
ENRICHED = ("friends", "friendOwners", "dlcSales", "news")
# Pages the settings dialogs may open in the browser (where people make their keys).
KEY_SITES = {"steamcommunity.com", "isthereanydeal.com", "www.steamgriddb.com"}
# Launchers you can sign in to for their play time: (module, name).
SIGN_INS = {"epic": (epic_account, "Epic"), "ea": (ea_account, "EA"), "ubisoft": (ubisoft_account, "Ubisoft")}


def _merge_extras(new, old):
    """Keep the slow extras of the previous library until enrich() has fresh ones."""
    if not old:
        return
    for k in ENRICHED:
        if k in old and k not in new:
            new[k] = old[k]
    pics = {a["steamId"]: a.get("avatar") for a in old.get("steamAccounts") or []}
    for a in new.get("steamAccounts") or []:
        a.setdefault("avatar", pics.get(a["steamId"]))
    prev = {i: g for g in old.get("games") or [] for i in (*(g.get("alias") or ()), g["id"])}
    signed_in = signins.overview()  # after signing out, that store's numbers go
    for g in new["games"]:
        # (An EA game has another id once it's installed: each knows the other's as its alias.)
        p = next((prev[i] for i in (g["id"], *(g.get("alias") or ())) if i in prev), None)
        if not p:
            continue
        if g.get("achievements") is None and p.get("achievements") is not None \
                and (g["launcher"] not in SIGN_INS or g["launcher"] in signed_in):
            g["achievements"] = p["achievements"]
        if g.get("sizeBytes") is None and p.get("sizeBytes") is not None and g.get("installed"):
            g["sizeBytes"] = p["sizeBytes"]
        # (Ubisoft's play time is also on this PC, signed in or not.)
        if (p.get("playtimeFrom") or g["launcher"] in ("gog", "battlenet")) and (
                g["launcher"] not in SIGN_INS or g["launcher"] == "ubisoft" or g["launcher"] in signed_in):
            # launcher play time comes from enrich()
            if not g.get("playtimeMinutes") and p.get("playtimeMinutes"):
                g["playtimeMinutes"], g["playtimeFrom"] = p["playtimeMinutes"], p.get("playtimeFrom")
            g["lastPlayed"] = g.get("lastPlayed") or p.get("lastPlayed")


def _take_enriched(lib, enriched, newer=()):
    """Put what a refresh found (friends, news, achievements, sizes, launcher play time) into `lib`, a newer scan
    that finished while the refresh ran. Unlike _merge_extras, the refresh's values win, except the hours and
    achievements of `newer`: games read again after they closed, while the refresh was under way."""
    for k in ENRICHED:
        if k in enriched:
            lib[k] = enriched[k]
    pics = {a["steamId"]: a.get("avatar") for a in enriched.get("steamAccounts") or []}
    for a in lib.get("steamAccounts") or []:
        if pics.get(a["steamId"]):
            a["avatar"] = pics[a["steamId"]]
    found = {g["id"]: g for g in enriched.get("games") or []}
    for g in lib.get("games") or []:
        e = found.get(g["id"])
        if not e:
            continue
        if e.get("sizeBytes") is not None and g.get("installed") and g.get("installDir") == e.get("installDir"):
            g["sizeBytes"] = e["sizeBytes"]
        if g["id"] in newer:
            continue
        if e.get("achievements") is not None:
            g["achievements"] = e["achievements"]
        if e.get("playtimeFrom") == "launcher" and e.get("playtimeMinutes"):
            g["playtimeMinutes"], g["playtimeFrom"] = e["playtimeMinutes"], "launcher"
        g["lastPlayed"] = max(g.get("lastPlayed") or 0, e.get("lastPlayed") or 0) or None


# Big screen: how many pixels across the page is drawn for, before it's zoomed to the screen, and how many down it needs
# at least (an ultrawide screen is wide but not high).
BIG_WIDTH, BIG_HEIGHT = 1280, 680


class Api:
    """Everything the page can ask for. Only public methods are visible to the page."""

    def __init__(self):
        self._window = None
        self._big = False          # the Big screen layout: drawn larger to fill the screen
        self._full_later = None    # full screen to switch to once the window shows (it starts hidden in the tray)
        self._lib = None
        self._raw = None
        self._launch = config.read_cache("launch.json", {})
        self._lib_lock = threading.Lock()
        self._busy = threading.Lock()  # one background refresh at a time
        self._scan_lock = threading.RLock()  # one scan at a time (a refresh, Rescan or a new install)
        self._scanning = False
        self._swap = threading.Lock()  # replacing self._lib (a published library is never changed in place)
        self._wanted = 0  # a refresh asked for while one runs: 1 = refresh, 2 = rescan first
        self._wanted_lock = threading.Lock()
        self._store = None
        self._store_lock = threading.Lock()
        self._store_refreshing = False
        self._ach = {}
        self._installed_sig = None
        self._tray = None
        self._quitting = False
        self._backup = None  # the backup picked to restore, once it's been read
        self._window_asked = threading.Event()  # someone asked for the window (see _start_again)
        self._ending = ending.Watch(lambda: self._tracker.save_now(), (ending.SHUTDOWN, ending.TASK_MANAGER))
        self._retry = None  # the refresh waiting for Steam's block to end, or for the internet
        self._missed = 0    # how many refreshes in a row a launcher or Steam didn't answer
        self._reread_at = {}  # game id -> when it was last read again after closing
        self._year_hours = None  # play_stats' months, for an hour
        self._own_frame = False  # True once Junction draws its own title bar
        self._overlay = None  # the overlay over a game (overlay.Overlay)
        self._pending_play = None  # a game to start once the page is up (Junction.exe --play, from a shortcut)
        self._page_up = False
        self._tracker = playtime.Tracker(self._played, self._closed)
        self._running = running.Games(lambda: self._js(f"window.junctionRunning && junctionRunning({json.dumps(self._running.view())})"),
                                      self._closed, self._session)
        self._after_play = {}  # game id -> the latest close's reread (a newer close of the same game replaces it)
        self._after_play_lock = threading.Lock()
        self._epic_latest = {}  # Epic app name -> its newest version (signed in to Epic), for its updates
        self._xbox_names, self._xbox_asking = None, set()  # Store id -> name, for Xbox downloads not installed yet
        self._sign_in_lock = threading.Lock()
        self._programs_lock = threading.Lock()  # one "Start this program?" at a time
        self._updates = updates.Updater(lambda info: self._js(f"window.junctionUpdate && junctionUpdate({json.dumps(info)})"))

    # ---------- talking back to the page ----------

    def _js(self, code):
        try:
            page.run(self._window, code)  # (not evaluate_js: that waits forever for a page that's gone)
        except Exception:  # noqa: BLE001 - the window may be closing
            pass

    def _progress(self, msg):
        self._js(f"window.junctionProgress && junctionProgress({json.dumps(str(msg))})")

    def _push(self, what, info=None):
        self._js(f"window.junctionRefresh && junctionRefresh({json.dumps(what)}, {json.dumps(info)})")

    # ---------- library ----------

    def _scan(self, sizes=False):
        """Scan now, keep the extras of the last library, and remember how to launch each game.
        With sizes=True the disk sizes are measured before the library is published (the install watch)."""
        with self._scan_lock:
            self._scanning = True
            try:
                return self._scan_now(sizes)
            finally:
                self._scanning = False

    def _scan_now(self, sizes):
        lib, raw = library.scan(progress=self._progress)
        lib["version"] = LIB_VERSION
        if sizes:
            library.add_sizes(lib)
        with self._swap:
            _merge_extras(lib, self._lib)
            self._raw = raw
            self._launch = {g["id"]: g["launch"] for g in raw}
            self._lib = lib
        # What's installed now, so the install watch doesn't rescan (and toast) for what this scan already saw. A
        # launcher that couldn't be read keeps its games: they're not gone, and not new when it reads again.
        self._installed_sig = {g["id"] for g in raw if g.get("installed")} | {
            i for i in self._installed_sig or () if i.split(":", 1)[0] in (lib.get("errors") or {})}
        config.write_cache("launch.json", self._launch)
        config.write_cache("library.json", lib)
        return lib

    def _enrich(self):
        base, began = self._lib, time.time()
        lib = copy.deepcopy(base)
        library.enrich(lib, store_appids=self._store_appids())
        with self._swap:
            if self._lib is base:
                self._lib = lib
            else:  # a scan (Rescan, a new install) finished meanwhile: keep its games, add what this found
                merged = copy.deepcopy(self._lib)
                _take_enriched(merged, lib, {i for i, at in self._reread_at.items() if at > began})
                self._lib = merged
            current = self._lib
        config.write_cache("library.json", current)
        self._push("library")

    def _background(self, rescan):
        """Refresh behind the page. Asked again while one runs, the running one goes round once more when it's
        done (with a rescan if any of the asks wanted one), so a saved key or a sign-in is never left out."""
        with self._wanted_lock:
            self._wanted = max(self._wanted, 2 if rescan else 1)
        while self._wanted and not self._quitting:
            if not self._busy.acquire(blocking=False):
                return  # the one running picks it up
            try:
                with self._wanted_lock:
                    rescan, self._wanted = self._wanted == 2, 0
                if rescan:
                    try:
                        self._scan()
                        self._push("library")
                    except Exception:  # noqa: BLE001 - offline or a launcher hiccup: the extras still refresh
                        traceback.print_exc()
                if self._lib:
                    self._enrich()
            except Exception:  # noqa: BLE001
                traceback.print_exc()
            finally:
                self._busy.release()
        self._again_after_pause()

    def _again_after_pause(self):
        """Not everything was read: refresh again after the pause Steam asked for, or, when there was no answer at all
        (the PC started without internet, say) or a launcher's list couldn't be read, after a longer and longer wait."""
        wait, lib = art.steam_paused(), self._lib or {}
        missed = any(a.get("noAnswer") for a in lib.get("steamAccounts") or []) \
            or any(s.get("error") for s in (lib.get("ownedSources") or {}).values())
        if not missed:
            self._missed = 0
        if not (wait or missed) or self._retry or self._quitting:
            return
        if not wait:
            wait = min(60 * 2 ** self._missed, 30 * 60)
            self._missed = min(self._missed + 1, 6)

        def again():
            self._retry = None
            # The scan too, when that's where there was no answer (your games themselves).
            self._start(rescan=missed or any(a.get("error") for a in (self._lib or {}).get("steamAccounts") or []))
        self._retry = threading.Timer(wait + 5, again)
        self._retry.daemon = True
        self._retry.start()

    def _start(self, rescan):
        threading.Thread(target=self._background, args=(rescan,), daemon=True).start()

    # ---------- noticing installs and uninstalls ----------

    def _watch(self):
        """Every few seconds, ask the launchers which games are installed (a ~0.1 s local check).
        When that changes, rescan and tell the page which games came and went."""
        while True:
            time.sleep(WATCH_EVERY)
            lib = self._lib
            if not lib:
                continue
            try:
                found = launchers.find_all()
            except Exception:  # noqa: BLE001
                continue
            if self._installed_sig is None:
                self._installed_sig = {g["id"] for g in lib["games"] if g["installed"]}
            # A launcher that couldn't be read just now would look like an uninstall: keep its games as they were.
            failed = set(found["errors"])
            now = {g["id"] for g in found["games"]} | {i for i in self._installed_sig if i.split(":", 1)[0] in failed}
            # The last scan couldn't read a launcher that reads fine now: its games may be missing, so scan again.
            stale = not failed and any(k in launchers.LAUNCHERS for k in (lib.get("errors") or {}))
            if (now == self._installed_sig and not stale) or self._scanning or self._quitting:
                continue
            before = self._installed_sig
            try:
                old = {g["id"]: g["name"] for g in lib["games"]}
                new = self._scan(sizes=True)
                names = {g["id"]: g["name"] for g in new["games"]}
                self._push("library", {"installed": [names.get(i, i) for i in sorted(now - before)],
                                       "removed": [old.get(i, i) for i in sorted(before - now)]})
                self._installed_sig = now  # exactly what this look saw, so the watch settles
            except Exception:  # noqa: BLE001 - offline, say: try again in a minute (the change is still there)
                traceback.print_exc()
                time.sleep(60)

    def _view(self):
        """The library as the page sees it: with the play time Junction counted itself, and which launcher
        sign-ins have run out (so the page can ask to sign in again)."""
        return dict(playtime.apply(self._lib), signins=signins.overview(), steamQuiet=self._steam_quiet()) if self._lib else self._lib

    def _steam_quiet(self):
        """Steam isn't answering, so the page can say why things are a bit out of date: {"until": when Junction asks
        again by itself (0: it's the internet, or Steam is down)}. None when all is well."""
        wait = art.steam_paused("")  # everything waits, not one kind of question for a moment
        missed = self._raw is not None and any(a.get("noAnswer") for a in (self._lib or {}).get("steamAccounts") or [])
        if not wait and not missed:
            return None
        wait = wait or art.steam_paused()
        return {"until": int(time.time() + wait) if wait else 0}

    def _played(self):
        """A game Junction started began or stopped: update Continue playing and the tray."""
        self._update_tray()
        self._push("library")

    # ---------- after a game closes: its hours and achievements read again ----------

    def _session(self, game_id, start, end):
        """A game started from Junction closed. Games Junction times itself have their days already; for Steam and GOG
        ones, note the days played (their launchers keep the totals). Every one keeps the session itself, for Stats."""
        g = self._game(game_id)
        try:
            if g and not playtime.counts(g):
                playtime.add_seen(game_id, start, end)
            if g:
                playtime.add_run(game_id, start, end)
        except OSError:
            traceback.print_exc()

    def _closed(self, game_id):
        """A game closed (started from Junction or not). Its launcher's hours and achievements are read again, so the
        page doesn't show the old ones until the next refresh. Games only Junction times are up to date already."""
        launcher = str(game_id).split(":", 1)[0]
        if launcher not in library.REREAD or (launcher in ("epic", "ea") and not signins.get(launcher)):
            return
        me = object()
        with self._after_play_lock:
            self._after_play[game_id] = me  # the same game closing twice (watched twice, or played again): one reread
        threading.Thread(target=self._reread_after_play, args=(game_id, me), daemon=True).start()

    def _reread_after_play(self, game_id, me):
        g = self._game(game_id)
        before = g.get("playtimeMinutes") if g else None
        waited = 0
        try:
            for at in REREAD_AFTER:
                time.sleep(at - waited)
                waited = at
                with self._after_play_lock:
                    if self._after_play.get(game_id) is not me or self._quitting:
                        return
                fresh = self._reread(game_id)
                if fresh is None or (fresh.get("playtimeMinutes") or 0) != (before or 0):
                    return  # gone from the library, or the launcher has counted the session
        except Exception as e:  # noqa: BLE001 - a launcher not answering waits for the next refresh
            logging.getLogger("junction").warning("Reading %s again after playing: %s: %s", game_id, type(e).__name__, e)
        finally:
            with self._after_play_lock:
                if self._after_play.get(game_id) is me:
                    self._after_play.pop(game_id)

    def _reread(self, game_id):
        """Read one game's hours and achievements again and show them. Returns what it read, None when the game
        isn't in the library."""
        g = self._game(game_id)
        if not g:
            return None
        fresh = library.reread(g)
        self._reread_at[game_id] = time.time()
        changed = {k: v for k, v in fresh.items() if g.get(k) != v}
        if changed:
            with self._swap:  # a published library is never changed in place: a new one, sharing the other games
                lib = self._lib
                self._lib = dict(lib, games=[dict(x, **changed) if x["id"] == game_id else x for x in lib["games"]])
                current = self._lib
            config.write_cache("library.json", current)
            # The game page loads its achievement list once: this one has to load again.
            ach = str(g["steamAppId"]) if g["launcher"] == "steam" else game_id
            self._ach.pop(ach, None)
            log_changed = {k: v for k, v in changed.items() if k != "achievements"}
            logging.getLogger("junction").info("Read %s again after playing: %s", game_id, log_changed or "achievements")
            self._push("library", {"played": [ach], "closed": [game_id]})  # closed: for the page's "you played" card
        return fresh

    def _watch_epic_updates(self):
        """Signed in to Epic: which version of each game is the newest, now and then. An Epic game whose installed
        version differs has an update waiting (get_downloads)."""
        time.sleep(EPIC_UPDATES_FIRST)
        while not self._quitting:
            if signins.get("epic") and not (signins.get("epic") or {}).get("expired"):
                try:
                    self._epic_latest = epic_account.latest_versions()
                except Exception as e:  # noqa: BLE001 - offline, or the sign-in ran out: the next look tries again
                    logging.getLogger("junction").warning("Epic updates couldn't be checked: %s", type(e).__name__)
            else:
                self._epic_latest = {}
            time.sleep(EPIC_UPDATES_EVERY)

    def _epic_updates(self):
        """[{id, name, done, total, paused, update}] for Epic games with a newer version than the one installed. Epic
        doesn't say how big the update is (total 0); the Epic Games Launcher downloads it when the game starts."""
        latest = self._epic_latest
        if not latest:
            return []
        out = []
        for app, have in launchers.epic_versions().items():
            g = self._game(f"epic:{app}")
            if g and latest.get(app) and latest[app] != have:
                out.append({"id": g["id"], "name": g["name"], "done": 0, "total": 0, "paused": True, "update": True})
        return out

    def _watch_steam_games(self):
        """Steam games started outside Junction (from Steam itself, a shortcut): Steam names the running one in the
        registry. When it stops being that game, that game closed."""
        last = None
        while not self._quitting:
            time.sleep(STEAM_LOOK_EVERY)
            now = steam_switch.running_appid()
            if last and now != last:
                self._closed(f"steam:{last}")
            last = now

    def get_library(self):
        with self._lib_lock:
            if self._lib is None:
                cached = config.read_cache("library.json")
                if cached and cached.get("version") == LIB_VERSION:
                    self._lib = cached
                    self._start(rescan=True)   # show the last scan now, refresh behind it
                else:
                    self._scan()               # first start: nothing to show yet
                    self._start(rescan=False)
            self._update_tray()
            return self._view()

    def rescan(self):
        ea_account.ask_again()
        self._scan()  # doesn't wait for the slower refresh behind the page; that one keeps this scan's games
        self._start(rescan=False)
        self._update_tray()
        return self._view()

    # ---------- playing ----------

    def _game(self, game_id):
        return next((g for g in (self._lib or {}).get("games", []) if g["id"] == game_id), None)

    @staticmethod
    def _program_known(path):
        """A program added by hand that the person already said yes to."""
        return os.path.normcase(os.path.abspath(path)) in (config.load_settings().get("allowedPrograms") or [])

    def _program_allowed(self, path):
        """A game added by hand is only a path the page hands over, so the first time each program starts, Windows
        asks whether that's right. Otherwise anything that got into the page could start any program on the PC."""
        key = os.path.normcase(os.path.abspath(path))
        with self._programs_lock:
            if self._program_known(path):
                return True
            if not _ask_windows(f"Start this program?\n\n{path}\n\nIt was added to Junction by hand. Junction asks once "
                                "for each program, so it never starts one you didn't choose."):
                return False
            with config.settings_lock:
                s = config.load_settings()
                s["allowedPrograms"] = (s.get("allowedPrograms") or []) + [key]
                try:
                    config.save_settings(s)
                except OSError:  # it starts now; Windows asks again next time
                    traceback.print_exc()
            return True

    def _run(self, game_id, steam_id, target):
        launch = self._launch.get(game_id)
        if game_id.startswith("manual:") and target:
            if not os.path.isfile(target):
                return {"error": f"{target} doesn't exist anymore."}
            if not self._program_allowed(target):
                return {"error": "Junction didn't start it."}
            launch = {"type": "exe", "target": target, "cwd": os.path.dirname(target)}
        if not launch:
            return {"error": "Junction can't find this game anymore. Press Rescan at the top right."}
        try:
            t = launch["target"]
            if launch["type"] == "uri":
                if steam_id and t.startswith("steam://"):
                    skip = config.load_settings().get("skipSteamPicker", False)  # may Junction turn Steam's picker off
                    how = steam_switch.switch_and_open(steam_id, t, skip_picker=skip)
                    return {"ok": True, "switched": how == "switched", "picker": how == "picker"}
                os.startfile(t)
            else:  # "exe", or "cmd": a launcher's own command line
                exe = launch["type"] == "exe"
                cwd = launch.get("cwd") or (os.path.dirname(t) if exe else None)
                try:
                    subprocess.Popen([t] if exe else t, cwd=cwd)
                except OSError as e:
                    if e.winerror != 740:  # ERROR_ELEVATION_REQUIRED: only the Windows shell can ask for that
                        raise
                    path, args = (t, "") if exe else launchers._split_command(t)
                    os.startfile(path or t, "open", args, cwd or os.path.dirname(path or t))
        except ValueError as e:
            return {"error": str(e)}
        except OSError as e:
            if launch["type"] == "uri" and str(launch["target"]).startswith("origin2:"):  # EA lists your games without its app too
                return {"error": "The EA app isn't on this PC. Install it from ea.com/ea-app first."}
            return {"error": f"Windows couldn't start it ({e.strerror or e})."}
        return {"ok": True}

    def play(self, game_id, steam_id=None, target=None):
        result = self._run(game_id, steam_id, target)
        game = self._game(game_id)
        exe = None
        if game_id.startswith("manual:") and target:
            game = {"id": game_id, "launcher": "manual", "installDir": os.path.dirname(target), "launch": target, "installed": True}
            exe = target
        if result.get("ok") and game and game.get("installed"):
            self._tracker.started(game, exe=exe)  # counts play time where no launcher does
            # "Playing" until it closes; the page needs to know when the game can't be watched
            result["watching"] = self._running.started(game_id, game.get("installDir"), exe)
        return result

    def get_running(self):
        """The games Junction started that are starting or running now."""
        return self._running.view()

    def focus_game(self, game_id):
        """Bring a running game's window to the front."""
        return {"ok": True} if self._running.focus(str(game_id)) else {"error": "Junction couldn't switch to the game. Use Alt+Tab to get to it."}

    def stop_game(self, game_id):
        """Close a running game (asked first in the page)."""
        how = self._running.stop(str(game_id))
        return {"ok": True, "how": how} if how else {"error": "The game isn't running anymore."}

    def install(self, game_id, steam_id=None, target=None):
        return self._run(game_id, steam_id, target)

    def update_game(self, game_id, steam_id=None):
        """Show a game's waiting update in its launcher, on the Steam account that owns it (another account's Steam
        doesn't update it)."""
        game = self._game(str(game_id or ""))
        if not game or not game.get("installed"):
            return {"error": "Junction can't find this game anymore. Press Rescan at the top right."}
        uri = launchers.update_uri(game)
        if not uri:
            name = launchers.LAUNCHERS.get(game.get("launcher"), "its launcher")
            return {"error": f"Junction can't update this game. Start it, or update it in {name}."}
        try:
            if steam_id and uri.startswith("steam://"):
                skip = config.load_settings().get("skipSteamPicker", False)
                how = steam_switch.switch_and_open(steam_id, uri, skip_picker=skip)
                return {"ok": True, "switched": how == "switched", "picker": how == "picker"}
            os.startfile(uri)
        except ValueError as e:
            return {"error": str(e)}
        except OSError as e:
            return {"error": f"Windows couldn't open {launchers.LAUNCHERS.get(game.get('launcher'), 'the launcher')} ({e.strerror or e})."}
        return {"ok": True}

    def uninstall(self, game_id):
        """Hand the uninstall to the game's own launcher (or uninstaller). Junction never deletes game files itself;
        the install watcher notices when the game is gone."""
        game = self._game(str(game_id or ""))
        if not game or not game.get("installed"):
            return {"error": "Junction can't find this game anymore. Press Rescan at the top right."}
        how = launchers.uninstall_for(game)
        if not how:
            name = launchers.LAUNCHERS.get(game.get("launcher"), "its launcher")
            return {"error": f"Junction can't uninstall this game. Uninstall it in {name} instead."}
        try:
            if how["type"] == "uri":
                os.startfile(how["target"])
            else:
                exe, args = (how["target"], "") if how["type"] == "exe" else launchers._split_command(how["target"])
                if not exe:
                    return {"error": "Windows' uninstall entry for this game looks broken. Uninstall it in Windows Settings instead."}
                # Through the Windows shell, so an uninstaller that needs administrator rights can ask for them.
                os.startfile(exe, "open", args, os.path.dirname(exe) if os.path.isabs(exe) else None)
        except OSError as e:
            return {"error": f"Windows couldn't start the uninstall ({e.strerror or e})."}
        logging.getLogger("junction").info("Uninstall handed to %s for %s", how.get("where") or game.get("launcher"), game_id)
        return {"ok": True, "how": how["how"], "where": how.get("where")}

    def set_earlier_playtime(self, game_id, hours):
        """Hours played before Junction counted this game, typed in by the person (0 removes them)."""
        game_id = str(game_id or "")
        g = self._game(game_id)
        if not (g or game_id.startswith("manual:")):
            return {"error": "Junction can't find this game anymore."}
        try:
            hours = float(str(hours).replace(",", ".") or 0)
        except ValueError:
            return {"error": "Type the hours as a number, like 86 or 12.5."}
        if not 0 <= hours <= 100000:
            return {"error": "Type a number of hours between 0 and 100,000."}
        try:
            playtime.set_earlier(game_id, hours * 60, (g or {}).get("alias") or ())
        except OSError:
            return {"error": "Junction couldn't save that. Try again."}
        self._push("library")
        return {"ok": True}

    def pick_program(self):
        """Windows' own file picker, for the program of a game added by hand: {"path", "name"}, or None when
        cancelled. Picking it doesn't allow it to start: Windows still asks the first time (see _program_allowed)."""
        try:
            got = self._window.create_file_dialog(webview.FileDialog.OPEN, file_types=("Programs (*.exe)",))
        except Exception:  # noqa: BLE001 - the window is closing
            traceback.print_exc()
            return None
        path = os.path.normpath(got[0]) if got else None
        if not path or not path.lower().endswith(".exe") or not os.path.isfile(path):
            return None
        try:
            name = _program_name(path)
        except (OSError, ValueError):
            name = os.path.splitext(os.path.basename(path))[0]
        return {"path": path, "name": name}

    def open_folder(self, game_id, target=None):
        g = self._game(game_id)
        folder = (g or {}).get("installDir")
        if not folder and target:
            # A game added by hand: only the folder of a program the person said yes to (see _program_allowed).
            if not self._program_known(target):
                return {"error": "Start the game once first, so Junction knows its program."}
            folder = os.path.dirname(target)
        if not folder or not os.path.isdir(folder):
            return {"error": "That folder doesn't exist anymore."}
        try:
            os.startfile(folder)
        except OSError as e:
            return {"error": f"Windows couldn't open the folder ({e.strerror or e})."}
        return {"ok": True}

    def get_downloads(self):
        out = []
        for read in (launchers.steam_downloads, self._epic_updates, self._xbox_downloads):
            try:
                out += read()
            except Exception:  # noqa: BLE001 - one launcher's odd file doesn't hide the other's
                pass
        return out

    def _xbox_downloads(self):
        def installed(identity):
            g = self._game(f"xbox:{identity}")
            return bool(g and g.get("installed"))
        return xbox_progress.downloads(self._xbox_name, installed)

    def _xbox_name(self, package, store):
        """An Xbox download's game name: from the library when it's installed (an update), else from the Microsoft
        Store's catalog (looked up once, in the background, and remembered)."""
        g = self._game(f"xbox:{package.split('_', 1)[0]}")
        if g:
            return g["name"]
        if not store:
            return None
        if self._xbox_names is None:
            self._xbox_names = config.read_cache("xbox_names.json", {}) or {}
        if store in self._xbox_names:
            return self._xbox_names[store]
        if store not in self._xbox_asking:
            self._xbox_asking.add(store)
            threading.Thread(target=self._look_up_xbox_name, args=(store,), daemon=True).start()
        return "Xbox game"

    def _look_up_xbox_name(self, store):
        try:
            data = art.get_json("https://displaycatalog.mp.microsoft.com/v7.0/products?" + urllib.parse.urlencode(
                {"bigIds": store, "market": "US", "languages": "en-US"}))
            name = data["Products"][0]["LocalizedProperties"][0]["ProductTitle"]
        except (*config.NET_ERRORS, KeyError, IndexError, TypeError):
            self._xbox_asking.discard(store)  # ask again at a later look
            return
        if isinstance(name, str) and name.strip():
            # A new dict rather than a change to the one being saved: two lookups can finish at the same time.
            names = self._xbox_names = {**self._xbox_names, store: name.strip()}
            try:
                config.write_cache("xbox_names.json", names)
            except OSError:
                pass

    # ---------- game page details ----------

    def get_achievements(self, appid=None):
        """Without an id: the empty shell the page starts from. With a Steam app id, or a GOG, Epic, EA or Ubisoft
        game's own id ("gog:<product id>", "epic:<app name>", "ea:<id>", "ubisoft:<product id>"): its achievements, None
        when it has none, or {"noAnswer": True}."""
        if appid is None:
            return {"icon": 48, "cols": 40, "games": {}, "perGame": True}
        appid = str(appid)
        hit = self._ach.get(appid)
        if hit and time.time() - hit[0] < ACH_TTL:
            return hit[1]
        try:
            if appid.startswith("gog:"):
                data = library.gog_achievements_for(appid[4:])
            elif appid.startswith(("epic:", "ea:", "ubisoft:")):
                g = next((g for g in (self._lib or {}).get("games", []) if g["id"] == appid), None)
                if not g:
                    data = None
                elif g["launcher"] == "epic":
                    ns = library.epic_namespace(g)
                    data = epic_account.achievement_list(ns) if ns else None
                elif g["launcher"] == "ubisoft":
                    data = ubisoft_account.achievement_list(appid.split(":", 1)[1], g["name"])
                else:  # EA knows its games by name here, as for play time
                    data = ea_account.achievement_list(art.title_key(g["name"]))
            else:
                owners = sorted({s for g in (self._lib or {}).get("games", []) if str(g.get("steamAppId")) == appid
                                 for s in g.get("owners") or []})
                data = library.achievements_for(appid, owners)
        except config.NET_ERRORS as e:  # no answer: ask again next time instead of keeping "none"
            log.warning("Achievements of %s: %s: %s", appid, type(e).__name__, e)
            return {"noAnswer": True}
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return {"noAnswer": True}
        self._ach[appid] = (time.time(), data)
        return data

    # ---------- your year in games (Stats) ----------

    def play_stats(self):
        """For Stats: minutes per day since January last year (recap.recent), and per month this year and last
        (recap.hours), so Stats can go back month by month. The months ask Steam Replay, so they're kept for an hour."""
        try:
            games = (self._view() or {}).get("games") or []
            year = time.localtime().tm_year
            kept = self._year_hours
            if not kept or kept[0] != year or time.time() - kept[1] > 3600:
                with ThreadPoolExecutor(2) as pool:
                    got = dict(zip((year, year - 1), pool.map(lambda y: recap.hours(games, y), (year, year - 1))))
                years = {str(y): {"year": y, "byMonth": h["byMonth"], "steam": h["steam"], "streak": h.get("streak"),
                                  "replay": h.get("replay")} for y, h in got.items()}
                apps = {y: h["replayApps"] for y, h in got.items() if h.get("replayApps")}
                kept = self._year_hours = (year, time.time(), years, apps, {y: h.get("replayAt") for y, h in got.items()})
            days = (datetime.date.today() - datetime.date(year - 1, 1, 1)).days + 1
            return dict(recap.recent(games, days=days, replay_months=kept[3], replay_at=kept[4]), year=kept[2][str(year)], years=kept[2])
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return None

    def year_review(self, year=None):
        """What the year recap shows: achievements unlocked this year (by month and game, the rarest, games at 100%) and
        the hours played (recap.hours)."""
        try:
            year = int(year or time.localtime().tm_year)
            games = (self._view() or {}).get("games") or []
            with ThreadPoolExecutor(2) as pool:  # the hours (Steam Replay) while the achievements are read
                hours = pool.submit(recap.hours, games, year)
                out = recap.review(games, self.get_achievements, year)
            try:
                out["hours"] = hours.result()
            except Exception:  # noqa: BLE001 - the recap goes on without hours
                traceback.print_exc()
            return out
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return None

    def save_picture(self, rect, name):
        """Save part of the window (the recap's card; rect in screen pixels of the page) as a picture in
        Pictures\\Junction, and show it in Explorer."""
        try:
            hwnd = int(str(self._window.native.Handle.ToInt64()))
            safe = "".join(c for c in str(name) if c.isalnum() or c in " -_").strip() or "Junction"
            path = os.path.join(_pictures_folder(), "Junction", f"{safe}.png")
            recap.capture(hwnd, *(int(round(float(rect[k]))) for k in ("x", "y", "w", "h")), path)
            subprocess.Popen(["explorer", "/select,", path])
            return {"ok": True, "path": path}
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            return {"error": f"Junction couldn't save the picture ({getattr(e, 'strerror', None) or type(e).__name__})."}

    def get_media(self, appid):
        """A Steam game's screenshots and clip: {} when it has none, None when Steam didn't answer."""
        try:
            return library.media_for(appid) or {}
        except Exception:  # noqa: BLE001
            return None

    # ---------- store ----------

    def _build_store(self):
        with self._scan_lock:  # a scan already under way is waited for, not done twice
            if self._raw is None:
                self._scan()
        data = live_store.build(self._raw, (self._lib or {}).get("steamAccounts") or [], progress=self._progress,
                                library=(self._lib or {}).get("games"), before=self._store or config.read_cache("store.json"))
        if data and data.get("country") != config.country():
            return None  # started before the country changed: the prices for the new one are on their way
        if data:
            config.write_cache("store.json", data)
            self._store = data
            self._friends_in_store()
        return data

    def _store_appids(self):
        """The Steam ids of the Store's games, also before the page has asked for the Store."""
        store = self._store or config.read_cache("store.json") or {}
        return [sg["steamAppId"] for sg in (store.get("games") or {}).values() if sg.get("steamAppId")]

    def _friends_in_store(self):
        """The Store has new games: see which friends own those too."""
        with self._swap:
            lib = self._lib
            if not lib or not lib.get("friends"):
                return
            owners = library.friend_owners(lib["friends"], library.game_appids(lib) | set(self._store_appids()))
            if not owners or owners == lib.get("friendOwners"):
                return  # nothing known about friends' games yet this time: keep what there was
            self._lib = dict(lib, friendOwners=owners)
            current = self._lib
        config.write_cache("library.json", current)
        self._push("library")

    def _refresh_store(self):
        try:
            if self._build_store():
                self._push("store")
        except Exception:  # noqa: BLE001
            traceback.print_exc()
        finally:
            self._store_refreshing = False

    def get_store(self):
        with self._store_lock:
            if self._store is None:
                self._store = config.read_cache("store.json")
            store = self._store  # (a change of country empties it, also while this waits for its turn)
            if store is not None and store.get("country", "NL") != config.country():
                store = self._store = None  # fetched for another country: those prices are in the wrong currency
            if store is None:
                return self._build_store()
            age = config.cache_age("store.json")
            if age is not None and age > live_store.stale() and not self._store_refreshing:
                self._store_refreshing = True
                threading.Thread(target=self._refresh_store, daemon=True).start()
            return store

    def _keep_prices_fresh(self):
        """Junction left in the tray still checks prices now and then, so it can tell about wishlist deals."""
        while not self._quitting:
            time.sleep(STORE_CHECK)
            try:
                with self._store_lock:
                    age = config.cache_age("store.json")
                    if age is None or age <= live_store.stale() or self._store_refreshing:
                        continue
                    self._store_refreshing = True
                self._refresh_store()
            except Exception:  # noqa: BLE001
                traceback.print_exc()

    def deal_alert(self, title, text):
        """The page found wishlist games that got cheaper: a Windows notice that opens the Wishlist."""
        if not self._tray or not config.load_settings().get("dealAlerts", True):
            return {"ok": False}
        self._tray.tip(str(title), str(text), on_click=lambda: self._js("window.junctionGoto && junctionGoto('wishlist')"))
        return {"ok": True}

    def get_price_history(self, itad_id):
        """A year of best prices for one Store game, for its page. None when it can't be fetched."""
        itad_id = str(itad_id)
        try:
            line = live_store.history(itad_id)
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return None
        # Kept with the prices, so the page has it again if it reloads them.
        game = ((self._store or {}).get("games") or {}).get(itad_id)
        deals = (game or {}).get("deals") or []
        if line and deals and line[-1][1] != deals[0]["price"]:
            line = line + [[line[-1][0], deals[0]["price"]]]  # today's real best price
        if game is not None and line is not None:
            game["history"] = line
        return line

    def search_prices(self, query):
        """Games by this name from every store, also ones outside the Store's list. None when it didn't work."""
        try:
            return live_store.search(query)
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return None

    def get_dlc(self, appid):
        """A Steam game's DLC with prices at every store, for its pages. None when it didn't work."""
        try:
            return live_store.dlc_for(appid)
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return None

    def get_prices(self, ids):
        """Today's prices for Store games outside the Store's list (a wishlist game that left it)."""
        try:
            return live_store.prices_for(ids or [])
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return None

    def set_country(self, code):
        """Where the Store's prices are for (the setup, and Preferences > Prices). Saying it also when it stays the
        same marks it as chosen. The page fetches the Store again when the country changed."""
        code = str(code or "").upper()
        if not re.fullmatch("[A-Z]{2}", code):
            return {"error": "Pick a country from the list."}
        with config.settings_lock:
            s = config.load_settings()
            before = config.country(s)
            s["country"] = code
            try:
                config.save_settings(s)
            except OSError as e:
                return {"error": f"Junction couldn't save that ({e.strerror or e}). Try again."}
        if code != before:
            self._store = None  # not under its lock: a Store being built holds that for a minute, and the setup waits
            self._start(False)  # the sales on DLC, in that country's prices
        return {"ok": True, "changed": code != before}

    # ---------- what the page saves for the person (favourites, collections, covers...) ----------

    def get_saved(self):
        """{"prefs": {...} | None, "covers": {...} | None}; a file that couldn't be read just now is left out, so the
        page keeps its own copy and doesn't save "nothing" over it."""
        out = {}
        for name in config.PAGE_FILES:
            data = config.read_page_file(name)
            if not isinstance(data, config.Unread):
                out[name] = data
        return out

    def save_saved(self, name, data):
        if name not in config.PAGE_FILES or not isinstance(data, dict):
            return {"error": "Junction can't save that."}
        try:
            config.write_page_file(name, data)
        except (OSError, ValueError) as e:
            logging.getLogger("junction").warning("Couldn't save %s: %s", name, e)
            return {"error": "Junction couldn't save that just now."}
        return {"ok": True}

    def get_notes(self):
        """Your notes per game ({copy id: {text, at}}), the ones the overlay shows; None when they can't be read."""
        data = config.read_page_file("notes")
        return None if isinstance(data, config.Unread) else data or {}

    def save_note(self, game_ids, text):
        """`game_ids`: the game's copies on every launcher, so the overlay has the note whichever one you start."""
        return overlay.save_note(game_ids, text)

    def get_drives(self):
        """The drives your installed games are on: {"C": {"name", "total", "free"}}, sizes in bytes."""
        out = {}
        for g in (self._lib or {}).get("games") or []:
            letter = (g.get("installDir") or "")[:2].upper() if g.get("installed") else ""
            if not re.fullmatch("[A-Z]:", letter) or letter[0] in out:
                continue
            try:
                use = shutil.disk_usage(letter + "\\")
            except OSError:  # a drive that isn't connected now
                continue
            name = ctypes.create_unicode_buffer(261)
            ctypes.windll.kernel32.GetVolumeInformationW(letter + "\\", name, len(name), None, None, None, None, 0)
            out[letter[0]] = {"name": name.value, "total": use.total, "free": use.free}
        return out

    # ---------- a backup of all that (see backup.py) ----------

    def _ask_file(self, kind, **k):
        """Windows' own file window; the path, or None when cancelled."""
        try:
            got = self._window.create_file_dialog(kind, file_types=("Junction backup (*.zip)",), **k)
        except Exception:  # noqa: BLE001 - the window is closing
            traceback.print_exc()
            return None
        got = got[0] if isinstance(got, (tuple, list)) and got else got
        return os.path.normpath(got) if got else None

    def backup_save(self):
        """Ask where, and save a backup there: {"ok", "name", "folder"}, {"error"}, or None when cancelled."""
        path = self._ask_file(webview.FileDialog.SAVE, directory=_documents_folder(),
                              save_filename=f"Junction backup {datetime.date.today().isoformat()}.zip")
        if not path:
            return None
        path = path if path.lower().endswith(".zip") else path + ".zip"
        try:
            backup.save(path)
        except (OSError, ValueError) as e:
            log.warning("Couldn't save a backup: %s: %s", type(e).__name__, e)
            return {"error": "Junction couldn't save the backup there. Try again, or pick another folder."}
        log.info("Saved a backup")
        try:
            with config.settings_lock:
                s = config.load_settings()
                s["lastBackup"] = int(time.time())
                config.save_settings(s)
        except OSError:  # only the "last backup" line
            pass
        return {"ok": True, "name": os.path.basename(path), "folder": os.path.basename(os.path.dirname(path)) or os.path.dirname(path)}

    def backup_pick(self):
        """Ask for a backup and look inside: what's in it (see backup.about), {"error"}, or None when cancelled.
        Nothing changes until backup_restore."""
        self._backup = None
        path = self._ask_file(webview.FileDialog.OPEN, directory=_documents_folder())
        if not path:
            return None
        try:
            self._backup = backup.read(path)
        except backup.NotABackup as e:
            return {"error": str(e)}
        return {"ok": True, **backup.about(self._backup)}

    def backup_restore(self):
        """Put the backup that was picked back. The page loads itself again after this."""
        b, self._backup = self._backup, None
        if not b:
            return {"error": "Pick a backup first."}
        try:
            backup.restore(b)
        except (OSError, ValueError) as e:
            log.warning("Couldn't restore a backup: %s: %s", type(e).__name__, e)
            self._backup = b
            return {"error": "Junction couldn't restore everything just now. Try again in a moment."}
        log.info("Restored a backup from %s", time.strftime("%Y-%m-%d", time.localtime(b["made"])))
        if self._overlay:
            self._overlay._set_enabled(config.load_settings().get("overlay", True))
        self._store = None  # it may be for another country now
        threading.Thread(target=self._rescan_all, daemon=True).start()
        return {"ok": True}

    # ---------- settings: the API keys, entered in the app ----------

    def get_settings(self):
        s = config.load_settings()
        return {**keys.overview(), "version": config.VERSION, "setupDone": bool(s.get("setupDone")),
                "country": config.country(s), "countryChosen": bool(s.get("country")),
                "windowsRegion": config.windows_region(), "money": config.windows_money_style(),
                "closeToTray": s.get("closeToTray", True), "trayNotice": s.get("trayNotice", True),
                "dealAlerts": s.get("dealAlerts", True), "skipSteamPicker": s.get("skipSteamPicker", False),
                "steamAsksWho": steam_switch.picker_always_shown(),  # Steam shows "Who's playing?" every time it starts
                "startWithWindows": startup.enabled(), "startInTray": s.get("startInTray", False),
                "guideButton": s.get("guideButton", True), "overlay": s.get("overlay", True),
                "overlayKey": overlay.HOTKEY_NAME, "overlayKeyTaken": bool(self._overlay and self._overlay._key_taken),
                "lastBackup": s.get("lastBackup"),
                "tray": self._tray is not None, "signins": signins.overview()}

    def set_option(self, name, value):
        """The on/off settings: setupDone, closeToTray, trayNotice, dealAlerts, skipSteamPicker, startWithWindows,
        startInTray, guideButton, overlay."""
        value = bool(value)
        try:
            if name == "startWithWindows":
                startup.set_enabled(value)
            elif name in ("setupDone", "closeToTray", "trayNotice", "dealAlerts", "skipSteamPicker", "startInTray", "guideButton",
                          "overlay"):
                with config.settings_lock:
                    s = config.load_settings()
                    s[name] = value
                    config.save_settings(s)
                if name == "overlay" and self._overlay:
                    self._overlay._set_enabled(value)
            else:
                return {"error": "Unknown setting."}
        except OSError as e:
            return {"error": f"Windows didn't allow that ({e.strerror or e})."}
        return {"ok": True}

    # ---------- when something goes wrong ----------

    def _report(self):
        return logs.report(self._lib, {"Tray": "on" if self._tray else "off"})

    def problem_report(self):
        return self._report()

    def copy_report(self):
        return {"ok": logs.copy_to_clipboard(self._report())}

    def show_report(self):
        """Save the report as a file and show it in Explorer, to attach to a message."""
        try:
            os.makedirs(logs.LOG_DIR, exist_ok=True)
            with open(logs.REPORT_FILE, "w", encoding="utf-8") as f:
                f.write(self._report())
            subprocess.Popen(["explorer", "/select,", logs.REPORT_FILE])
        except OSError as e:
            return {"error": f"Junction couldn't save the report ({e.strerror or e}). Use Copy instead."}
        return {"ok": True}

    def log_error(self, message):
        logs.log.error("Page: %s", str(message)[:2000])

    # ---------- the window and the tray ----------

    def _update_tray(self):
        if not self._lib:
            return
        seen, recent, games = set(), [], []
        for g in sorted(self._view()["games"], key=lambda g: g.get("lastPlayed") or 0, reverse=True):
            name = g["name"].strip()
            if not g.get("installed") or not g.get("lastPlayed") or g.get("hiddenByDefault") or name.lower() in seen:
                continue
            seen.add(name.lower())
            recent.append((g["id"], name))
            games.append((g["id"], name, g))
            if len(recent) == 6:
                break
        if self._tray:
            self._tray.recent = recent
        shortcuts.jump_list(games)  # the same games on Junction's taskbar button

    def show_window(self):
        """Bring the window to the front. Returns False when there's none to show (Junction is quitting)."""
        w = self._window
        if not w or self._quitting:
            return False
        self._window_asked.set()
        try:
            form = w.native
            if form is None or form.IsDisposed:
                return False
            w.show()
            hwnd = int(str(w.native.Handle.ToInt64()))
            if ctypes.windll.user32.IsIconic(hwnd):
                ctypes.windll.user32.ShowWindow(hwnd, 9)  # SW_RESTORE: maximized again if it was (pywebview's restore isn't)
            _to_front(hwnd)
            if self._full_later is not None:
                self.big_screen(self._big, self._full_later)
            return True
        except Exception:  # noqa: BLE001
            if not self._quitting:
                traceback.print_exc()
            return False

    def window_info(self):
        return {"custom": self._own_frame, "maximized": bool(self._window) and titlebar.is_maximized(self._window),
                "fullScreen": self._full_screen()}

    def window_action(self, what):
        """The page's own minimize, maximize/restore and close buttons."""
        w = self._window
        if what == "minimize":
            w.minimize()
        elif what == "maximize" and self._full_screen():  # in full screen, this button leaves it
            self.big_screen(self._big, False)
        elif what == "maximize":
            w.restore() if titlebar.is_maximized(w) else w.maximize()
        elif what == "close" and self._closing():  # same as Windows' close button: to the tray, if that's on
            self._quit()

    # ---------- Big screen ----------

    def _full_screen(self):
        form = self._window and self._window.native
        return bool(form is not None and getattr(form, "is_fullscreen", False))

    def big_screen(self, on, full=None):
        """The Big screen layout, for a TV: Junction fills the screen and the page is drawn larger, like zooming in,
        so it reads from the sofa. Off: a normal window at the normal size again. `full` only switches full screen
        (F11 and the window button), staying in Big screen. Returns {"fullScreen"}."""
        w = self._window
        if not w or self._quitting:
            return {"fullScreen": False}
        self._big = bool(on)
        want = self._big if full is None else bool(full)
        form = w.native
        if form is None or not form.Visible:
            self._full_later = want  # it's in the tray: once it shows
        else:
            self._full_later = None
            if want != self._full_screen():
                w.toggle_fullscreen()
        self.fit_big_screen()
        threading.Timer(0.6, self.fit_big_screen).start()  # once Windows has finished resizing it
        return {"fullScreen": want if self._full_later is not None else self._full_screen()}

    def fit_big_screen(self):
        """Zoom the page to the window: Big screen is drawn for BIG_WIDTH pixels across, then made as large as fits."""
        form = self._window and self._window.native
        if form is None or self._quitting:
            return
        big = self._big

        def on_ui_thread():
            zoom = 1.0
            if big:
                dpi = ctypes.windll.user32.GetDpiForWindow(int(str(form.Handle.ToInt64()))) or 96
                across, down = form.ClientSize.Width / (dpi / 96), form.ClientSize.Height / (dpi / 96)
                zoom = max(1.0, min(2.5, round(min(across / BIG_WIDTH, down / BIG_HEIGHT) * 20) / 20))
            if abs(form.webview.ZoomFactor - zoom) > 0.01:
                form.webview.ZoomFactor = zoom

        try:
            from System import Action
            form.Invoke(Action(on_ui_thread))
        except Exception:  # noqa: BLE001 - the window is closing, or an old WebView2: the page stays its own size
            if not self._quitting:
                traceback.print_exc()

    def _window_state(self):
        self._js(f"window.junctionWindowState && junctionWindowState({json.dumps(titlebar.is_maximized(self._window))})")

    def _guide(self):
        """The controller's Xbox button (unless turned off): the overlay over a game you're playing, or closing it;
        anywhere else, Junction to the front, from another program or the tray."""
        if not config.load_settings().get("guideButton", True):
            return
        if self._overlay and self._overlay._toggle_from_pad():
            return
        if not pad._in_front():
            self.show_window()

    def _tray_play(self, game_id):
        if not self._page_up:  # Junction is still starting: the page asks for it once it's ready (take_play)
            self._pending_play = game_id
            return
        self._js(f"window.junctionTrayPlay && junctionTrayPlay({json.dumps(game_id)})")

    def take_play(self):
        """The page is ready: the game a shortcut asked for while Junction started, if any (once)."""
        self._page_up = True
        game_id, self._pending_play = self._pending_play, None
        return game_id

    def make_shortcut(self, game_id):
        """A desktop shortcut that starts this game through Junction."""
        g = self._game(game_id)
        if not g:
            return {"error": "Junction doesn't know that game."}
        try:
            path = shortcuts.desktop_shortcut(g)
        except (OSError, subprocess.SubprocessError) as e:
            logging.getLogger("junction").warning("Desktop shortcut for %s: %s", game_id, e)
            return {"error": "Windows didn't let Junction make the shortcut."}
        return {"ok": True, "path": path}

    def _quit(self):
        if self._quitting:
            return
        self._quitting = True
        self._running.flush()
        self._tracker.flush()
        xbox_progress.stop()
        if self._tray:
            try:
                self._tray.stop()
            except Exception:  # noqa: BLE001
                traceback.print_exc()
        # Every window, not just the main one: pywebview only stops once all are closed, and a sign-in window left
        # open would keep Junction running without a window to bring back.
        for w in [w for w in webview.windows if w is not self._window] + ([self._window] if self._window else []):
            try:
                w.destroy()
            except Exception:  # noqa: BLE001
                pass

    def _hook_closing(self):
        """Know when it's Windows that closes the window: at a shutdown it closes instead of going to the tray, which
        held the shutdown up. The play time so far is saved then; Junction quits once Windows goes ahead."""
        try:
            self._ending.attach(self._window.native)
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    def _tidy(self):
        """pywebview keeps an entry for every evaluate_js call and every call from the page, and only removes the
        ones with a callback. Junction calls it often (controller presses, refreshes), so clear the empty ones now
        and then, or a Junction left in the tray for weeks keeps growing."""
        while not self._quitting:
            time.sleep(600)
            try:
                cb = getattr(self._window, "_callbacks", None)
                if isinstance(cb, dict):
                    for k in [k for k, v in list(cb.items()) if v is None]:
                        cb.pop(k, None)
            except Exception:  # noqa: BLE001
                pass

    def _closing(self):
        """Closing the window: hide it in the tray instead, unless that's switched off."""
        settings = config.load_settings()
        if self._ending.now or self._quitting or not self._tray or not settings.get("closeToTray", True):
            return True
        if ending.shutting_down():
            return True
        threading.Thread(target=self._window.hide, daemon=True).start()
        if settings.get("trayNotice", True):  # every time: it's easy to forget it's still there
            self._tray.tip("Junction is still running", "It's in the tray, by the clock. Right-click it to quit. "
                           "You can turn this notice off in Preferences.")
        return False

    def _after_key(self, result, then):
        if result.get("ok"):
            threading.Thread(target=then, daemon=True).start()
        return result

    def _rescan_all(self):
        """An account or key changed: every launcher read again (games, play time, achievements)."""
        self._ach.clear()
        self._year_hours = None
        self._background(rescan=True)

    def set_steam_key(self, steam_id, key):
        return self._after_key(keys.set_steam_key(steam_id, key), self._rescan_all)

    def remove_steam_account(self, steam_id):
        return self._after_key(keys.remove_account(steam_id), self._rescan_all)

    def restore_steam_account(self, steam_id):
        return self._after_key(keys.restore_account(steam_id), self._rescan_all)

    def forget_steam_account(self, steam_id):
        return keys.forget_account(steam_id)  # it was out of the library already: nothing to read again

    def set_prices_key(self, key):
        def refresh():
            if self._store_refreshing:
                return
            self._store_refreshing = True
            self._refresh_store()
        return self._after_key(keys.set_prices_key(key), refresh)

    def set_art_key(self, key):
        return self._after_key(keys.set_art_key(key), self._rescan_all)

    # ---------- updates ----------

    def update_info(self):
        return self._updates.info

    def check_updates(self):
        return self._updates.check()

    def install_update(self):
        return self._updates.install(
            progress=lambda p: self._js(f"window.junctionUpdateProgress && junctionUpdateProgress({json.dumps(p)})"),
            quit_app=self._quit)

    def whats_new(self):
        """Once, on the first start after an update: the notes of every version since the one that ran before.
        None otherwise (also on a brand-new install, which gets the welcome instead)."""
        with config.settings_lock:
            s = config.load_settings()
            last = s.get("lastVersion")
            if last == config.VERSION:
                return None
            s["lastVersion"] = config.VERSION
            try:
                config.save_settings(s)
            except OSError:
                return None
        # Versions before 0.9.9 didn't remember theirs; someone already set up has updated from one of them.
        if not last:
            if not s.get("setupDone"):
                return None
            last = "0.9.8"
        old, new = updates.parse_version(last), updates.parse_version(config.VERSION)
        if not old or not new or old >= new:
            return None
        try:
            releases = updates.notes_since(last)
        except Exception as e:  # noqa: BLE001 - offline: still say it updated, the notes are on GitHub
            logging.getLogger("junction").warning("Couldn't load what's new: %s", e)
            releases = []
        return {"version": config.VERSION, "from": last, "releases": releases,
                "page": f"https://github.com/{updates.RELEASES}/releases"}

    # ---------- launcher sign-ins (for their play time) ----------

    def sign_in(self, store):
        """Open the store's own sign-in page in a Junction window; returns {ok, name} once signed in, or {error}."""
        module, label = SIGN_INS.get(store, (None, None))
        if not module:
            return {"error": "Junction can't sign in there yet."}
        if not self._sign_in_lock.acquire(blocking=False):
            return {"error": "A sign-in window is already open."}
        self._forget_web_sign_ins()  # so the store asks who you are, instead of reusing the last account
        try:
            name = module.sign_in(lambda title, url: webview.create_window(
                title, url, width=520, height=780, background_color="#12161d"))
        except module.SignInError as e:
            return {"error": str(e)}
        except config.NET_ERRORS:
            return {"error": f"Junction couldn't reach {label}. Check your internet connection and try again."}
        finally:
            self._sign_in_lock.release()
        self._ach.clear()
        self._year_hours = None
        # Fetch the play time now; EA also tells which games you own.
        threading.Thread(target=self._background, args=(store == "ea",), daemon=True).start()
        return {"ok": True, "name": name}

    def sign_out(self, store):
        module, _ = SIGN_INS.get(store, (None, None))
        if module:
            module.sign_out()
            self._ach.clear()
            self._year_hours = None
            if store == "epic":
                self._epic_latest = {}  # its updates can't be known any more
            self._forget_web_sign_ins()
            threading.Thread(target=self._background, args=(True,), daemon=True).start()
        return {"ok": True, "signins": signins.overview()}

    def _forget_web_sign_ins(self):
        """Clear the cookies in Junction's browser storage, which the sign-in windows share: the stores' own "keep me
        signed in" lives there. Junction's pages use none, and Junction's saved sign-ins aren't cookies."""
        try:
            if self._window:
                self._window.clear_cookies()
        except Exception:  # noqa: BLE001 - at worst the store remembers the last account
            traceback.print_exc()

    def open_url(self, url):
        """Open one of the key sites, or Junction's release page, in the person's browser."""
        u = urllib.parse.urlparse(str(url))
        releases = u.hostname == "github.com" and u.path.lower().startswith(f"/{updates.RELEASES}/")
        if u.scheme != "https" or not (u.hostname in KEY_SITES or releases):
            return {"error": "Junction only opens the sites where you make your keys."}
        webbrowser.open(url)
        return {"ok": True}


# Only one Junction at a time: starting it again brings the open one to the front.
_kernel = ctypes.WinDLL("kernel32", use_last_error=True)
_kernel.CreateMutexW.restype = _kernel.CreateEventW.restype = _kernel.OpenEventW.restype = ctypes.c_void_p
_kernel.OpenMutexW.restype = ctypes.c_void_p
_kernel.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
_kernel.SetEvent.argtypes = _kernel.CloseHandle.argtypes = [ctypes.c_void_p]
_instance = None


_browser_open = webbrowser.open


def _open_web_link(url, *args, **kwargs):
    """Every link that leaves Junction ends here: its own (open_url) and the page's, which pywebview hands to
    webbrowser.open. Windows opens any address it's given, a file or another program's link too, and news and deal
    links come from other sites: so only web pages on the internet get through."""
    u = urllib.parse.urlparse(str(url))
    host = (u.hostname or "").lower()
    if u.scheme not in ("http", "https") or not host or host == "localhost" or host.startswith("127.") or host == "::1":
        logging.getLogger("junction").warning("Didn't open a link that isn't a web page (%s:)", u.scheme or "no scheme")
        return False
    return _browser_open(url, *args, **kwargs)


webbrowser.open = _open_web_link


def _keep_on_page(window):
    """pywebview gives Junction's API to any page its window shows, so the window never leaves Junction's own page:
    a link or file dragged onto it, or anything else that would send it elsewhere, is stopped (a web page opens in
    the browser instead). Hooked once the page has loaded, on the window's own thread (see ea_account.sign_in)."""
    origin = []

    def going(_sender, args):
        uri = str(args.Uri)
        if not uri.startswith(origin[0]):
            args.Cancel = True
            threading.Thread(target=_open_web_link, args=(uri,), daemon=True).start()

    def loaded():
        if origin:
            return
        u = urllib.parse.urlparse(window.get_current_url() or "")
        if u.scheme != "http" or u.hostname != "127.0.0.1":
            return
        origin.append(f"http://{u.netloc}/")

        def attach():
            control = window.native.browser.webview
            control.NavigationStarting += going
            logging.getLogger("junction").info("The window stays on %s", origin[0])
        try:
            from System import Action
            window.native.Invoke(Action(attach))
        except Exception:  # noqa: BLE001
            logging.getLogger("junction").exception("Couldn't keep the window on Junction's page")

    window.events.loaded += loaded


def _recover_page(window, api):
    """WebView2 says when the page's process crashes or stops responding. Junction's window buttons are part of the
    page, so a broken page leaves a window you can't close: the log says what happened (for the problem report) and
    the page is reloaded. A crashed page is reloaded at once; a stuck one is ended and reloaded once it has been
    stuck for a while. When all of WebView2 has stopped, Junction starts again (see _start_again).
    Hooked once the page has loaded, on the window's own thread."""
    log = logging.getLogger("junction")
    reloads, hang = [], {}  # times of the automatic reloads; when the current hang began

    def on_ui(fn):
        from System import Action
        out = []
        window.native.Invoke(Action(lambda: out.append(fn())))
        return out[0]

    def end_page_process(core):
        """End the process that runs Junction's page; WebView2 then reports it as exited and the page is reloaded.
        A reload alone can't help a stuck page: it would wait for that same process."""
        task, here = on_ui(lambda: (core.Environment.GetProcessExtendedInfosAsync(), str(core.Source)))
        if not task.Wait(5000):
            return False
        mine = re.split(r"[?#]", here)[0]  # the page itself: the overlay's page has a process of its own, on the same address

        def page_process():  # WebView2's answers can only be read on the window's own thread
            for info in task.Result:
                if str(info.ProcessInfo.Kind) == "Renderer" and any(
                        str(f.FrameKind) == "MainFrame" and re.split(r"[?#]", str(f.Source))[0] == mine for f in info.AssociatedFrameInfos):
                    return info.ProcessInfo.ProcessId
        pid = on_ui(page_process)
        if pid:
            os.kill(int(pid), signal.SIGTERM)  # on Windows: TerminateProcess
        return bool(pid)

    def check_hang(core):
        """A while after the page stopped responding: if it still can't run the smallest script, start it again."""
        try:
            time.sleep(HUNG_RELOAD_AFTER)
            if on_ui(lambda: core.ExecuteScriptAsync("0")).Wait(5000):
                log.info("The page responds again after %d s", time.time() - hang["since"])
                return
            stuck = f"stuck for {time.time() - hang['since']:.0f} s"
            log.warning("The page is still %s: ending its process so it can start again", stuck)
            if not end_page_process(core):
                on_ui(lambda: reload(core, stuck))
        except Exception:  # noqa: BLE001 - the window is closing, or the page crashed meanwhile (that reloads it)
            if not window.native.IsDisposed:
                log.exception("Couldn't check whether the page responds")
        finally:
            hang.clear()

    def reload(core, why):
        now = time.time()
        reloads[:] = [t for t in reloads if now - t < 600]
        if len(reloads) >= PAGE_RELOADS:
            log.error("Not reloading the page again (%s): it already broke %d times in 10 minutes", why, len(reloads))
            return
        reloads.append(now)
        log.info("Reloading the page (%s)", why)
        core.Reload()

    def failed(core, args):
        kind = str(args.ProcessFailedKind)
        reason, code = getattr(args, "Reason", None), getattr(args, "ExitCode", None)  # older WebView2s don't say
        detail = ", ".join(str(x) for x in (reason, f"exit code {code}" if code is not None else None) if x is not None)
        if kind == "RenderProcessUnresponsive":
            # Raised once the page hasn't reacted to the mouse or keyboard for a while (not again while it stays so).
            if not hang:
                hang["since"] = time.time()
                log.warning("The page stopped responding")
                threading.Thread(target=check_hang, args=(core,), daemon=True).start()
            return
        if kind == "RenderProcessExited":
            log.error("The page crashed (%s)", detail or "no reason given")
            reload(core, "after a crash")
        elif kind == "BrowserProcessExited":
            log.error("WebView2 stopped (%s)", detail or "no reason given")
            threading.Thread(target=_start_again, args=(api,), daemon=True).start()
        else:  # the graphics process, a frame or a helper: WebView2 starts it again by itself
            log.warning("WebView2: %s (%s)", kind, detail or "no reason given")

    def on_failed(sender, args):
        try:
            failed(sender, args)
        except Exception:  # noqa: BLE001 - never let this take the window down too
            log.exception("Couldn't handle a WebView2 failure")

    hooked = []

    def loaded():
        if hooked:
            return
        hooked.append(True)

        def attach():
            window.native.browser.webview.CoreWebView2.ProcessFailed += on_failed
        try:
            from System import Action
            window.native.Invoke(Action(attach))
        except Exception:  # noqa: BLE001 - an old WebView2: the page just isn't watched
            log.exception("Couldn't watch the page for crashes")

    window.events.loaded += loaded


def _ask_windows(text):
    """Yes or no in a Windows message box: an answer the page can't give for the person."""
    MB_YESNO, MB_ICONQUESTION, MB_SETFOREGROUND, MB_TOPMOST, IDYES = 0x4, 0x20, 0x10000, 0x40000, 6
    return ctypes.windll.user32.MessageBoxW(None, text, "Junction", MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND | MB_TOPMOST) == IDYES


def _program_name(path):
    """The name a program gives itself (its product name, as File Explorer's Details show it), else its file name."""
    ver = ctypes.windll.version
    size = ver.GetFileVersionInfoSizeW(path, None)
    data = ctypes.create_string_buffer(size) if size else None
    if data and ver.GetFileVersionInfoW(path, 0, size, data):
        ptr, n = ctypes.c_void_p(), ctypes.c_uint()
        langs = []
        if ver.VerQueryValueW(data, r"\VarFileInfo\Translation", ctypes.byref(ptr), ctypes.byref(n)) and n.value >= 4:
            pairs = (ctypes.c_uint16 * (n.value // 2)).from_address(ptr.value)
            langs = [f"{pairs[i]:04x}{pairs[i + 1]:04x}" for i in range(0, len(pairs) - 1, 2)]
        for lang in langs + ["040904b0", "040904e4"]:
            for field in ("ProductName", "FileDescription"):
                if ver.VerQueryValueW(data, rf"\StringFileInfo\{lang}\{field}", ctypes.byref(ptr), ctypes.byref(n)) and n.value:
                    name = " ".join(ctypes.wstring_at(ptr.value).replace("®", "").replace("™", "").split())
                    if name and name != "Microsoft Windows Operating System":  # Windows' own programs: use the description
                        return name
    return os.path.splitext(os.path.basename(path))[0]


def _first_instance(quiet, wait=20):
    """True when this is the only Junction. Otherwise the open one is asked to come to the front. If that one is
    just closing (it doesn't confirm), this start waits until it's gone and then starts after all."""
    global _instance
    shown = _kernel.CreateEventW(None, False, False, f"Local\\{config.INSTANCE}Shown")
    end = time.time() + wait
    asked = False
    while True:
        _instance = _kernel.CreateMutexW(None, False, f"Local\\{config.INSTANCE}App")
        if ctypes.get_last_error() != 183:  # ERROR_ALREADY_EXISTS
            return True
        _kernel.CloseHandle(_instance)
        _instance = None
        if quiet:
            return False
        if not asked:
            ev = _kernel.OpenEventW(0x0002, False, f"Local\\{config.INSTANCE}Show")  # EVENT_MODIFY_STATE
            if ev:
                _kernel.SetEvent(ev)
                _kernel.CloseHandle(ev)
            asked = True
        if shown and _kernel.WaitForSingleObject(shown, 250) == 0:  # it came to the front
            return False
        if time.time() > end:
            return False


def _listen_for_second_start(api):
    ev = _kernel.CreateEventW(None, False, False, f"Local\\{config.INSTANCE}Show")
    while ev:
        _kernel.WaitForSingleObject(ev, 0xFFFFFFFF)
        if api.show_window():
            shown = _kernel.OpenEventW(0x0002, False, f"Local\\{config.INSTANCE}Shown")
            if shown:
                _kernel.SetEvent(shown)
                _kernel.CloseHandle(shown)


def _listen_for_play(api):
    """Junction.exe --play <game> started while Junction runs (a desktop shortcut, the jump list): start that game."""
    ev = _kernel.CreateEventW(None, False, False, f"Local\\{config.INSTANCE}Play")
    while ev:
        _kernel.WaitForSingleObject(ev, 0xFFFFFFFF)
        try:
            with open(shortcuts.request_file(), encoding="utf-8") as f:
                game_id = f.read().strip()
            os.remove(shortcuts.request_file())
        except OSError:
            continue
        if game_id:
            logging.getLogger("junction").info("Asked to play %s", game_id)
            api._tray_play(game_id)


def _hand_over_play(game_id):
    """--play with Junction already running: tell that one. False when none is running (this start goes on)."""
    ev = _kernel.OpenEventW(0x0002, False, f"Local\\{config.INSTANCE}Play")  # EVENT_MODIFY_STATE
    if not ev:
        return False
    try:
        os.makedirs(config.CACHE_DIR, exist_ok=True)
        with open(shortcuts.request_file(), "w", encoding="utf-8") as f:
            f.write(game_id)
        _kernel.SetEvent(ev)
    finally:
        _kernel.CloseHandle(ev)
    return True


def _listen_for_quit(api):
    ev = _kernel.CreateEventW(None, False, False, f"Local\\{config.INSTANCE}Quit")
    if ev:
        _kernel.WaitForSingleObject(ev, 0xFFFFFFFF)
        logging.getLogger("junction").info("Asked to quit (installer)")
        api._quit()


def _ask_to_quit(wait=15):
    """`Junction.exe --quit`, which the installer runs: closes a running Junction and waits until it's gone."""
    ev = _kernel.OpenEventW(0x0002, False, f"Local\\{config.INSTANCE}Quit")  # EVENT_MODIFY_STATE
    if ev:
        _kernel.SetEvent(ev)
    _wait_until_gone(wait)


def _wait_until_gone(wait):
    """Wait for a running Junction to be gone: the single-instance mutex lasts as long as it does."""
    end = time.time() + wait
    while time.time() < end:
        mutex = _kernel.OpenMutexW(0x00100000, False, f"Local\\{config.INSTANCE}App")  # SYNCHRONIZE
        if not mutex:
            return
        _kernel.CloseHandle(mutex)
        time.sleep(0.2)


def _start_again(api):
    """All of WebView2 has stopped, so Junction's windows are empty for good: start a new Junction and quit this one.
    Mostly that's Windows shutting down, which ends WebView2 early. Junction goes on when another program holds the
    shutdown up and it's called off, so wait until no shutdown is going on (or someone asks for the window)."""
    log = logging.getLogger("junction")
    if "--again" in sys.argv and time.time() - _STARTED < 120:
        log.error("Not starting Junction again: WebView2 already stopped just before. The window stays empty until you do")
        return
    api._window_asked.clear()
    quiet = 0
    while quiet < RESTART_AFTER and not api._window_asked.wait(1):
        quiet = 0 if ending.shutting_down() else quiet + 1
    if api._quitting:
        return
    try:
        form = api._window.native
        shown = api._window_asked.is_set() or (form.Visible and str(form.WindowState) != "Minimized")
        command = [sys.executable] if getattr(sys, "frozen", False) else [sys.executable, "-m", "junction.app"]
        subprocess.Popen(command + ["--again", "window" if shown else "tray"], close_fds=True,
                         cwd=None if getattr(sys, "frozen", False) else os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                         env=dict(os.environ, PYINSTALLER_RESET_ENVIRONMENT="1"))
    except Exception:  # noqa: BLE001
        log.exception("Couldn't start Junction again: the window stays empty until you do")
        return
    log.info("Starting Junction again, for a working window")
    end = threading.Timer(10, os._exit, (0,))  # the new one waits for this one to be gone
    end.daemon = True
    end.start()
    api._quit()


def _to_front(hwnd):
    """Bring a window to the front (see overlay.to_front: Windows may need a tap of Alt first)."""
    overlay.to_front(hwnd)


def _pictures_folder():
    return _known_folder("33E28130-4E1E-4676-835A-98395C3BC3BB", "Pictures")


def _documents_folder():
    return _known_folder("FDD39AD0-238F-46AF-ADB4-6C85480369C7", "Documents")


def _known_folder(guid, name):
    """One of Windows' own folders, wherever it keeps it (OneDrive, another drive)."""
    try:
        import uuid
        folder = (ctypes.c_ubyte * 16).from_buffer_copy(uuid.UUID(guid).bytes_le)
        out = ctypes.c_wchar_p()
        if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(folder), 0, None, ctypes.byref(out)) == 0:
            path = out.value
            ctypes.windll.ole32.CoTaskMemFree(out)
            if path:
                return path
    except Exception:  # noqa: BLE001
        pass
    return os.path.join(os.path.expanduser("~"), name)


def http_port():
    """The port the page is served on: Junction's usual one, unless another program already holds it.

    Then this run takes a free port instead. Otherwise the window would open that program's page and hand it
    Junction's API. (The page's saved favourites and covers belong to the usual port, so they're back next run.)"""
    import socket
    for port in (config.HTTP_PORT, 0):
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            s.bind(("127.0.0.1", port))
            if port != config.HTTP_PORT:
                logging.getLogger("junction").warning("Port %s is taken by another program; using %s", config.HTTP_PORT, s.getsockname()[1])
            return s.getsockname()[1]
        except OSError:
            continue
        finally:
            s.close()
    return None


def page_url(name="index.html"):
    """web/index.html (or another page in web), with the version and the file's date in its address.

    pywebview's server means to tell WebView2 not to keep the page, but those headers get lost on the way, so
    after an update WebView2 could go on showing the previous version's page for hours. An address it has never
    seen can't match an old copy.
    """
    path = config.resource("web", name)
    # The page passes this ending on to its styles and code (web/css, web/js), so the newest of them counts too.
    stamp = 0
    for folder, ext in (("", ".html"), ("css", ".css"), ("js", ".js")):
        where = config.resource("web", folder) if folder else os.path.dirname(path)
        try:
            names = [n for n in os.listdir(where) if n.endswith(ext)]
        except OSError:
            continue
        for n in names:
            try:
                stamp = max(stamp, int(os.path.getmtime(os.path.join(where, n))))
            except OSError:
                pass
    return f"{path}?v={config.VERSION}-{stamp}"


def _pad_sender(api):
    """Controller presses go to the page from their own thread, so reading the controller never waits for the
    page: a press made while the page is busy is handled right after it instead of being missed."""
    presses = queue.Queue(maxsize=8)  # a few at most; holding a direction while the page is stuck mustn't pile up

    def send():
        while True:
            k = presses.get()
            # While the overlay is open over a game, the presses are for it.
            if api._overlay and api._overlay._just_closed():
                continue
            to = api._overlay if api._overlay and api._overlay._is_open() else api
            # Waits until the page has had it, or the queue would always be empty and the presses pile up in the page.
            # Not for long: it may be gone.
            try:
                page.run(to._window, f"window.junctionPad && junctionPad({json.dumps(k)})", wait=3)
            except Exception:  # noqa: BLE001 - the window may be closing
                pass

    threading.Thread(target=send, daemon=True).start()

    def press(k):
        try:
            presses.put_nowait(k)
        except queue.Full:
            pass
    return press


def _own_dlls_only():
    """The installed app looks for DLLs in its own folder first, and every program it starts would do the same: a game
    could then load Junction's copy of one instead of Windows'. Junction's own are found without that by now."""
    if getattr(sys, "frozen", False):
        _kernel.SetDllDirectoryW(None)


def main():
    if "--quit" in sys.argv:
        return _ask_to_quit()
    with_windows = "--tray" in sys.argv  # started with Windows (the flag's old name, so existing Run entries still work)
    play = sys.argv[sys.argv.index("--play") + 1] if "--play" in sys.argv[:-1] else None  # a shortcut to a game
    if play and _hand_over_play(play):
        return
    again = sys.argv[sys.argv.index("--again") + 1] if "--again" in sys.argv[:-1] else None  # see _start_again
    if again:
        _wait_until_gone(20)
    if not _first_instance(quiet=with_windows or bool(play or again)):
        return
    logs.setup()
    _own_dlls_only()
    try:
        config.protect_saved_keys()
    except Exception:  # noqa: BLE001 - the keys still work as they are
        traceback.print_exc()
    api = Api()
    api._pending_play = play
    in_tray = with_windows and config.load_settings().get("startInTray", False)  # else the window opens in front
    in_tray = in_tray or bool(play) or again == "tray"  # a game from a shortcut starts; Junction waits in the tray
    icon = config.resource("web", "icon.ico")
    own_frame = titlebar.prepare()
    window = webview.create_window(
        "Junction", url=page_url(), js_api=api, hidden=in_tray,
        width=1440, height=900, min_size=(900, 600), background_color="#0B0E13", text_select=False)
    api._window = window
    api._overlay = overlay.Overlay(api)
    try:
        api._overlay._create(webview, page_url("overlay.html"))
    except Exception:  # noqa: BLE001 - Junction works without its overlay
        traceback.print_exc()
        api._overlay = None
    _keep_on_page(window)
    _recover_page(window, api)
    try:
        from . import tray
        api._tray = tray.Tray(icon, on_open=api.show_window, on_play=api._tray_play, on_quit=api._quit)
        api._tray.start()
    except Exception:  # noqa: BLE001 - Junction works without its tray icon
        traceback.print_exc()
        api._tray = None
    window.events.closing += api._closing
    window.events.closed += api._quit  # the overlay's window would keep Junction running without its own
    window.events.before_show += api._hook_closing
    if own_frame:  # Junction draws its own title bar; take Windows' away before the window first shows
        window.events.before_show += lambda: setattr(api, "_own_frame", titlebar.attach(window))
        window.events.maximized += api._window_state
        window.events.restored += api._window_state
    threading.Thread(target=api._watch, daemon=True).start()
    threading.Thread(target=api._tidy, daemon=True).start()
    threading.Thread(target=api._keep_prices_fresh, daemon=True).start()
    api._tracker.look_around(lambda: (api._lib or {}).get("games"))  # games started outside Junction
    threading.Thread(target=api._watch_steam_games, daemon=True).start()
    threading.Thread(target=api._watch_epic_updates, daemon=True).start()
    api._updates.start()
    threading.Thread(target=_listen_for_second_start, args=(api,), daemon=True).start()
    threading.Thread(target=_listen_for_quit, args=(api,), daemon=True).start()
    threading.Thread(target=_listen_for_play, args=(api,), daemon=True).start()
    # Controllers, read from Windows and passed to the page as button names.
    threading.Thread(target=pad.run, daemon=True, args=(
        _pad_sender(api),
        lambda on: api._js(f"window.junctionPadConnected && junctionPadConnected({json.dumps(on)})"),
        api._guide)).start()
    # Keep the page's own storage (favourites, collections, covers) between runs.
    storage = os.path.join(os.path.dirname(config.CACHE_DIR), "webview")
    webview.start(private_mode=False, storage_path=storage, icon=icon, http_port=http_port())
    api._quitting = True
    api._running.flush()
    api._tracker.flush()
    logging.getLogger("junction").info("Junction closed")
    # Don't wait for background lookups that are still queued (friends, achievements, DLC sales): they'd keep the
    # process, and the single-instance lock, alive for up to ten seconds after the window has gone. Every file
    # Junction writes is replaced in one step, so stopping here can't leave half a file.
    logging.shutdown()
    os._exit(0)


if __name__ == "__main__":
    main()
