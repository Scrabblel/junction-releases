"""Controller input for the desktop app, read straight from Windows (XInput).

The page inside the app window can't always see controllers itself, so this reads them and
hands the page simple button names: up, down, left, right, a, b, x, y, lb, rb, lt, rt, and menu (the ☰ Start button).
Buttons only reach Junction while its window is in front, so a game you're playing never
moves Junction around in the background. Holding a direction repeats it, like a console menu.
The one exception is the Xbox button (Guide), which brings Junction to the front from anywhere, as in Steam
(Preferences can turn that off).

Xbox controllers (and anything Steam Input or DS4Windows presents as one) work this way.
"""
import ctypes
import os
import time
import traceback
from ctypes import wintypes

BUTTONS = {0x0001: "up", 0x0002: "down", 0x0004: "left", 0x0008: "right",
           0x0010: "menu", 0x0100: "lb", 0x0200: "rb", 0x1000: "a", 0x2000: "b", 0x4000: "x", 0x8000: "y"}
STICK = 0.6 * 32767      # how far the left stick must move to count as a direction
TRIGGER = 128            # of 255
REPEAT_AFTER, REPEAT_EVERY = 0.40, 0.11  # seconds, for held directions
DIRECTIONS = {"up", "down", "left", "right"}
GUIDE = 0x0400           # the Xbox button: only XInputGetStateEx (ordinal 100) reports it


class _Gamepad(ctypes.Structure):
    _fields_ = [("wButtons", wintypes.WORD), ("bLeftTrigger", ctypes.c_ubyte), ("bRightTrigger", ctypes.c_ubyte),
                ("sThumbLX", ctypes.c_short), ("sThumbLY", ctypes.c_short),
                ("sThumbRX", ctypes.c_short), ("sThumbRY", ctypes.c_short)]


class _State(ctypes.Structure):
    _fields_ = [("dwPacketNumber", wintypes.DWORD), ("Gamepad", _Gamepad)]


def _xinput():
    for name in ("xinput1_4", "xinput1_3", "xinput9_1_0"):
        try:
            return ctypes.WinDLL(name)
        except OSError:
            continue
    return None


class _Battery(ctypes.Structure):
    _fields_ = [("BatteryType", ctypes.c_ubyte), ("BatteryLevel", ctypes.c_ubyte)]


def batteries():
    """Each connected controller's battery: [{"wired": bool, "level": 0 (empty) to 3 (full), or None}]."""
    xi = _xinput()
    if not xi:
        return []
    try:
        info = xi.XInputGetBatteryInformation  # only xinput1_4 (Windows 8 and later) has it
    except AttributeError:
        info = None
    out, state = [], _State()
    for i in range(4):
        if xi.XInputGetState(i, ctypes.byref(state)) != 0:
            continue
        b = _Battery()
        if not info or info(i, 0, ctypes.byref(b)) != 0:  # 0: the controller itself (not a headset)
            out.append({"wired": False, "level": None})
            continue
        # BatteryType: 0 disconnected, 1 wired, 2 alkaline, 3 rechargeable, 0xFF unknown
        out.append({"wired": b.BatteryType == 1, "level": None if b.BatteryType in (0, 1, 0xFF) else int(b.BatteryLevel)})
    return out


def _in_front():
    """Is one of this program's windows the one in front?"""
    user32 = ctypes.windll.user32
    hwnd = user32.GetForegroundWindow()
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value == os.getpid()


def _held(g):
    keys = {name for bit, name in BUTTONS.items() if g.wButtons & bit}
    if g.sThumbLY > STICK:
        keys.add("up")
    if g.sThumbLY < -STICK:
        keys.add("down")
    if g.sThumbLX < -STICK:
        keys.add("left")
    if g.sThumbLX > STICK:
        keys.add("right")
    if g.bLeftTrigger > TRIGGER:
        keys.add("lt")
    if g.bRightTrigger > TRIGGER:
        keys.add("rt")
    return keys


def run(on_press, on_connected, on_guide=None, rate=60):
    """Poll controllers forever: on_press(name) for each press, on_connected(bool) when that changes, on_guide()
    when the Xbox button is pressed (also while another program is in front)."""
    xi = _xinput()
    if not xi:
        return
    try:
        get = xi[100]  # XInputGetStateEx: the same, plus the Xbox button
    except (AttributeError, OSError):
        get = xi.XInputGetState
    get.argtypes = [wintypes.DWORD, ctypes.POINTER(_State)]
    get.restype = wintypes.DWORD
    state = _State()
    connected, last_search = set(), 0.0
    prev, since, last_sent = set(), {}, {}
    was_connected = False
    while True:
        time.sleep(1 / rate if connected else 0.5)  # nothing to read: only look for one now and then
        now = time.monotonic()
        # Asking an empty slot is slow, so look for new controllers only every two seconds.
        slots = list(connected)
        if now - last_search > 2:
            slots, last_search = range(4), now
        held = set()
        for i in slots:
            if get(i, ctypes.byref(state)) == 0:
                connected.add(i)
                held |= _held(state.Gamepad)
                if state.Gamepad.wButtons & GUIDE:
                    held.add("guide")
            else:
                connected.discard(i)
        if bool(connected) != was_connected:
            was_connected = bool(connected)
            on_connected(was_connected)
        if "guide" in held and "guide" not in prev and on_guide:
            try:
                on_guide()
            except Exception:  # noqa: BLE001 - the controller goes on working
                traceback.print_exc()
        if not _in_front():
            prev, since = held, {}
            continue
        for k in held - {"guide"}:
            if k not in prev:
                since[k], last_sent[k] = now, now
                on_press(k)
            elif k in DIRECTIONS and now - since.get(k, now) > REPEAT_AFTER and now - last_sent.get(k, 0) > REPEAT_EVERY:
                last_sent[k] = now
                on_press(k)
        for k in prev - held:
            since.pop(k, None)
        prev = held
