"""Running a script in one of Junction's windows, without getting stuck on a page that's gone.

pywebview's own evaluate_js waits for the script's answer with no end: when the page crashes (or a stuck page is ended,
see app._recover_page) while a script waits, the thread that asked never carries on. The threads that ask here time
your games, scan the library and read the controller, so they don't wait, or only so long."""
import logging


def run(window, code, wait=None):
    """Run `code` in the window's page. Without `wait` it's only handed over, in order. With `wait` (seconds) this waits
    for the page to have run it: False when it didn't in that time. Not for the window's own thread."""
    if not window or not window.events.loaded.wait(15):
        return False
    from System import Action
    form, task = window.native, []
    if form is None or form.IsDisposed:
        return False

    def go():
        try:
            task.append(form.browser.webview.CoreWebView2.ExecuteScriptAsync(code))
        except Exception as e:  # noqa: BLE001 - on the window's own thread, where an error would stop Junction
            logging.getLogger("junction").info("The page didn't take a script: %s", type(e).__name__)
    if wait is None:
        form.BeginInvoke(Action(go))
        return True
    form.Invoke(Action(go))
    try:
        return bool(task) and bool(task[0].Wait(int(wait * 1000)))
    except Exception:  # noqa: BLE001 - the page went away while it ran
        return False
