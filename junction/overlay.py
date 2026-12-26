"""The overlay: Junction over the game you're playing.

Press the Xbox button (or Alt+J) while a game from your library is in front, and a panel slides in at the side:
how long you've played, the game's achievements, your Steam friends, a note for the game, and a few quick actions.
The rest of the screen is dimmed, and clicking it (or B, Esc, the Xbox button or Alt+J again) goes back to the game.

It's two of Junction's own windows that stay on top: the panel (a page, web/overlay.html) and a dark see-through
layer behind it. Nothing goes into the game itself, so anti-cheat has nothing to object to. It works over games in
a window or in borderless full screen. A game in exclusive full screen gives the screen up while the overlay is
open, as it does for Alt+Tab, and comes back when it closes.
"""
import ctypes
import datetime
import json
import logging
import os
import threading
import time
import traceback
from ctypes import wintypes

from . import config, ending, extras, library, pad, page, playtime, recap, running, steam_switch
from .art import normalize

HOTKEY_NAME = "Alt+J"
_MOD_ALT, _MOD_NOREPEAT, _VK_J = 0x0001, 0x4000, 0x4A
_WM_HOTKEY, _WM_APP = 0x0312, 0x8000
PANEL_WIDTH = 440        # the panel's width in page pixels (more on a big screen, see _panel_width)
TOAST = (380, 104)       # a reminder's card, in page pixels
TOAST_FOR = 8            # seconds a reminder shows
PRESENCE_TTL = 60        # seconds friends' online state is kept
ACH_FRESH = 60           # seconds the game's achievements are trusted while you play

_user = ctypes.WinDLL("user32", use_last_error=True)
_kernel = ctypes.WinDLL("kernel32", use_last_error=True)
_user.GetForegroundWindow.restype = wintypes.HWND
_user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
_user.SetForegroundWindow.argtypes = [wintypes.HWND]
_user.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
_user.IsWindow.argtypes = [wintypes.HWND]
_user.IsWindowVisible.argtypes = [wintypes.HWND]
_user.IsIconic.argtypes = [wintypes.HWND]
_user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                               wintypes.UINT]
_user.MonitorFromWindow.restype = wintypes.HANDLE
_user.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
_user.GetDpiForWindow.argtypes = [wintypes.HWND]
_user.GetDpiForSystem.restype = wintypes.UINT
_user.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
_user.SetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_long]
_user.RegisterHotKey.argtypes = [wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT]
_user.UnregisterHotKey.argtypes = [wintypes.HWND, ctypes.c_int]
_user.PostThreadMessageW.argtypes = [wintypes.DWORD, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
_kernel.OpenProcess.restype = wintypes.HANDLE
_kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
_kernel.CloseHandle.argtypes = [wintypes.HANDLE]
_kernel.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR,
                                               ctypes.POINTER(wintypes.DWORD)]
_kernel.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
_HWND_TOPMOST = wintypes.HWND(-1)
_SWP_NOACTIVATE, _SWP_SHOWWINDOW = 0x0010, 0x0040
_SW_HIDE, _SW_SHOWNOACTIVATE, _SW_RESTORE = 0, 4, 9
PAGE_WAIT = 3  # seconds the panel's page gets to run what it's asked
_GWL_EXSTYLE, _WS_EX_TOOLWINDOW, _WS_EX_NOACTIVATE = -20, 0x00000080, 0x08000000
_QUERY_LIMITED = 0x1000


class _MonitorInfo(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT),
                ("dwFlags", wintypes.DWORD)]


_user.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(_MonitorInfo)]


# ---------- the game in front ----------

def _program(pid):
    """(path of a process's program, when it started as a Unix time), or (None, None)."""
    h = _kernel.OpenProcess(_QUERY_LIMITED, False, pid)
    if not h:
        return None, None
    try:
        buf, size = ctypes.create_unicode_buffer(1024), wintypes.DWORD(1024)
        path = buf.value if _kernel.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)) else None
        made, *_ = times = [wintypes.FILETIME() for _ in range(4)]
        started = None
        if _kernel.GetProcessTimes(h, *[ctypes.byref(t) for t in times]):
            ticks = (made.dwHighDateTime << 32) | made.dwLowDateTime
            started = ticks / 1e7 - 11644473600  # from 1601 in 100 ns steps to Unix seconds
        return path, started
    finally:
        _kernel.CloseHandle(h)


def game_in_front(games):
    """The library game whose window is in front: {"game", "hwnd", "since"}, or None (Junction itself, the desktop,
    or a program that isn't a game Junction knows). A game is known by its folder, or a game you added by its program."""
    hwnd = _user.GetForegroundWindow()
    if not hwnd:
        return None
    pid = wintypes.DWORD()
    _user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if not pid.value or pid.value == os.getpid():
        return None
    path, started = _program(pid.value)
    if not path:
        return None
    path = os.path.normcase(os.path.abspath(path))
    best, best_len = None, 0
    for g in games or []:
        if not g.get("installed"):
            continue
        launch = g.get("launch") if g.get("launcher") == "manual" else None
        if launch and path in playtime.places(launch):
            best, best_len = g, 10 ** 6
            continue
        folder = g.get("installDir")
        if not folder or not running.watchable(folder):
            continue
        d = next((p + "\\" for p in playtime.places(folder) if path.startswith(p + "\\")), "")
        if d and len(d) > best_len and not any(s in os.path.basename(path) for s in playtime.SKIP_EXES):
            best, best_len = g, len(d)
    if not best:
        return None
    return {"game": best, "hwnd": hwnd, "since": started or time.time()}


def _monitor(hwnd):
    """The screen a window is on: (left, top, width, height) in screen pixels."""
    mi = _MonitorInfo()
    mi.cbSize = ctypes.sizeof(mi)
    _user.GetMonitorInfoW(_user.MonitorFromWindow(hwnd, 2), ctypes.byref(mi))  # 2: the nearest screen
    r = mi.rcMonitor
    return r.left, r.top, r.right - r.left, r.bottom - r.top


def _scale():
    """How much bigger than 96 dpi Junction's windows draw. Junction is DPI aware for the whole system (pywebview sets
    that), so this is the system's scale, not the game's: a game that isn't DPI aware is always told 96."""
    try:
        return (_user.GetDpiForSystem() or 96) / 96
    except AttributeError:  # before Windows 10 1607
        return 1.0


def _handle(form):
    return wintypes.HWND(int(str(form.Handle.ToInt64())))


def _tool_window(hwnd, no_activate=False):
    """Keep a window off the taskbar and out of Alt+Tab."""
    style = _user.GetWindowLongW(hwnd, _GWL_EXSTYLE) | _WS_EX_TOOLWINDOW
    style = style | _WS_EX_NOACTIVATE if no_activate else style & ~_WS_EX_NOACTIVATE
    _user.SetWindowLongW(hwnd, _GWL_EXSTYLE, style)


def to_front(hwnd):
    """Bring one of Junction's windows to the front. Windows only lets the program you last used do that; a controller
    button doesn't count as using it, so after a refusal a tap of Alt (which counts, and which games ignore) makes it
    allowed. Never while one of Junction's own windows is in front: Alt there would start its menu mode, and the page
    stops until that ends."""
    if _user.SetForegroundWindow(hwnd):
        return
    front = _user.GetForegroundWindow()
    pid = wintypes.DWORD()
    _user.GetWindowThreadProcessId(front, ctypes.byref(pid))
    if not front or pid.value == os.getpid():
        return
    _user.keybd_event(0x12, 0, 0, 0)  # VK_MENU down
    _user.keybd_event(0x12, 0, 2, 0)  # and up (KEYEVENTF_KEYUP)
    time.sleep(0.05)  # the program in front takes the key before the front changes
    _user.SetForegroundWindow(hwnd)


def _minutes_text(m):
    m = int(round(m))
    if m < 60:
        return f"{m} minutes" if m != 1 else "1 minute"
    h, m = divmod(m, 60)
    return f"{h} h {m} min" if m else (f"{h} hours" if h != 1 else "1 hour")


# ---------- the overlay ----------

_note_lock = threading.Lock()


def save_note(game_ids, text):
    """A note for a game (its id, or the ids of all its copies), kept between sessions (empty: removed). From the
    overlay and from the game's page."""
    ids = [game_ids] if isinstance(game_ids, (str, int)) else list(game_ids or [])
    with _note_lock:
        data = config.read_page_file("notes")
        if isinstance(data, config.Unread):
            return {"error": "Junction couldn't save the note just now."}
        data = data if isinstance(data, dict) else {}
        text = str(text or "")[:4000]
        for game_id in ids:
            if text.strip():
                data[str(game_id)] = {"text": text, "at": int(time.time())}
            else:
                data.pop(str(game_id), None)
        try:
            config.write_page_file("notes", data)
        except (OSError, ValueError):
            return {"error": "Junction couldn't save the note just now."}
        return {"ok": True}


class Overlay:
    """The overlay's windows and what its page can ask for. Only public methods are visible to the page."""

    def __init__(self, api):
        self._api = api            # app.Api: the library, achievements, the main window
        self._window = None        # the panel (a pywebview window)
        self._ending = ending.Watch()  # Windows shutting down
        self._dim = None           # the dark layer behind it (a plain Windows Forms window)
        self._ctx = None           # the game it's open over: {"game", "hwnd", "since"}
        self._open = False
        self._toast_until = 0
        self._lock = threading.RLock()
        self._hotkey_thread = None
        self._remind_timer = None
        self._remind = None        # {"at", "minutes", "game"} while a reminder is set
        self._presence = (0, {})   # (when, {steamid: {"state", "playing"}})
        self._page_ready = threading.Event()
        self._closed_at = 0        # when it last closed (time.monotonic): see _just_closed
        self._key_taken = False    # another program has Alt+J
        self._reloads = []         # when the panel's page was loaded again after a crash

    # ---------- setting up ----------

    def _create(self, webview, url):
        """Make the panel's window, hidden until it's asked for. Called before webview.start()."""
        self._window = webview.create_window(
            "Junction overlay", url=url, js_api=self, hidden=True, frameless=True, on_top=True, easy_drag=False,
            width=PANEL_WIDTH, height=800, background_color="#0B0E13", text_select=False)
        self._window.events.closing += self._closing
        self._window.events.loaded += self._page_ready.set
        self._window.events.before_show += lambda: threading.Thread(target=self._prepare, daemon=True).start()
        threading.Thread(target=self._listen_for_hotkey, daemon=True).start()

    def _prepare(self):
        """Once the panel's window exists: off the taskbar, and make the dark layer on the same thread."""
        for _ in range(100):
            form = self._window.native
            if form is not None:
                break
            time.sleep(0.05)
        else:
            return
        try:
            self._on_ui(lambda: self._ending.attach(form))
            _tool_window(_handle(form))
            self._on_ui(self._make_dim)
            if self._page_ready.wait(60):
                self._on_ui(self._watch_page)
        except Exception:  # noqa: BLE001 - the overlay opens without the dark layer
            traceback.print_exc()

    def _watch_page(self):
        """The panel's page crashed: close the overlay (it can't be drawn) and load the page again for the next time."""
        core = self._window.native.browser.webview.CoreWebView2

        def failed(_sender, args):
            if str(args.ProcessFailedKind) != "RenderProcessExited":  # the main window's page watches the rest
                return
            self._page_ready.clear()
            now = time.time()
            self._reloads = [t for t in self._reloads if now - t < 600] + [now]
            logging.getLogger("junction").error("The overlay's page crashed")
            threading.Thread(target=self.close, daemon=True).start()
            if len(self._reloads) <= 3:
                core.Reload()
        core.ProcessFailed += failed

    def _on_ui(self, fn):
        from System import Action
        form = self._window.native
        if form is not None and not form.IsDisposed:
            form.Invoke(Action(fn))

    def _make_dim(self):
        from System.Drawing import Color
        from System.Windows.Forms import Form, FormBorderStyle, FormStartPosition
        f = Form()
        f.FormBorderStyle = getattr(FormBorderStyle, "None")
        f.StartPosition = FormStartPosition.Manual
        f.ShowInTaskbar = False
        f.TopMost = True
        f.BackColor = Color.Black
        f.Opacity = 0.55
        f.Text = "Junction overlay backdrop"
        f.Click += lambda *_: threading.Thread(target=self.close, daemon=True).start()
        _tool_window(_handle(f))
        self._dim = f

    def _enabled(self):
        return bool(config.load_settings().get("overlay", True))

    def _set_enabled(self, on):
        """Preferences: Alt+J is only taken from other programs while the overlay is on."""
        t = self._hotkey_thread
        if t:
            _user.PostThreadMessageW(t, _WM_APP, 1 if on else 0, 0)
        if not on:
            self.close()

    def _listen_for_hotkey(self):
        """Alt+J, from anywhere. Windows hands a registered key to Junction alone, so it's let go while turned off."""
        self._hotkey_thread = _kernel.GetCurrentThreadId()
        msg = wintypes.MSG()

        def register(on):
            _user.UnregisterHotKey(None, 1)
            self._key_taken = bool(on and not _user.RegisterHotKey(None, 1, _MOD_ALT | _MOD_NOREPEAT, _VK_J))
            if self._key_taken:
                logging.getLogger("junction").info("Another program already uses %s: the overlay opens with the "
                                                   "Xbox button only", HOTKEY_NAME)
        register(self._enabled())
        while _user.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            if msg.message == _WM_HOTKEY:
                threading.Thread(target=self._hotkey, daemon=True).start()
            elif msg.message == _WM_APP:
                register(bool(msg.wParam))

    # ---------- opening and closing ----------

    def _hotkey(self):
        if self._open:
            self.close()
        elif not self._show():
            self._api.show_window()  # no game in front: Junction itself, as the Xbox button does

    def _toggle_from_pad(self):
        """The Xbox button. True when the overlay took it (opened or closed); False: Junction comes up instead."""
        if self._open:
            self.close()
            return True
        return self._enabled() and self._show()

    def _show(self):
        if not self._enabled() or not self._window or not self._page_ready.is_set():
            return False
        lib = self._api._view() or {}
        ctx = game_in_front(lib.get("games"))
        if not ctx:
            return False
        with self._lock:
            self._ctx = ctx
            self._open = True
            if self._toast_until:  # a reminder's card is showing: the panel takes its place
                self._toast_until = 0
                _user.ShowWindow(_handle(self._window.native), _SW_HIDE)
            try:
                # The page first: when it doesn't answer, nothing may be left over the game.
                if not self._js(f"overlayOpen({json.dumps(self._state(ctx))})", PAGE_WAIT):
                    raise RuntimeError("the overlay's page doesn't answer")
                self._place(ctx["hwnd"])
                self._window.show()
                to_front(_handle(self._window.native))
                self._js("overlayShown()")
            except Exception:  # noqa: BLE001
                traceback.print_exc()
                self._open = False
                self._hide_windows()
                return False
        threading.Thread(target=self._watch_front, args=(ctx,), daemon=True).start()
        return True

    def _place(self, game_hwnd):
        """The panel down the left of the game's screen, the dark layer over the whole screen."""
        x, y, w, h = _monitor(game_hwnd)
        panel = _handle(self._window.native)
        width = self._panel_width(w, h)
        if self._dim is not None:
            dim = _handle(self._dim)

            def show_dim():
                self._dim.Show()
            _user.SetWindowPos(dim, _HWND_TOPMOST, x, y, w, h, _SWP_NOACTIVATE)
            self._on_ui(show_dim)
            _user.SetWindowPos(dim, _HWND_TOPMOST, x, y, w, h, _SWP_NOACTIVATE)
        _tool_window(panel)
        _user.SetWindowPos(panel, _HWND_TOPMOST, x, y, width, h, _SWP_NOACTIVATE)

    def _panel_width(self, screen_w, screen_h):
        """In screen pixels: PANEL_WIDTH page pixels, drawn larger on a big screen (as Big screen does)."""
        scale = _scale()
        across, down = screen_w / scale, screen_h / scale  # the screen in page pixels
        fits = min(across / 1920, down / 1080)
        zoom = max(1.0, min(2.0, round(fits * 20) / 20)) if across > 2560 and down > 1440 else 1.0  # a 4K TV, not a 1440p or an ultrawide monitor
        self._zoom(zoom)
        return int(PANEL_WIDTH * scale * zoom)

    def _zoom(self, zoom):
        def on_ui():
            form = self._window.native
            if abs(form.webview.ZoomFactor - zoom) > 0.01:
                form.webview.ZoomFactor = zoom
        try:
            self._on_ui(on_ui)
        except Exception:  # noqa: BLE001 - an old WebView2: the panel stays its normal size
            pass

    def _watch_front(self, ctx):
        """Clicking or Alt+Tabbing to something else closes the overlay (without switching back to the game)."""
        mine = set()
        try:
            mine = {_handle(self._window.native).value} | ({_handle(self._dim).value} if self._dim is not None else set())
        except Exception:  # noqa: BLE001
            pass
        away = 0
        while self._open and self._ctx is ctx:
            time.sleep(0.25)
            if not _user.IsWindow(ctx["hwnd"]):  # the game is gone (it closed, or crashed)
                self.close(back_to_game=False)
                return
            away = 0 if _user.GetForegroundWindow() in mine else away + 1
            if away >= 2:  # half a second: not a moment between our own two windows
                self.close(back_to_game=False)
                return

    def close(self, back_to_game=True):
        """Back to the game."""
        with self._lock:
            if not self._open:
                return {"ok": True}
            self._open, self._closed_at = False, time.monotonic()
            ctx = self._ctx
            try:
                if self._page_ready.is_set():
                    self._js("overlayClosing()", PAGE_WAIT)
            except Exception:  # noqa: BLE001
                pass
            self._hide_windows()
            self._closed_at = time.monotonic()
        if back_to_game and ctx and _user.IsWindow(ctx["hwnd"]):
            if _user.IsIconic(ctx["hwnd"]):
                _user.ShowWindow(ctx["hwnd"], _SW_RESTORE)
            _user.SetForegroundWindow(ctx["hwnd"])
        return {"ok": True}

    def _hide_windows(self):
        try:
            self._window.hide()
            if self._dim is not None:
                self._on_ui(self._dim.Hide)
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    def _closing(self):
        """Alt+F4 on the panel: hide it. It only really closes when Junction quits or Windows shuts down."""
        if self._api._quitting or self._ending.now:
            return True
        threading.Thread(target=self.close, daemon=True).start()
        return False

    def _is_open(self):
        """Controller presses go to the panel while it's open."""
        return self._open

    def _just_closed(self):
        """The panel closed a moment ago: a press right after B was meant for it, not for Junction's page behind the game."""
        return time.monotonic() - self._closed_at < 0.4

    def _js(self, code, wait=None):
        return page.run(self._window, code, wait)

    # ---------- what the panel shows ----------

    def _state(self, ctx):
        g = ctx["game"]
        notes = self._notes()  # None: they can't be read just now
        note = None if notes is None else max((notes[i] for i in self._copies(g["id"]) if notes.get(i)), key=lambda n: n.get("at") or 0, default={}).get("text", "")
        return {
            "game": {"id": g["id"], "name": g.get("name"), "launcher": g.get("launcher"), "art": g.get("art") or {},
                     "minutes": g.get("playtimeMinutes") or 0, "steamAppId": g.get("steamAppId"),
                     "hasAchievements": bool(g.get("achievements"))},
            "since": ctx["since"], "note": note,
            "remind": self._remind_view(), "battery": pad.batteries(), "hotkey": "" if self._key_taken else HOTKEY_NAME,
            "hasFriends": bool((self._api._lib or {}).get("friends")),
        }

    def today(self):
        """Minutes played today before this session (asked after the panel opens: reading Steam's logs takes a moment)."""
        ctx = self._ctx
        return self._today_before(ctx["game"], ctx["since"]) if ctx else 0

    def _today_before(self, g, since):
        """Minutes played today before this session: Steam's sessions from its logs, the rest as Junction saw them."""
        midnight = datetime.datetime.combine(datetime.date.today(), datetime.time()).timestamp()
        try:
            r = recap.recent((self._api._lib or {}).get("games") or [], days=1)
        except Exception:  # noqa: BLE001
            return 0
        runs = [(a, b) for gid, a, b in r.get("runs") or [] if gid == g["id"] and b <= since + 60]
        if runs:
            return round(sum(max(0, b - max(a, midnight)) for a, b in runs) / 60, 1)
        if not playtime.counts(g):
            return 0
        # Junction times this game itself: today's minutes so far, less what it has saved of this session already.
        day = (r.get("days", {}).get(g["id"]) or {}).get(datetime.date.today().isoformat(), 0)
        o = getattr(self._api._tracker, "_open", {}).get(g["id"])
        if o:
            day -= max(0, o[0] - max(since, midnight)) / 60
        return round(max(0, day), 1)

    def achievements(self):
        """The game's achievements: how many, which ones this session, and the next ones most players get."""
        ctx = self._ctx
        if not ctx:
            return None
        g = ctx["game"]
        if g.get("launcher") == "steam" and g.get("steamAppId"):
            src = str(g["steamAppId"])
        elif g.get("launcher") in ("gog", "epic", "ea", "ubisoft"):
            src = g["id"]
        else:  # Junction can't read achievements from other launchers (or games you added yourself)
            return {"none": True}
        hit = self._api._ach.get(src)
        if hit and time.time() - hit[0] > ACH_FRESH:
            self._api._ach.pop(src, None)  # you may have unlocked some since: ask again
        data = self._api.get_achievements(src)
        if (data or {}).get("noAnswer"):  # not now: what it knew before, if anything
            if not hit or not hit[1]:
                return None
            self._api._ach.setdefault(src, hit)
            data = hit[1]
        if not data or not data.get("list"):
            return {"none": True}
        # Whoever is playing: on Steam the account that's signed in, else the one with the most.
        who = data.get("who") or {}
        whose = who.get(str(steam_switch.signed_in_steamid())) if g.get("launcher") == "steam" else None
        whose = whose or max(who.values(), key=lambda at: sum(1 for t in at if t), default=None)
        items = []
        for i, (name, desc, hidden, pct, _sheet, _slot, icon, gray) in enumerate(data["list"]):
            at = (whose[i] if whose and i < len(whose) else 0) or 0
            items.append({"name": name, "desc": desc, "hidden": bool(hidden), "pct": pct, "icon": icon, "gray": gray,
                          "at": at})
        got = [a for a in items if a["at"]]
        since = ctx["since"]
        session = sorted((a for a in got if a["at"] > 1 and a["at"] >= since - 60), key=lambda a: -a["at"])
        recent = sorted((a for a in got if a["at"] > 1), key=lambda a: -a["at"])[:3]
        locked = [a for a in items if not a["at"]]
        nxt = sorted(locked, key=lambda a: (a["hidden"], -(a["pct"] or 0)))[:3]
        for a in nxt:
            if a["hidden"]:
                a["name"], a["desc"] = "Hidden achievement", "Keep playing to find out."
        return {"total": len(items), "got": len(got), "session": session[:5], "recent": recent, "next": nxt,
                "known": whose is not None}

    def friends(self):
        """Your Steam friends who are online now: the ones in this game first."""
        lib = self._api._lib or {}
        people = lib.get("friends") or []
        if not people:
            return {"none": True}
        when, presence = self._presence
        if time.time() - when > PRESENCE_TTL:
            _, keys = library.accounts_and_keys(config.load_settings())
            key = next((k for k in keys.values() if k), "")
            if key:
                try:
                    presence = extras.steam_presence(key, [f["id"] for f in people])
                    self._presence = (time.time(), presence)
                except Exception:  # noqa: BLE001 - Steam didn't answer: what the library has
                    presence = {}
        appid = str((self._ctx or {}).get("game", {}).get("steamAppId") or "")
        here, playing, online, offline = [], [], [], 0
        for f in people:
            now = presence.get(f["id"]) or {"state": f.get("state"), "playing": f.get("playing")}
            p = {"name": f.get("name"), "avatar": f.get("avatar"), "state": now["state"], "playing": now["playing"]}
            if not now["state"] and not now["playing"]:
                offline += 1
            elif now["playing"] and appid and str(now["playing"].get("appid")) == appid:
                here.append(p)
            elif now["playing"]:
                playing.append(p)
            else:
                online.append(p)
        by_name = lambda p: (p["name"] or "").lower()  # noqa: E731
        return {"here": sorted(here, key=by_name), "playing": sorted(playing, key=by_name),
                "online": sorted(online, key=by_name), "offline": offline}

    def _notes(self):
        data = config.read_page_file("notes")
        return None if isinstance(data, config.Unread) else data if isinstance(data, dict) else {}

    def _copies(self, game_id):
        """The ids of this game on every launcher you have it on (the page shows those as one game, with one note)."""
        games = (self._api._lib or {}).get("games") or []
        me = next((g for g in games if g["id"] == game_id), None)
        if not me:
            return [game_id]
        name, app = normalize(me.get("name") or ""), me.get("steamAppId")
        # (An EA game has another id when it isn't installed: its alias.)
        same = lambda g: g.get("steamAppId") == app if app and g.get("steamAppId") else (  # noqa: E731
            name and normalize(g.get("name") or "") == name)
        return [i for g in games if g["id"] == game_id or same(g) for i in (g["id"], *(g.get("alias") or []))]

    def save_note(self, game_id, text):
        return save_note(self._copies(game_id), text)

    def battery(self):
        return pad.batteries()

    # ---------- quick actions ----------

    def open_junction(self):
        """Close the overlay and bring Junction's own window up."""
        self.close(back_to_game=False)
        self._api.show_window()
        return {"ok": True}

    def stop_game(self):
        """Close the game the overlay is over (asked first in the panel)."""
        ctx = self._ctx
        if not ctx:
            return {"error": "The game isn't running anymore."}
        g = ctx["game"]
        exe = g.get("launch") if g.get("launcher") == "manual" else None
        self.close(back_to_game=False)
        how = self._api._running.stop(g["id"]) or running.close(g.get("installDir"), exe)
        if how:
            return {"ok": True, "how": how}
        # The panel is gone by now, so this shows as a card.
        threading.Thread(target=self._toast, daemon=True, args=(
            "Close game", f"Junction couldn't find {g.get('name') or 'the game'} running, so there was nothing to close.")).start()
        return {"error": "The game isn't running anymore."}

    def remind(self, minutes):
        """A reminder in this many minutes (0: none). It shows as a small card over the game."""
        with self._lock:
            if self._remind_timer:
                self._remind_timer.cancel()
            self._remind_timer, self._remind = None, None
            minutes = max(0, min(600, int(minutes or 0)))
            if minutes:
                game = (self._ctx or {}).get("game") or {}
                self._remind = {"at": time.time() + minutes * 60, "minutes": minutes, "game": game.get("name"),
                                "folder": game.get("installDir"),
                                "exe": game.get("launch") if game.get("launcher") == "manual" else None}
                self._remind_timer = threading.Timer(minutes * 60, self._remind_due)
                self._remind_timer.daemon = True
                self._remind_timer.start()
        return self._remind_view()

    def _remind_view(self):
        r = self._remind
        return {"at": r["at"], "minutes": r["minutes"]} if r else None

    def _remind_due(self):
        r = self._remind
        if not r:
            return
        self._remind, self._remind_timer = None, None
        try:  # the game has closed since: nothing to remind you of
            if (r.get("folder") or r.get("exe")) and not running.processes(r.get("folder"), r.get("exe")):
                return
        except OSError:
            pass
        title = "Time check"
        verb = "has" if r["minutes"] in (1, 60) else "have"  # "1 hour has passed", "30 minutes have passed"
        text = f"{_minutes_text(r['minutes']).capitalize()} {verb} passed" + (f" in {r['game']}." if r.get("game") else ".")
        if self._open:
            self._js(f"overlayToast({json.dumps(title)}, {json.dumps(text)})")
        else:
            self._toast(title, text)

    def _toast(self, title, text):
        """A small card in the top right of the screen the game is on, without taking the game's place in front."""
        if not self._window or not self._page_ready.is_set():
            return
        with self._lock:
            if self._open:
                return
            front = _user.GetForegroundWindow()
            panel = _handle(self._window.native)
            x, y, w, _ = _monitor(front)
            scale = _scale()
            self._zoom(1.0)
            tw, th = int(TOAST[0] * scale), int(TOAST[1] * scale)
            margin = int(24 * scale)
            if not self._js(f"overlayToast({json.dumps(title)}, {json.dumps(text)})", PAGE_WAIT):
                return
            _tool_window(panel, no_activate=True)
            _user.SetWindowPos(panel, _HWND_TOPMOST, x + w - tw - margin, y + margin, tw, th, _SWP_NOACTIVATE)
            _user.ShowWindow(panel, _SW_SHOWNOACTIVATE)  # (shown by SetWindowPos, WebView2 doesn't know and draws nothing)
            until = self._toast_until = time.time() + TOAST_FOR
        time.sleep(TOAST_FOR)
        with self._lock:
            if self._toast_until == until and not self._open:
                _user.ShowWindow(panel, _SW_HIDE)
                _tool_window(panel)
                self._toast_until = 0
