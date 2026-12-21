"""Windows ending the session: shutting down, restarting or signing out.

Windows asks every window first, hidden ones too, and one that says no holds the shutdown up. Junction's windows say no
to being closed (the main one goes to the tray, the overlay hides), so they have to know when it's Windows asking.
"""
import ctypes
import traceback

SHUTDOWN = "WindowsShutDown"
TASK_MANAGER = "TaskManagerClosing"  # also any other program that asks the window to close


def shutting_down():
    """Windows is ending the session right now."""
    return bool(ctypes.windll.user32.GetSystemMetrics(0x2000))  # SM_SHUTTINGDOWN


class Watch:
    """`now` is True while this window is asked to close for one of `reasons`. `on_end()` runs then: at a shutdown the
    window closes only when Windows goes ahead, so one that's called off must change nothing."""

    def __init__(self, on_end=None, reasons=(SHUTDOWN,)):
        self.now, self._on_end, self._reasons = False, on_end, reasons

    def _ending(self, args):
        try:
            return str(args.CloseReason) in self._reasons
        except Exception:  # noqa: BLE001 - no reason given: an ordinary close
            return False

    def attach(self, form):
        """`form`: the window's Windows Forms form, once pywebview has made it."""
        form.Closing += self._asked         # comes before FormClosing, which pywebview listens to
        form.FormClosing += self._answer    # and this after pywebview's answer

    def _asked(self, sender, args):
        self.now = self._ending(args)

    def _answer(self, sender, args):
        try:
            if self._ending(args):
                args.Cancel = False
                if self._on_end:
                    self._on_end()
        except Exception:  # noqa: BLE001
            traceback.print_exc()
        finally:
            self.now = False
