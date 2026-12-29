"""Signing in to Ubisoft, so Junction can show the play time Ubisoft counts, up to date, and your achievements.

Ubisoft Connect keeps a copy of each game's stats on the PC, but it only refreshes that copy when you open the
game's stats in Ubisoft Connect, so it can be a year old. Signed in, Junction asks Ubisoft for the same
"Time Played" directly.

The sign-in is Ubisoft's own page in a small Junction window, the one Ubisoft Connect's website uses. When it's
done, the page keeps a "remember me" ticket; Junction takes that and keeps it (encrypted, see signins.py), never
the password, and swaps it for a short-lived ticket when it needs one. This is how the GOG Galaxy Ubisoft plugin
signs in. Ubisoft doesn't offer this as an official API, so it can stop working.
"""
import datetime
import json
import logging
import re
import threading
import time
import urllib.error
import urllib.request

from . import art, owned_local, signins

APP_ID = "b8fde481-327d-4031-85ce-7c10a202a700"     # Ubisoft Connect's website, as the GOG Galaxy plugin uses it
GENOME_ID = "fbd6791c-a6c6-4206-a75e-77234080b87b"
LOGIN_URL = (f"https://connect.ubisoft.com/login?appId={APP_ID}&genomeId={GENOME_ID}&lang=en-US"
             "&nextUrl=https:%2F%2Fconnect.ubisoft.com%2Fready")
READY_URL = "https://connect.ubisoft.com/ready"
SESSIONS_URL = "https://public-ubiservices.ubi.com/v3/profiles/sessions"
STATS_URL = "https://public-ubiservices.ubi.com/v1/profiles/{}/statscard?spaceId={}"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
SIGN_IN_WAIT = 15 * 60   # seconds the sign-in window stays open
# What Ubisoft's page keeps once you're signed in (read from the sign-in window only).
READ_STORAGE = "JSON.stringify([localStorage.getItem('PRODloginData'), localStorage.getItem('PRODrememberMe')])"
# Ubisoft hands out a new "remember me" ticket each time one is used, and the old one stops working: so one use at a
# time, and the new one is always kept.
_lock = threading.Lock()
log = logging.getLogger("junction")
FORGET_STORAGE = ("['PRODloginData', 'PRODrememberMe', 'PRODlastProfile'].forEach(k => localStorage.removeItem(k));"
                  " sessionStorage.clear(); 1")


class SignInError(Exception):
    pass


def _request(method, url, headers, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Ubi-AppId": APP_ID, "User-Agent": UA, "Accept": "application/json", "Content-Type": "application/json",
        "Origin": "https://connect.ubisoft.com", "Referer": "https://connect.ubisoft.com/", **headers})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 401 and headers.get("Authorization", "").startswith("Ubi_v1"):
            _tickets.clear()  # this ticket ran out early: the next ask gets a new one
        raise


def _said(answer):
    """Ubisoft's own words in an error answer ({"errorCode", "message"}, or GraphQL's {"errors": [{"message"}]})."""
    if not isinstance(answer, dict):
        return ""
    errors = answer.get("errors")
    if isinstance(errors, list) and errors and isinstance(errors[0], dict):
        answer = errors[0]
    parts = [str(answer[k]) for k in ("errorCode", "message") if answer.get(k) not in (None, "")]
    return " ".join(parts)


def _why(e):
    """A short reason for the log: "HTTP 400: 1100 Invalid query" or "URLError: timed out". Never a ticket."""
    if isinstance(e, urllib.error.HTTPError):
        try:
            said = _said(json.loads(e.read(4096) or b"null"))
        except (OSError, ValueError):
            said = ""
        why = f"HTTP {e.code}" + (f": {said}" if said else "")
    else:
        why = f"{type(e).__name__}: {getattr(e, 'reason', None) or e}"
    return re.sub(r"[\w\-.=+/]{40,}", "…", why)[:200]


def _session(remember, app_id=APP_ID):
    """A fresh ticket from the "remember me" ticket: {ticket, sessionId, userId, rememberMeTicket?, ...}. `app_id`:
    which Ubisoft app the ticket is for (one "remember me" ticket works for both the website and the Connect app)."""
    try:
        return _request("POST", SESSIONS_URL, {"Authorization": f"rm_v1 t={remember}", "Ubi-AppId": app_id},
                        {"rememberMe": True})
    except urllib.error.HTTPError as e:
        # Only 400/401 means Ubisoft refused the sign-in. Anything else (a rate limit, a proxy, a timeout, a bad
        # moment on their side) is "try again later" and must never make someone sign in again.
        if e.code not in (400, 401):
            raise
        raise SignInError(f"Ubisoft said no (HTTP {e.code}).") from None


def login_from_storage(text):
    """{remember, user, name, done} from what Ubisoft's page keeps while you sign in, or None (nothing yet).
    `done`: the sign-in is finished (also a code sent by email, if Ubisoft asked for one) with "Remember me"."""
    try:
        login, remember = [json.loads(p) if p else None for p in json.loads(text or "null") or [None, None]]
    except (ValueError, TypeError):
        return None
    login = login if isinstance(login, dict) else {}
    remember = remember if isinstance(remember, dict) else {}
    if not login.get("ticket") or not login.get("userId"):
        return None
    return {"remember": remember.get("rememberMeTicket") or login.get("rememberMeTicket"), "user": login["userId"],
            "name": login.get("nameOnPlatform") or "Ubisoft account", "done": bool(remember.get("rememberMeTicket"))}


def _keep(remember, user, name):
    _tickets.clear()
    signins.put("ubisoft", {"refresh": remember, "user": user, "name": name})


def sign_in(open_window):
    """Show Ubisoft's sign-in page in a Junction window and wait for the person to sign in there.
    `open_window(title, url)` returns a pywebview window. Returns the display name; raises SignInError."""
    win = open_window("Sign in to Ubisoft", LOGIN_URL)
    closed = []
    win.events.closed += lambda: closed.append(1)
    t0 = time.time()
    forgot, last, rereads = False, None, 0

    def finish(login):
        if not login["remember"]:
            raise SignInError("Tick “Remember me” on Ubisoft’s sign-in page, so Junction can stay signed in.")
        with _lock:
            s = _session(login["remember"])  # check it works; it also gives the ticket to keep from now on
            _keep(s.get("rememberMeTicket") or login["remember"], login["user"], login["name"])
        return login["name"]

    try:
        while not closed and time.time() - t0 < SIGN_IN_WAIT:
            time.sleep(0.3)
            try:
                url = win.get_current_url() or ""
            except Exception:  # noqa: BLE001 - the window is still loading or just closed
                continue
            if url.startswith("https://connect.ubisoft.com/") and not url.startswith(READY_URL):
                try:
                    if not forgot:
                        # A sign-in from before (Ubisoft's page remembers one) would be taken as is: so that Ubisoft
                        # asks who you are, it's forgotten once, and the sign-in page is shown fresh.
                        win.evaluate_js(FORGET_STORAGE)
                        forgot = True
                        win.load_url(LOGIN_URL)
                        continue
                    login = login_from_storage(win.evaluate_js(READ_STORAGE))
                except Exception:  # noqa: BLE001 - the page is still loading
                    continue
                last = login or last
                if login and login["done"]:
                    return finish(login)
            elif forgot and url.startswith(READY_URL):
                # Signed in, Ubisoft sends the window to a page that doesn't exist (any more), where its saved
                # sign-in can't be read. Use what was read on the way, or read it on the sign-in page.
                if last:
                    return finish(last)
                if rereads < 3:
                    rereads += 1
                    win.load_url(LOGIN_URL)
        raise SignInError("The sign-in window was closed before you signed in.")
    finally:
        if not closed:
            try:
                win.destroy()
            except Exception:  # noqa: BLE001
                pass


TICKET_FOR = 3600     # seconds a ticket is used again (Ubisoft's work for about three hours)
ASKED_TOO_MUCH = 300  # seconds no new ticket is asked after Ubisoft's "too many requests"
_tickets = {}         # {(user, app id): (until, ticket, session id, user id)}
_no_tickets_until = 0


def _access(app_id=APP_ID):
    """(ticket, session id, user id) from the saved sign-in. Raises SignInError (and marks it) when it has run out.
    One ticket is used for an hour: Ubisoft soon answers "too many requests" to asking a new one each time."""
    global _no_tickets_until
    with _lock:
        saved = signins.get("ubisoft")
        if not saved or saved.get("expired"):
            raise SignInError("Not signed in to Ubisoft.")
        slot = (saved["user"], app_id)
        hit = _tickets.get(slot)
        if hit and time.time() < hit[0]:
            return hit[1:]
        if time.time() < _no_tickets_until:
            raise urllib.error.HTTPError(SESSIONS_URL, 429, "Too Many Requests (asking again later)", None, None)
        try:
            s = _session(saved["refresh"], app_id)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                _no_tickets_until = time.time() + ASKED_TOO_MUCH
            raise
        except SignInError:
            signins.put_if_same("ubisoft", saved["refresh"], dict(saved, expired=True))
            raise
        if s.get("rememberMeTicket") and s["rememberMeTicket"] != saved["refresh"]:
            # Only if you didn't sign out (or in again) while this was under way.
            signins.put_if_same("ubisoft", saved["refresh"], dict(saved, refresh=s["rememberMeTicket"]))
        got = s["ticket"], s.get("sessionId"), s.get("userId") or saved["user"]
        _tickets[slot] = (time.time() + TICKET_FOR, *got)
    return got


GRAPHQL_URL = "https://public-ubiservices.ubi.com/v1/profiles/me/uplay/graphql"
# Ubisoft's games list only answers the app id the Ubisoft Connect app (and the GOG Galaxy plugin) use now: the
# website's gets "clubgraphql is not currently available" since 2026. The sign-in stays the website's.
GAMES_APP_ID = "f68a4bb5-608a-4ff2-8123-be8ef797e0a6"
# The games on your Ubisoft account with their "space", as Ubisoft Connect asks for them.
OWNED_QUERY = ("query AllGames { viewer { id ownedGames: games(filterBy: {isOwned: true}) { totalCount nodes {"
               " id spaceId name viewer { meta { id ownedPlatformGroups { id name type } } } } } } }")
# Your play time (seconds) and when you last played, for these games, as the Ubisoft Connect app shows them.
TIMES_QUERY = ("query GetOwnedGames($spaceIds: [String!]) { games(spaceIds: $spaceIds) { id spaceId"
               " viewer { meta { id lastPlayedDate playTime } } } }")


def _owned_spaces(headers):
    """[(name, space id, on PC)] for the games on the Ubisoft account."""
    data = _request("POST", GRAPHQL_URL, headers, {"operationName": "AllGames", "variables": {"owned": True},
                                                   "query": OWNED_QUERY})
    if isinstance(data, dict) and data.get("errors") and not (data.get("data") or {}).get("viewer"):
        raise ValueError(f"Ubisoft answered: {_said(data) or 'an error'}")  # GraphQL errors come with HTTP 200
    nodes =((((data or {}).get("data") or {}).get("viewer") or {}).get("ownedGames") or {}).get("nodes") or []
    out = []
    for n in nodes:
        if not isinstance(n, dict) or not n.get("spaceId") or not n.get("name"):
            continue
        groups = (((n.get("viewer") or {}).get("meta") or {}).get("ownedPlatformGroups")) or []
        # Each group is a platform, or (as the GOG Galaxy plugin reads it) a list of them.
        kinds = [p.get("type") for g in groups for p in (g if isinstance(g, list) else [g]) if isinstance(p, dict)]
        out.append((n["name"], n["spaceId"], "PC" in kinds))
    return out


def _unix(text):
    """Ubisoft's "2024-05-05T17:27:58.4231478Z" as a unix time, or None."""
    try:
        return int(datetime.datetime.fromisoformat(str(text).replace("Z", "+00:00")).timestamp())
    except ValueError:
        return None


def _list_times(headers, spaces):
    """{space id: (seconds played or None, last played unix time or None)} from the games list, 50 games per ask.
    It has the play time of games whose stats Ubisoft keeps no "stat card" for, and when each was last played."""
    out = {}
    for i in range(0, len(spaces), 50):
        data = _request("POST", GRAPHQL_URL, headers, {"operationName": "GetOwnedGames",
                                                       "variables": {"spaceIds": spaces[i:i + 50]}, "query": TIMES_QUERY})
        if isinstance(data, dict) and data.get("errors") and not (data.get("data") or {}).get("games"):
            raise ValueError(f"Ubisoft answered: {_said(data) or 'an error'}")
        for g in ((data or {}).get("data") or {}).get("games") or []:
            meta = ((g or {}).get("viewer") or {}).get("meta") or {}
            if g.get("spaceId"):
                seconds = meta.get("playTime")
                out[g["spaceId"]] = (seconds if isinstance(seconds, (int, float)) and seconds > 0 else None,
                                     _unix(meta["lastPlayedDate"]) if meta.get("lastPlayedDate") else None)
    return out


def _match_spaces(names, owned):
    """{space id: [product ids]} for the games in `names` ({product id: name}) found by name in `owned`:
    the same name first, else the one owned game whose name contains it (or the other way around) and that isn't
    another of these games by its own name. A remaster and its original are two games (art.title_key)."""
    by_name = {}
    for name, space, pc in sorted(owned, key=lambda o: not o[2]):  # the PC game first, if a name is there twice
        by_name.setdefault(art.title_key(name), space)
    spaces, taken = {}, {art.title_key(name) for name in names.values()}
    plain = lambda key: key.removesuffix(" (remade)")  # noqa: E731
    for pid, name in names.items():
        n = plain(art.title_key(name))
        space = by_name.get(art.title_key(name))
        if not space and n:
            near = {s for o, s in by_name.items() if plain(o) and o not in taken and (n in plain(o) or plain(o) in n)}
            space = near.pop() if len(near) == 1 else None
        if space:
            spaces.setdefault(space, []).append(pid)
    return spaces


def _headers(ticket, session):
    return {"Authorization": f"Ubi_v1 t={ticket}", "Ubi-SessionId": session or "",
            "Ubi-RequestedPlatformType": "uplay", "Ubi-LocaleCode": "en-GB"}


def _spaces_for(wanted, games_list, what):
    """{space id: [product ids]} for `wanted` ({product id: name}): Ubisoft Connect's list on this PC says which space
    a game is, else the games on the account (asked with `games_list`, headers the games list answers) are matched by
    name. `what` starts the log line."""
    known = owned_local.ubisoft_spaces()
    spaces = {space: [p for p in pids if p in wanted] for space, pids in known.items()}
    spaces = {space: pids for space, pids in spaces.items() if pids}
    listed = {p for pids in spaces.values() for p in pids}
    missing = {p: name for p, name in wanted.items() if p not in listed}
    if missing:
        try:
            owned = _owned_spaces(games_list)
        except (OSError, ValueError, AttributeError) as e:
            owned = None
            log.warning("%s: your Ubisoft games couldn't be read from Ubisoft (%s)", what, _why(e))
        found = _match_spaces(missing, owned or [])
        for space, pids in found.items():
            spaces.setdefault(space, []).extend(pids)
        log.info("%s: %d of %d games not in Ubisoft Connect's list on this PC (%s); %d found on your Ubisoft account"
                 " by name (%s games on it)", what, len(missing), len(wanted),
                 f"{len(known)} games in it" if known else owned_local.ubisoft_where(empty="its game list has no games in it"),
                 sum(map(len, found.values())), "?" if owned is None else len(owned))
    return spaces


def playtime(games):
    """{Ubisoft product id: (minutes played or None, last played unix time)} as Ubisoft counts it now, for `games`
    ({product id: name}); {} when not signed in. A game's editions share one "space", and Ubisoft keeps its stats
    per space: Ubisoft Connect's list on this PC says which, else the games on the account are matched by name.
    The games list gives most play time in one go; a game's stat cards are asked for only when it has none there.
    One game that can't be read doesn't lose the others; the log says what happened, for the problem report."""
    if not signins.get("ubisoft"):
        return {}
    wanted = {str(p): name for p, name in games.items()}
    ticket, session, user = _access()
    headers = _headers(ticket, session)
    games_list = dict(headers, **{"Ubi-AppId": GAMES_APP_ID})
    spaces = _spaces_for(wanted, games_list, "Ubisoft play time")
    if not spaces:
        return {}
    try:
        listed_times = _list_times(games_list, list(spaces))
    except (OSError, ValueError, AttributeError) as e:  # the stat cards below still give what they have
        listed_times = {}
        log.warning("Ubisoft play time: your Ubisoft games list couldn't be read (%s)", _why(e))
    out, none, failed, from_list = {}, 0, {}, 0
    for space, pids in spaces.items():
        seconds, last = listed_times.get(space, (None, None))
        if seconds:
            from_list += 1
            for pid in pids:
                out[pid] = (round(seconds / 60), last)
            continue
        if last:  # played, but without a time in the list: the stat cards may have it; if not, at least when
            for pid in pids:
                out[pid] = (None, last)
        try:
            cards = _request("GET", STATS_URL.format(user, space), headers).get("Statscards") or []
        except urllib.error.HTTPError as e:
            if e.code in (404, 412):  # no stats for this game (never played, or it keeps none)
                none += 1
                continue
            failed[f"HTTP {e.code}"] = failed.get(f"HTTP {e.code}", 0) + 1
            if e.code in (401, 403) and not out:
                break  # the ticket isn't accepted: the other games won't be either
            continue
        except (OSError, ValueError, AttributeError) as e:  # a timeout, or an answer that isn't the usual JSON
            failed[type(e).__name__] = failed.get(type(e).__name__, 0) + 1
            continue
        got = owned_local.ubisoft_time(cards)
        if got:
            for pid in pids:
                out[pid] = (round(got[0] / 60), max(got[1] or 0, last or 0) or None)
        else:
            none += 1
    timed = len({s for s, pids in spaces.items() if any((out.get(p) or (None,))[0] for p in pids)})
    log.info("Ubisoft play time: %d of %d games (%d from your games list)%s%s", timed, len(spaces), from_list,
             f", {none} without play time" if none else "",
             f", failed: {', '.join(f'{k} ×{n}' for k, n in failed.items())}" if failed else "")
    if failed and not timed:
        raise OSError(f"Ubisoft didn't give any play time ({', '.join(failed)})")
    return out


# ---------- achievements ----------
# Ubisoft only shows them to a ticket for the Ubisoft Connect app: a website ticket gets "401 Unauthorized from
# entitlement.api". The same "remember me" ticket makes either. Ubisoft gives no rarity and no hidden ones.

ACHIEVEMENTS_QUERY = ("query GetAchievements($spaceIds: [String!]) { games(spaceIds: $spaceIds) { spaceId achievements {"
                      " totalCount nodes { id title description icon viewer { meta { isCompleted completionDate } } } } } }")


def _achievements(games):
    """{product id: [(name, description, icon, unlock unix time or 0)], or None when Ubisoft didn't answer for it}
    for `games` ({product id: name}); games without achievements are left out. {} when not signed in."""
    if not signins.get("ubisoft"):
        return {}
    wanted = {str(p): name for p, name in games.items()}
    headers = dict(_headers(*_access(GAMES_APP_ID)[:2]), **{"Ubi-AppId": GAMES_APP_ID})
    spaces = _spaces_for(wanted, headers, "Ubisoft achievements")
    out, order = {}, list(spaces)
    for i in range(0, len(order), 50):
        part = order[i:i + 50]
        try:
            data = _request("POST", GRAPHQL_URL, headers, {"operationName": "GetAchievements",
                                                           "variables": {"spaceIds": part}, "query": ACHIEVEMENTS_QUERY})
            if isinstance(data, dict) and data.get("errors") and not (data.get("data") or {}).get("games"):
                raise ValueError(f"Ubisoft answered: {_said(data) or 'an error'}")
        except (OSError, ValueError, AttributeError) as e:
            log.warning("Ubisoft achievements: %d games couldn't be read (%s)", len(part), _why(e))
            for space in part:
                for pid in spaces[space]:
                    out[pid] = None
            continue
        for g in ((data or {}).get("data") or {}).get("games") or []:
            nodes = (((g or {}).get("achievements") or {}).get("nodes")) or []
            items = []
            for n in nodes:
                if not isinstance(n, dict) or not n.get("title"):
                    continue
                meta = (n.get("viewer") or {}).get("meta") or {}
                at = 0
                if meta.get("isCompleted"):
                    at = (_unix(meta["completionDate"]) if meta.get("completionDate") else None) or 1  # 1: date unknown
                items.append((n["title"], n.get("description") or "", n.get("icon") or None, at))
            for pid in spaces.get((g or {}).get("spaceId"), ()) if items else ():
                out[pid] = items
    return out


def achievement_counts(games):
    """{product id: [unlocked, total], or None when Ubisoft didn't answer for that game}, like _achievements."""
    return {p: v and [sum(1 for *_, at in v if at), len(v)] for p, v in _achievements(games).items()}


def achievement_list(product, name):
    """One game's achievements in the page's format, under "ubisoft" as whose they are; None without any."""
    v = _achievements({product: name}).get(str(product))
    if not v:
        return None
    # [name, description, hidden, % of players, sheet, slot, icon, grey icon]: Ubisoft has no rarity or grey icons.
    return {"list": [[n, d, 0, None, -1, -1, icon, None] for n, d, icon, _ in v], "who": {"ubisoft": [at for *_, at in v]}}


def sign_out():
    _tickets.clear()
    signins.put("ubisoft", None)
