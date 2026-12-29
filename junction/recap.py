"""Your year in games: what the year recap on the Stats page shows.

Achievements: the games you played this year (last played in it or later) and the ones you unlocked in it, with their
dates. Only games played since the year began can have achievements unlocked in it, so only their lists are read.

Hours: most launchers only keep a total over all years, so hours per year come from what has dates:
  - Steam: Steam Replay (Steam's Year in Review), per account: seconds per game per month. It works with a normal
    Steam Web API key. When Steam gives an account none (no key, or its Replay is private), Steam's own logs on this
    PC fill in: logs\\gameprocess_log.txt has every session, connection_log.txt who was signed in.
  - Everything else: the minutes per day Junction recorded while it timed the game (playtime.py).
"""
import bisect
import datetime
import json
import os
import re
import struct
import time
import urllib.parse
import zlib
from concurrent.futures import ThreadPoolExecutor

from . import config, playtime


def year_bounds(year):
    start = datetime.datetime(year, 1, 1).timestamp()
    return start, datetime.datetime(year + 1, 1, 1).timestamp()


def source_of(g):
    """Where a game's achievement list comes from (the page's achSource): Steam by app id, others by their own id."""
    return str(g.get("steamAppId")) if g["launcher"] == "steam" and g.get("steamAppId") else g["id"]


def review(games, achievements_for, year):
    """{"year", "unlocked", "months": [12 counts], "byMonth": {game id: [12 counts]}, "games": {game id: count},
    "rarest": [...], "perfect": [...], "firsts": [each game's first unlock], "looked", "answered": how many lists were
    asked for and came in}. More of the rarest than fit, and per game: the page leaves out the games you hide.
    `achievements_for(source)` gives a list in the page's format (Api.get_achievements)."""
    start, end = year_bounds(year)
    # Played in that year or after it: a game played last year and again this January still unlocked things last year.
    played = [g for g in games if start <= (g.get("lastPlayed") or 0) and g.get("achievements")]
    by_source = {}
    for g in played:
        by_source.setdefault(source_of(g), g)
    with ThreadPoolExecutor(6) as pool:
        lists = dict(zip(by_source, pool.map(achievements_for, by_source)))
    months, by_month, per_game, unlocks, perfect = [0] * 12, {}, {}, [], []
    for src, data in lists.items():
        g = by_source[src]
        rows, who = (data or {}).get("list") or [], (data or {}).get("who") or {}
        if not rows or not who:
            continue
        got_all, latest = True, 0
        for i, row in enumerate(rows):
            # Unlocked on any of your accounts: the earliest unlock counts (a time of 1 means "unlocked, date unknown").
            times = [t[i] for t in who.values() if i < len(t) and t[i]]
            if not times:
                got_all = False
                continue
            dated = [t for t in times if t > 1]
            when = min(dated) if dated else 0
            latest = max(latest, max(times))
            if not (start <= when < end):
                continue
            month = datetime.datetime.fromtimestamp(when).month - 1
            months[month] += 1
            by_month.setdefault(g["id"], [0] * 12)[month] += 1
            per_game[g["id"]] = per_game.get(g["id"], 0) + 1
            pct = row[3] if len(row) > 3 else None
            unlocks.append({"game": g["id"], "name": row[0], "desc": row[1] if not (len(row) > 2 and row[2]) else "",
                            "pct": pct, "at": when, "icon": row[6] if len(row) > 6 else None})
        if got_all and start <= latest < end:
            perfect.append({"game": g["id"], "at": latest})
    rated = sorted((u for u in unlocks if u["pct"]), key=lambda u: u["pct"])
    unlocks.sort(key=lambda u: u["at"])
    firsts = {}
    for u in unlocks:
        firsts.setdefault(u["game"], u)
    return {"year": year, "unlocked": len(unlocks), "months": months, "byMonth": by_month, "games": per_game,
            "rarest": rated[:60], "perfect": sorted(perfect, key=lambda p: p["at"]), "firsts": list(firsts.values()),
            "looked": len(by_source), "answered": sum(1 for d in lists.values() if not (d or {}).get("noAnswer"))}


# ---------- hours played in a year ----------

STEAMID64_BASE = 76561197960265728


def replay(key, steamid, year):
    """Steam Replay for one account and year: {"apps": {app id: [12 months of minutes]}, "new": [app ids first played
    that year], "streak": {"days", "start": "YYYY-MM-DD", "apps": [...]} or None}, or None when Steam has nothing to
    give (a private Replay, no play that year, a wrong key). Kept in the cache: past years don't change, and this
    year's is for when Steam doesn't answer (then with "at": when Steam gave it). A year only counts as past two weeks into the next one: Replay runs behind,
    so until then its last week of December isn't in it yet."""
    final = time.time() > year_bounds(year)[1] + 2 * REPLAY_LAG
    whole, so_far = (os.path.join(config.CACHE_DIR, f"replay-{steamid}-{year}{end}.json") for end in ("", "-so-far"))

    def kept_in(path):
        try:
            with open(path, encoding="utf-8") as f:
                return _replay_answer(json.load(f))
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return None
    if final and (done := kept_in(whole)):
        return done
    from .art import get_json
    url = "https://api.steampowered.com/ISaleFeatureService/GetUserYearInReview/v1/?" + urllib.parse.urlencode(
        {"key": key, "steamid": steamid, "year": year})
    try:
        stats = (get_json(url, timeout=20).get("response") or {}).get("stats") or {}
    except config.NET_ERRORS:
        old = kept_in(so_far)
        if old and not old.get("at"):
            old["at"] = os.path.getmtime(so_far)
        return old
    out, pt = {}, stats.get("playtime_stats") or {}
    for m in pt.get("months") or []:
        first = datetime.datetime.fromtimestamp(m.get("rtime_month") or 0, datetime.timezone.utc)  # midnight UTC
        if first.year != year:
            continue
        month = first.month - 1
        for app in m.get("appid") or []:
            secs = (app.get("stats") or {}).get("total_playtime_seconds") or 0
            if secs > 0:
                out.setdefault(int(app["appid"]), [0.0] * 12)[month] += secs / 60
    if not out:
        return None
    streak = pt.get("playtime_streak") or {}
    summary = pt.get("game_summary") or []
    kept = {"apps": out, "new": [int(g["appid"]) for g in summary if g.get("new_this_year")],
            "old": [int(g["appid"]) for g in summary if g.get("appid") and not g.get("new_this_year")],
            "streak": {"days": streak["longest_consecutive_days"],
                       "start": datetime.datetime.fromtimestamp(streak.get("rtime_start") or 0, datetime.timezone.utc).strftime("%Y-%m-%d"),
                       "apps": [int(a["appid"]) for a in streak.get("streak_games") or [] if a.get("appid")]}
            if streak.get("longest_consecutive_days") and streak.get("rtime_start") else None,
            "totals": _replay_totals(pt), **({} if final else {"at": int(time.time())})}
    try:
        os.makedirs(config.CACHE_DIR, exist_ok=True)
        with open(whole if final else so_far, "w", encoding="utf-8") as f:
            json.dump(kept, f)
    except OSError:
        pass
    return dict(_replay_answer(kept), at=None)  # as it is now


def _replay_totals(pt):
    """How much, in how many sessions, and how much of it with a controller or on a Steam Deck, from Replay."""
    t = pt.get("total_stats") or {}
    ranks = ((pt.get("game_rankings") or {}).get("controller_ranking") or {}).get("rankings") or []
    return {"seconds": t.get("total_playtime_seconds") or 0, "sessions": t.get("total_sessions") or 0,
            "controller": (t.get("controller_playtime_percentagex100") or 0) / 100, "deck": (t.get("deck_playtime_percentagex100") or 0) / 100,
            "controllerApps": [int(r["appid"]) for r in ranks if r.get("appid")]}


def _replay_answer(kept):
    """Replay as kept in the cache (JSON: text keys), back in replay()'s form. The first format had only the apps."""
    apps = kept["apps"] if "apps" in kept else kept
    return {"apps": {int(a): m for a, m in apps.items()}, "new": kept.get("new") or [], "old": kept.get("old") or [],
            "streak": kept.get("streak"), "totals": kept.get("totals"), "at": kept.get("at")}


_STAMP = re.compile(r"^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\] (.*)$")
_STARTS = re.compile(r"^AppID (\d+) adding PID (\d+) as a tracked process")
_ENDS = re.compile(r"^AppID (\d+) no longer tracking PID (\d+)")
_SIGNED_IN = re.compile(r"^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\] \[[^\]]*\] \[U:1:(\d+)\]", re.M)
LONGEST = 24 * 3600  # a session whose end the log missed counts a day at most


def _read_logs(folder, names):
    text = ""
    for name in names:  # oldest first
        try:
            with open(os.path.join(folder, name), encoding="utf-8", errors="replace") as f:
                text += f.read() + "\n"
        except OSError:
            pass
    return text


def steam_log(account_ids, first, last, sessions=None):
    """{app id: {"YYYY-MM-DD": minutes}} from Steam's logs on this PC, between two times (seconds), for the sessions
    played while one of these accounts (Steam's short account ids) was signed in. None when there are no logs. The
    logs only go back a while (months), and only know this PC. Each session also goes in `sessions` (a list), as
    (app id, start, end), when one is given."""
    from .launchers import _steam_root
    root = _steam_root()
    folder = os.path.join(root or "", "logs")
    if not root or not os.path.isfile(os.path.join(folder, "gameprocess_log.txt")):
        return None
    when = lambda stamp: time.mktime(time.strptime(stamp, "%Y-%m-%d %H:%M:%S"))  # the logs use local time
    signed = sorted((when(m.group(1)), int(m.group(2)))
                    for m in _SIGNED_IN.finditer(_read_logs(folder, ("connection_log.previous.txt", "connection_log.txt")))
                    if m.group(2) != "0")
    at = [s[0] for s in signed]

    def whose(ts):
        i = bisect.bisect_right(at, ts) - 1
        return signed[i][1] if i >= 0 else None

    out, running, since = {}, {}, {}

    def close(app, ts):
        began = since.pop(app, None)
        running.pop(app, None)
        if began is None or ts <= began or whose(began) not in account_ids:
            return
        t, stop = max(began, first), min(ts, began + LONGEST, last)
        if sessions is not None and stop > t:
            sessions.append((app, t, stop))
        for d, m in _days_of([(app, t, stop)]).get(app, {}).items():
            days = out.setdefault(app, {})
            days[d] = days.get(d, 0) + m

    end_of_log = None
    for line in _read_logs(folder, ("gameprocess_log.previous.txt", "gameprocess_log.txt")).splitlines():
        m = _STAMP.match(line.strip())
        if not m:
            continue
        ts, what = when(m.group(1)), m.group(2)
        end_of_log = ts
        if what.startswith("Client version"):  # Steam started again: what still ran ended before
            for app in list(since):
                close(app, ts)
        elif (s := _STARTS.match(what)):
            app = int(s.group(1))
            if not running.get(app):
                since[app] = ts
            running.setdefault(app, set()).add(s.group(2))
        elif (s := _ENDS.match(what)):
            app = int(s.group(1))
            running.get(app, set()).discard(s.group(2))
            if not running.get(app):
                close(app, ts)
    for app in list(since):  # still running when the log was last written (or now)
        close(app, max(end_of_log or 0, min(time.time(), last)))
    return out


# Steam Replay runs up to about a week behind.
REPLAY_LAG = 7 * 86400


def _next_month(d):
    """When the month after this day begins (seconds)."""
    return datetime.datetime(d.year + d.month // 12, d.month % 12 + 1, 1).timestamp()


def _trimmed(sessions, replay_months, replay_at=None):
    """The sessions from Steam's logs, put right with Steam Replay. The logs sometimes keep a game running long after
    it was closed (hours, with the PC asleep): when a game has well over the minutes Replay counted for that month, its
    long sessions are shortened until they fit. `replay_months` is {year: {app id: [12 months]}}; sessions of the
    last week stay as they are, because Replay may not have them yet. `replay_at`: {year: when Steam gave it}, for a
    Replay from before (Steam doesn't answer now)."""
    out, per, long, goes_on = [], {}, [], {}
    for app, a, b in sessions:
        length, before = b - a, None
        while a < b:  # one that goes on into the next month is in both months' minutes: a part for each
            d = datetime.datetime.fromtimestamp(a)
            stop = min(b, _next_month(d))
            per.setdefault((app, d.year, d.month), []).append(len(out))
            if before is not None:
                goes_on[before] = len(out)
            before = len(out)
            out.append([app, a, stop])
            long.append(length >= 3 * 3600)
            a = stop
    whole = [s[2] for s in out]
    for (app, year, month), at in per.items():
        if year not in replay_months:
            continue
        recent_from = ((replay_at or {}).get(year) or time.time()) - REPLAY_LAG
        counted = (replay_months[year].get(app) or [0] * 12)[month - 1] * 60
        settled = [i for i in at if out[i][2] < recent_from]
        excess = sum(out[i][2] - out[i][1] for i in settled) - counted
        if excess < 3600:
            continue
        for i in sorted(settled, key=lambda i: out[i][1] - out[i][2]):
            length = out[i][2] - out[i][1]
            if excess <= 0:
                break
            if not long[i]:
                continue
            out[i][2] -= min(excess, length)
            excess -= length
    for i in sorted(goes_on, reverse=True):  # the parts in one again, when nothing went off in between
        nxt = goes_on[i]
        if out[i][2] == whole[i] and out[nxt][2] > out[nxt][1]:
            out[i][2], out[nxt][2] = out[nxt][2], out[nxt][1]
    return [tuple(s) for s in out if s[2] - s[1] >= 1]


def _days_of(sessions):
    """{app id: {"YYYY-MM-DD": minutes}} of sessions (app id, start, end), split at each midnight."""
    out = {}
    for app, t, stop in sessions:
        while t < stop:
            d = datetime.datetime.fromtimestamp(t)
            nxt = (datetime.datetime(d.year, d.month, d.day) + datetime.timedelta(days=1)).timestamp()
            days = out.setdefault(app, {})
            key = d.strftime("%Y-%m-%d")
            days[key] = days.get(key, 0) + (min(stop, nxt) - t) / 60
            t = min(stop, nxt)
    return out


def _by_month(days):
    months = [0.0] * 12
    for d, m in days.items():
        months[int(d[5:7]) - 1] += m
    return months


def _steam_ids(games):
    ids = {}
    for g in games:
        if g.get("launcher") == "steam" and str(g.get("steamAppId") or "").isdigit():
            ids.setdefault(int(g["steamAppId"]), g["id"])
    return ids


def _account_ids(accounts):
    return {int(a["steamId"]) - STEAMID64_BASE for a in accounts if str(a.get("steamId") or "").isdigit()}


def hours(games, year, settings=None):
    """Hours played in a year: {"minutes", "months": [12], "games": {game id: minutes}, "byMonth": {game id: [12]},
    "steam": "replay" | "log" | "both" | None, "since": first day Junction recorded or None, "fresh": [game ids new
    this year], "streak": _streak(), "replayApps": {app id: [12]} from Replay alone, or None unless it knew every
    account, "replayAt": when Steam gave that, when it wasn't just now}. All in minutes."""
    from .steam_owned import steam_accounts
    settings = settings if settings is not None else config.load_settings()
    steam_ids = _steam_ids(games)
    per_game = {}

    def add(game_id, months):
        mine = per_game.setdefault(game_id, [0.0] * 12)
        for i, m in enumerate(months):
            mine[i] += m

    # Steam: Replay for each account, with a key of its own or one borrowed from another account.
    accounts = steam_accounts(settings)
    keys = [a.get("apiKey") for a in accounts if a.get("apiKey")]
    asked = [(a, a.get("apiKey") or (keys[0] if keys else "")) for a in accounts]
    with ThreadPoolExecutor(4) as pool:
        answers = list(pool.map(lambda ak: replay(ak[1], ak[0]["steamId"], year) if ak[1] else None, asked))
    used, rest, fresh, old, covered, streaks, totals = set(), set(), set(), set(), set(), [], []
    by_replay = {}
    for (a, _), got in zip(asked, answers):
        if got:
            used.add("replay")
            for app, months in got["apps"].items():
                by_replay[app] = [a + b for a, b in zip(by_replay.get(app) or [0.0] * 12, months)]
                if app in steam_ids:
                    add(steam_ids[app], months)
                    covered.add(steam_ids[app])
            fresh |= {steam_ids[app] for app in got["new"] if app in steam_ids}
            old |= {steam_ids[app] for app in got["old"] if app in steam_ids}
            if got["streak"]:
                streaks.append(got["streak"])
            if got["totals"]:
                totals.append(got["totals"])
        elif str(a["steamId"]).isdigit():
            rest.add(int(a["steamId"]) - STEAMID64_BASE)
    # Replay runs behind: this month (and one that just ended) counts what Steam's logs saw since, when that's more.
    first, last = year_bounds(year)
    # (A Replay from before, with Steam not answering now, runs behind from when Steam gave it.)
    now = time.time()
    replay_at = min((got["at"] for got in answers if got and got.get("at")), default=None)
    known_to = (replay_at or now) - REPLAY_LAG
    if by_replay and known_to < last:
        seen = []
        try:
            steam_log(_account_ids(accounts) - rest, first, min(last, now + 60), seen)
        except OSError:
            seen = []
        month_now = datetime.date.fromtimestamp(known_to).month if known_to >= first else 1
        for app, days in _days_of(_trimmed(seen, {year: by_replay}, {year: replay_at})).items():
            if app not in steam_ids:
                continue
            log, mine = _by_month(days), by_replay.get(app) or [0.0] * 12
            more = [max(0.0, log[i] - mine[i]) if i >= month_now - 1 else 0.0 for i in range(12)]
            if sum(more) >= 1:
                add(steam_ids[app], more)
    if rest:  # no Replay for these accounts: what Steam's logs on this PC saw them play
        try:
            got = steam_log(rest, *year_bounds(year)) or {}
        except OSError:
            got = {}
        if got:
            used.add("log")
        for app, days in got.items():
            if app in steam_ids:
                add(steam_ids[app], _by_month(days))

    # Everything else: Junction's own records. Steam games' days it noted only count when Steam had nothing.
    since = None
    for game_id, months in playtime.year_months(year).items():
        if game_id.startswith("steam:") and used:
            continue
        add(game_id, months)
    days = [d for e in playtime.load().values() if isinstance(e, dict) for d in (*(e.get("days") or {}), *(e.get("seen") or {}))]
    since = min(days) if days else None

    per_game = {k: [round(m, 1) for m in v] for k, v in per_game.items() if sum(v) >= 1}
    months = [round(sum(v[i] for v in per_game.values()), 1) for i in range(12)]

    # New this year: Replay says so for Steam. For the rest, a game whose hours are (nearly) all from this year, if
    # what Junction timed of it started after Junction began timing (before that, Junction can't know).
    first_day = {gid: min(d) for gid, e in playtime.load().items() if isinstance(e, dict)
                 for d in [[*(e.get("days") or {}), *(e.get("seen") or {})]] if d}
    late = (datetime.date.fromisoformat(since) + datetime.timedelta(days=7)).isoformat() if since else None
    # New on one Steam account but played on another before isn't new; nor is a game with far more hours in all.
    fresh -= old
    for g in games:
        gid, total = g["id"], g.get("playtimeMinutes") or 0
        year_min = sum(per_game.get(gid) or [0])
        if gid in fresh and total > 1.5 * year_min + 60:
            fresh.discard(gid)
        if gid in covered or not year_min or total < 30 or year_min < 0.9 * total:
            continue
        if not playtime.counts(g) or (late and first_day.get(gid, "") >= late):
            fresh.add(gid)

    return {"minutes": round(sum(months)), "months": months, "games": {k: round(sum(v)) for k, v in per_game.items()},
            "byMonth": per_game, "steam": "both" if len(used) == 2 else next(iter(used), None), "since": since,
            "fresh": sorted(fresh & set(per_game)), "streak": _streak(year, streaks, accounts, steam_ids),
            "replayApps": by_replay if by_replay and not rest else None, "replayAt": replay_at,
            "replay": _sum_totals(totals, steam_ids)}


def _sum_totals(totals, steam_ids):
    """Replay's totals over the accounts: sessions, and the share with a controller (and on a Steam Deck) by time."""
    secs = sum(t["seconds"] for t in totals)
    if not secs:
        return None
    share = lambda k: round(sum(t[k] * t["seconds"] for t in totals) / secs, 1)
    apps = [steam_ids[a] for t in totals for a in t.get("controllerApps") or [] if a in steam_ids]
    return {"minutes": round(secs / 60), "sessions": sum(t["sessions"] for t in totals), "controller": share("controller"),
            "deck": share("deck"), "controllerGames": list(dict.fromkeys(apps))[:5]}


def _streak(year, replay_streaks, accounts, steam_ids):
    """The most days in a row with a game played: {"days", "start", "games": [ids, most played first]} or None. From
    the days Steam's logs on this PC, Junction's own records and Steam Replay's longest streaks know of."""
    start, end = year_bounds(year)
    days = {}  # "YYYY-MM-DD" -> {game id: minutes}

    def note(day, gid, m):
        if day[:4] == str(year):
            days.setdefault(day, {})
            days[day][gid] = days[day].get(gid, 0) + m

    try:
        log = steam_log(_account_ids(accounts), start, min(end, time.time() + 60)) or {}
    except OSError:
        log = {}
    for app, per_day in log.items():
        for d, m in per_day.items():
            if app in steam_ids and m >= 1:
                note(d, steam_ids[app], m)
    for gid, per_day in playtime.day_minutes(f"{year}-01-01", f"{year}-12-31").items():
        for d, m in per_day.items():
            if m >= 1:
                note(d, gid, m)
    for st in replay_streaks:
        first = datetime.date.fromisoformat(st["start"])
        apps = [steam_ids[a] for a in st["apps"] if a in steam_ids]
        for i in range(st["days"]):
            d = (first + datetime.timedelta(days=i)).isoformat()
            for gid in apps or [None]:
                note(d, gid, 0.001)  # played on the streak; how long, Replay doesn't say
    best, run = None, None
    for d in sorted(days):
        day = datetime.date.fromisoformat(d)
        run = (run[0], run[1] + 1) if run and run[0] + datetime.timedelta(days=run[1]) == day else (day, 1)
        if not best or run[1] > best[1]:
            best = run
    if not best or best[1] < 2:
        return None
    games = {}
    for i in range(best[1]):
        for gid, m in days[(best[0] + datetime.timedelta(days=i)).isoformat()].items():
            if gid:
                games[gid] = games.get(gid, 0) + m
    return {"days": best[1], "start": best[0].isoformat(), "games": sorted(games, key=lambda g: -games[g])[:6]}


def recent(games, days=62, settings=None, replay_months=None, replay_at=None):
    """Minutes per day over the last `days` days, per game: {"days": {game id: {"YYYY-MM-DD": minutes}}, "steam":
    "log" | None, "first": the first day with play, "runs": [[game id, start, end], ...] (each session)}. Steam's
    from its logs on this PC (every session, also ones started without Junction); everything else from what Junction
    recorded. Steam on another PC or a Steam Deck isn't in it. `replay_months` ({year: {app id: [12]}}) and `replay_at` put
    sessions right that the logs let run on (_trimmed)."""
    from .steam_owned import steam_accounts
    settings = settings if settings is not None else config.load_settings()
    today = datetime.date.today()
    first_day = today - datetime.timedelta(days=days - 1)
    first = datetime.datetime.combine(first_day, datetime.time()).timestamp()
    out = {}
    sessions = []
    try:
        log = steam_log(_account_ids(steam_accounts(settings)), first, time.time() + 60, sessions)
        if log is not None and replay_months:
            sessions = _trimmed(sessions, replay_months, replay_at)
            log = _days_of(sessions)
    except OSError:
        log = None
    steam_ids = _steam_ids(games)
    for app, per_day in (log or {}).items():
        if app in steam_ids:
            mine = out.setdefault(steam_ids[app], {})
            for d, m in per_day.items():
                mine[d] = mine.get(d, 0) + m
    for game_id, per_day in playtime.day_minutes(first_day.isoformat(), today.isoformat()).items():
        if game_id.startswith("steam:") and log is not None:
            continue  # the log has these sessions already
        mine = out.setdefault(game_id, {})
        for d, m in per_day.items():
            mine[d] = mine.get(d, 0) + m
    # Each session (game id, start, end): Steam's from its logs, the rest as Junction saw them start and stop.
    runs = [[steam_ids[a], int(t0), int(t1)] for a, t0, t1 in sessions if a in steam_ids]
    for gid, spans in playtime.runs_since(first).items():
        if not (gid.startswith("steam:") and log is not None):
            runs += [[gid, a, b] for a, b in spans]
    days_out = {k: {d: round(m, 1) for d, m in v.items() if m >= 0.5} for k, v in out.items() if sum(v.values()) >= 0.5}
    # The first day anything was played: before it, only Steam Replay's months are known (no days).
    first_day_played = min((d for v in days_out.values() for d in v), default=None)
    return {"days": days_out, "steam": "log" if log is not None else None, "first": first_day_played,
            "runs": sorted(runs, key=lambda r: r[1])}


# ---------- a picture of the recap's card, saved as PNG ----------

def png(width, height, bgrx):
    """PNG bytes from 32-bit BGRX pixels, top row first (what GetDIBits gives with a negative height)."""
    raw = bytearray()
    stride = width * 4
    for y in range(height):
        row = bgrx[y * stride:(y + 1) * stride]
        raw.append(0)  # no filter
        line = bytearray(width * 3)
        line[0::3], line[1::3], line[2::3] = row[2::4], row[1::4], row[0::4]
        raw += line

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b""))


def capture(hwnd, left, top, width, height, path):
    """Save part of a window (left/top/width/height in pixels of its client area) as a PNG at `path`.
    PrintWindow with PW_RENDERFULLCONTENT draws the web view too, even with other windows on top of it."""
    import ctypes
    from ctypes import wintypes
    u32, g32 = ctypes.windll.user32, ctypes.windll.gdi32
    for f in (g32.CreateCompatibleDC, g32.CreateCompatibleBitmap, g32.SelectObject, u32.GetWindowDC):
        f.restype = ctypes.c_void_p
    g32.CreateCompatibleDC.argtypes = [ctypes.c_void_p]
    g32.CreateCompatibleBitmap.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
    g32.SelectObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    g32.DeleteObject.argtypes = g32.DeleteDC.argtypes = [ctypes.c_void_p]
    g32.BitBlt.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_void_p,
                           ctypes.c_int, ctypes.c_int, ctypes.c_uint]
    u32.GetWindowDC.argtypes = [ctypes.c_void_p]
    u32.ReleaseDC.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    u32.PrintWindow.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint]
    u32.GetWindowRect.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    u32.ClientToScreen.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    g32.GetDIBits.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint, ctypes.c_uint, ctypes.c_void_p,
                              ctypes.c_void_p, ctypes.c_uint]

    class BIH(ctypes.Structure):
        _fields_ = [("biSize", ctypes.c_uint32), ("biWidth", ctypes.c_int32), ("biHeight", ctypes.c_int32),
                    ("biPlanes", ctypes.c_uint16), ("biBitCount", ctypes.c_uint16), ("biCompression", ctypes.c_uint32),
                    ("biSizeImage", ctypes.c_uint32), ("biXPelsPerMeter", ctypes.c_int32),
                    ("biYPelsPerMeter", ctypes.c_int32), ("biClrUsed", ctypes.c_uint32), ("biClrImportant", ctypes.c_uint32)]

    r = wintypes.RECT()
    u32.GetWindowRect(hwnd, ctypes.byref(r))
    origin = wintypes.POINT(0, 0)
    u32.ClientToScreen(hwnd, ctypes.byref(origin))
    ww, wh = r.right - r.left, r.bottom - r.top
    left, top = left + origin.x - r.left, top + origin.y - r.top  # client area -> whole window
    width, height = max(1, min(width, ww - left)), max(1, min(height, wh - top))
    wdc = u32.GetWindowDC(hwnd)
    whole_dc, part_dc = g32.CreateCompatibleDC(wdc), g32.CreateCompatibleDC(wdc)
    whole, part = g32.CreateCompatibleBitmap(wdc, ww, wh), g32.CreateCompatibleBitmap(wdc, width, height)
    try:
        g32.SelectObject(whole_dc, whole)
        u32.PrintWindow(hwnd, whole_dc, 2)
        g32.SelectObject(part_dc, part)
        g32.BitBlt(part_dc, 0, 0, width, height, whole_dc, left, top, 0x00CC0020)  # SRCCOPY
        bih = BIH(ctypes.sizeof(BIH), width, -height, 1, 32, 0, 0, 0, 0, 0, 0)
        buf = ctypes.create_string_buffer(width * height * 4)
        g32.GetDIBits(part_dc, part, 0, height, buf, ctypes.byref(bih), 0)
    finally:
        g32.DeleteObject(whole); g32.DeleteObject(part)
        g32.DeleteDC(whole_dc); g32.DeleteDC(part_dc)
        u32.ReleaseDC(hwnd, wdc)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(png(width, height, buf.raw))
    os.replace(tmp, path)
    return path
