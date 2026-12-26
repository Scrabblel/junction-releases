r"""Starting Junction with Windows: a value under HKEY_CURRENT_USER\...\Run, for this Windows user only.

It starts Junction with --tray, which says it was started with Windows: the window then opens as usual, or stays in
the tray when "Start in the tray" is on.
"""
import os
import sys
import winreg

RUN = r"Software\Microsoft\Windows\CurrentVersion\Run"
NAME = "Junction"
# Task Manager's and Windows Settings' own switch for it: the value stays under Run, and this says it's off.
APPROVED = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"


def command():
    if getattr(sys, "frozen", False):
        return f'"{sys.executable}" --tray'
    pythonw = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    if not os.path.isfile(pythonw):
        pythonw = sys.executable
    script = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "Junction.pyw")
    return f'"{pythonw}" "{script}" --tray'


def enabled():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN) as k:
            winreg.QueryValueEx(k, NAME)
    except OSError:
        return False
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, APPROVED) as k:
            state = winreg.QueryValueEx(k, NAME)[0]
        return not (isinstance(state, bytes) and state and state[0] & 1)  # an odd first byte: switched off there
    except OSError:
        return True


def set_enabled(on):
    try:  # Windows' own "off" would win from the value below
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, APPROVED, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, NAME)
    except OSError:
        pass
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN, 0, winreg.KEY_SET_VALUE) as k:
        if on:
            winreg.SetValueEx(k, NAME, 0, winreg.REG_SZ, command())
        else:
            try:
                winreg.DeleteValue(k, NAME)
            except FileNotFoundError:
                pass
