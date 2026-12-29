"""Signing in to EA, so Junction can show the games you own there, the play time the EA app counts, and your
achievements.

The sign-in is EA's own page in a small Junction window. EA only lets the EA app sign in this way, so
Junction signs in as the EA app, like the GOG Galaxy EA plugin does: with the EA app's public client id
and the "pc_sign" EA asks for (see pcsign.py). When the sign-in is done, EA sends the window to the EA
app's own page with a one-time code; Junction catches that, swaps the code for a refresh token and keeps
that (encrypted, see signins.py), never the password. EA doesn't offer this as an official API, so it
can stop working.
"""
import base64
import datetime
import hashlib
import json
import logging
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from . import config, pcsign, signins
from .art import both_ways, title_key

_lock = threading.Lock()  # one refresh of the sign-in at a time: each can make the previous one's token useless
_ask_again = False        # Rescan was pressed: ask for your games again, however recent the list is

log = logging.getLogger("junction")

CLIENT = ("JUNO_PC_CLIENT", "4mRLtYMb6vq9qglomWEaT4ChxsXWcyqbQpuBNfMPOYOiDmYYQmjuaBsF2Zp0RyVeWkfqhE9TuGgAw7te")  # the EA app's
AUTH_URL = "https://accounts.ea.com/connect/auth"
TOKEN_URL = "https://accounts.ea.com/connect/token"
API_URL = "https://service-aggregation-layer.juno.ea.com/graphql"
REDIRECT = "qrc:///html/login_successful.html"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Origin/10.6.0.00000 EAApp/13.680.0.6193 Chrome/109.0.5414.120 Safari/537.36"
SIGN_IN_WAIT = 15 * 60   # seconds the sign-in window stays open
OWNED_QUERY = ("query{me{ownedGameProducts(storefronts:[EA] locale:\"DEFAULT\" paging:{limit:9999,next:null} "
               "productFound:true ownershipMethod:[PURCHASE,REDEMPTION,ENTITLEMENT_GRANT] downloadableOnly:false "
               "entitlementEnabled:true platforms:[PC]){items{originOfferId product{name gameSlug baseItem(availabilities:[VISIBLE]){title}}}}}}")
# The full games you own, for the library: no add-ons, and no EA Play (that's another ownershipMethod).
LIBRARY_QUERY = ("query{me{ownedGameProducts(storefronts:[EA] type:[DIGITAL_FULL_GAME,PACKAGED_FULL_GAME] locale:\"DEFAULT\" "
                 "paging:{limit:9999,next:null} productFound:true ownershipMethod:[PURCHASE,REDEMPTION,ENTITLEMENT_GRANT] "
                 "downloadableOnly:false entitlementEnabled:true platforms:[PC]){items{originOfferId product{name downloadable "
                 "gameSlug trialDetails{trialType} baseItem(availabilities:[VISIBLE]){title gameType "
                 "packArt{largestImage{path}} keyArt{aspect16x9Image{path}}}}}}}}")
# What the EA app calls each of those: the content id is what its links go by. Public, so no sign-in goes with it.
OFFERS_QUERY = ("query{{legacyOffers(offerIds:{} locale:\"DEFAULT\"){{offerId:id contentId displayType distributionSubType "
                "installCheckOverride}}}}")
NOT_GAMES = re.compile(r"\b(additional content|sound ?track|art ?book)\b", re.I)  # EA has these down as full games
LIBRARY_FILE = "ea_owned.json"
LIBRARY_AGE = 3600       # seconds the list of owned games is good for
# Your achievements in one game (by its offer id), as the EA app shows them. EA gives no pictures and no rarity.
ACHIEVEMENTS_QUERY = ("query{{achievements(offerId:{} playerPsd:{} showHidden:true locale:\"US\")"
                      "{{achievements{{name description isHidden awardCount date}}}}}}")


class SignInError(Exception):
    pass


def _post_token(fields):
    req = urllib.request.Request(TOKEN_URL, data=urllib.parse.urlencode(
        {"client_id": CLIENT[0], "client_secret": CLIENT[1], **fields}).encode(),
        headers={"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        # Only 400/401 means EA refused the sign-in. Anything else (a rate limit, a proxy, a timeout, a bad
        # moment on their side) is "try again later" and must never make someone sign in again.
        if e.code not in (400, 401):
            raise
        try:
            body = json.load(e)
            msg = body.get("error_description") or body.get("error")
        except ValueError:
            msg = None
        raise SignInError(msg or f"EA said no (HTTP {e.code}).") from None


def _name_from(token):
    """The EA account's display name, from inside the access token (a JWT)."""
    try:
        part = token.split(".")[1]
        data = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))["nexus"]
        return data.get("psif", [{}])[0].get("dis") or None
    except (IndexError, KeyError, ValueError, TypeError, AttributeError):
        return None


def _keep(tok, name=None):
    _forget_games()  # it may be another account
    signins.put("ea", {"refresh": tok["refresh_token"], "name": name or _name_from(tok["access_token"]) or "EA account"})


def login_url():
    """(EA's sign-in page, the PKCE verifier that goes with it)."""
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
    query = urllib.parse.urlencode({
        "response_type": "code", "client_id": CLIENT[0], "display": "junoClient/login", "redirect_uri": REDIRECT,
        "locale": "en_US", "pc_sign": pcsign.make(), "code_challenge": challenge, "code_challenge_method": "S256"})
    return f"{AUTH_URL}?{query}", verifier


def code_from_redirect(location):
    """The one-time code from the EA app page EA sends the window to, or None."""
    if not (location or "").startswith("qrc:"):
        return None
    return (urllib.parse.parse_qs(urllib.parse.urlparse(location).query).get("code") or [None])[0]


def finish_sign_in(code, verifier):
    tok = _post_token({"grant_type": "authorization_code", "code": code, "code_verifier": verifier,
                       "redirect_uri": REDIRECT, "token_format": "JWS"})
    if not tok.get("access_token") or not tok.get("refresh_token"):
        raise SignInError("EA didn't finish the sign-in. Try again.")
    name = _name_from(tok["access_token"]) or "EA account"
    _keep(tok, name)
    return name


def sign_in(open_window):
    """Show EA's sign-in page in a Junction window and wait for the person to sign in there.
    `open_window(title, url)` returns a pywebview window. Returns the display name; raises SignInError."""
    url, verifier = login_url()
    win = open_window("Sign in to EA", url)
    closed, codes = [], []

    def seen(response):
        # EA ends the sign-in by sending the window to the EA app's own page (qrc:), which a browser can't open:
        # the code is in that redirect.
        headers = {k.lower(): v for k, v in (getattr(response, "headers", None) or {}).items()}
        code = code_from_redirect(headers.get("location")) or code_from_redirect(getattr(response, "url", ""))
        if code:
            codes.append(code)

    def going(_sender, args):
        # EA's last page sends the window on with a script, which only the browser's own "navigation starting"
        # events see. The EA app's page can't open here anyway, so that navigation is stopped.
        code = code_from_redirect(str(args.Uri))
        if code:
            codes.append(code)
            try:
                args.Cancel = True
            except Exception:  # noqa: BLE001
                pass

    hooked = set()

    def attach(control):
        try:
            if "control" not in hooked:
                control.NavigationStarting += going
                hooked.add("control")
            if "frames" not in hooked and control.CoreWebView2 is not None:
                control.CoreWebView2.FrameNavigationStarting += going
                hooked.add("frames")
        except Exception:  # noqa: BLE001 - not ready yet; try again on the next round
            pass

    def hook():
        """Listen to the WebView2 control behind the window, once it's there (pywebview doesn't pass these on).
        This must happen on the window's own thread: touching WebView2 from this one waits for that thread
        while holding Python's lock, and on a busy page (EA's) that thread is waiting for the same lock to
        handle a request. Both then wait forever and all of Junction freezes."""
        try:
            from System import Action
            form = win.native
            if form is None or not form.IsHandleCreated:
                return
            control = form.browser.webview
            form.Invoke(Action(lambda: attach(control)))
        except Exception:  # noqa: BLE001 - not created yet, or just closed; try again on the next round
            pass

    win.events.closed += lambda: closed.append(1)
    win.events.response_received += seen
    win.events.request_sent += seen
    t0 = time.time()
    try:
        while not closed and not codes and time.time() - t0 < SIGN_IN_WAIT:
            time.sleep(0.3)
            if len(hooked) < 2:
                hook()
            try:
                code = code_from_redirect(win.get_current_url())
            except Exception:  # noqa: BLE001 - still loading, or just closed
                code = None
            if code:
                codes.append(code)
        if codes:
            return finish_sign_in(codes[0], verifier)
        raise SignInError("The sign-in window was closed before you signed in.")
    finally:
        if not closed:
            try:
                win.destroy()
            except Exception:  # noqa: BLE001
                pass


def _access():
    """An access token from the saved sign-in. Raises SignInError (and marks it) when the sign-in has run out."""
    with _lock:
        return _new_access()


def _new_access():
    saved = signins.get("ea")
    if not saved or saved.get("expired"):
        raise SignInError("Not signed in to EA.")
    try:
        tok = _post_token({"grant_type": "refresh_token", "refresh_token": saved["refresh"]})
    except SignInError:
        signins.put_if_same("ea", saved["refresh"], dict(saved, expired=True))
        raise
    if tok.get("refresh_token") and tok["refresh_token"] != saved["refresh"]:
        # Only if you didn't sign out (or in again) while this was under way.
        signins.put_if_same("ea", saved["refresh"], {"refresh": tok["refresh_token"],
                                                     "name": saved.get("name") or _name_from(tok["access_token"]) or "EA account"})
    return tok["access_token"]


def _query(token, query):
    req = urllib.request.Request(f"{API_URL}?query={urllib.parse.quote(query)}", headers={
        **({"Authorization": f"Bearer {token}"} if token else {}), "x-client-id": "EAX-JUNO-CLIENT", "referer": "https://pc.ea.com/", "User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        body = json.load(r)
    if body.get("errors") and not body.get("data"):
        raise ValueError(f"EA: {body['errors'][0].get('message')}")
    return body.get("data") or {}


def _when(text):
    try:
        return int(datetime.datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp())
    except (AttributeError, ValueError):
        return None


def _owned(token):
    """Your EA games, as EA lists them."""
    items = ((_query(token, OWNED_QUERY).get("me") or {}).get("ownedGameProducts") or {}).get("items")
    if items is None:  # no answer, which isn't "no games"
        raise ValueError("EA didn't say which games you have.")
    return items


def _picture(art, size):
    """The address of one of EA's pictures, or None."""
    path = ((art or {}).get(size) or {}).get("path") or ""
    return path if path.startswith("https://") else None


def _full_games(items, offers):
    """EA's owned products as games: one per game, whichever editions you have of it, without trials, demos and what
    can't be downloaded. [{"offer", "content", "name", "names", "slug", "check", "cover", "hero"}]"""
    games = {}
    for it in items:
        offer, p = it.get("originOfferId"), it.get("product") or {}
        base, old = p.get("baseItem") or {}, offers.get(offer) or {}
        kind = f"{old.get('displayType') or ''} {old.get('distributionSubType') or ''}".lower()
        if (not offer or p.get("downloadable") is False or (p.get("trialDetails") or {}).get("trialType")
                or base.get("gameType") not in (None, "BASE_GAME", "COLLECTION")
                or re.search(r"trial|demo\b|beta|alpha|add_?-?on", kind) or NOT_GAMES.search(p.get("name") or "")):
            continue
        # The game's own title, so not "Digital Deluxe"; a collection is called what the collection is called.
        name = " ".join(((base.get("title") if base.get("gameType") == "BASE_GAME" else None) or p.get("name") or "").split())
        if not name:
            continue
        g = {"offer": offer, "content": old.get("contentId"), "name": name, "names": sorted(_names(it)), "slug": p.get("gameSlug") or "",
             "check": old.get("installCheckOverride"), "cover": _picture(base.get("packArt"), "largestImage"),
             "hero": _picture(base.get("keyArt"), "aspect16x9Image"),
             # The edition to install: one the EA app knows as a full game (an extra can have the same page).
             "full": old.get("displayType") == "FullGame" and bool(old.get("contentId"))}
        same = games.setdefault(g["slug"] or offer, g)
        if same is not g:
            names = sorted({*same["names"], *g["names"]})
            if g["full"] and not same["full"]:
                games[g["slug"]] = same = g
            same["names"] = names
    return list(games.values())


def ask_again():
    """The next owned_games() asks EA, however recent its list is (the person pressed Rescan)."""
    global _ask_again
    _ask_again = True


def owned_games(max_age=LIBRARY_AGE):
    """Your EA games, installed or not, as _full_games gives them; [] when not signed in. Asked once an hour at most.
    When EA doesn't answer, or the sign-in has run out, the last list stays."""
    global _ask_again
    saved = signins.get("ea")
    if not saved:
        return []
    if _ask_again:
        _ask_again, max_age = False, 0
    who = saved.get("name")
    kept = config.read_cache(LIBRARY_FILE) or {}
    if kept.get("who") != who:
        kept = {}
    if kept and 0 <= time.time() - kept["at"] < max_age:
        return kept["games"]
    try:
        me = _query(_access(), LIBRARY_QUERY).get("me")
        if not me or not isinstance((me.get("ownedGameProducts") or {}).get("items"), list):
            raise ValueError("EA didn't send a list of games.")
        items = [i for i in me["ownedGameProducts"]["items"] if isinstance(i, dict)]
        ids, offers = [i["originOfferId"] for i in items if i.get("originOfferId")], {}
        for at in range(0, len(ids), 50):
            got = _query(None, OFFERS_QUERY.format(json.dumps(ids[at:at + 50]))).get("legacyOffers") or []
            offers.update({o["offerId"]: o for o in got if o})
        games = _full_games(items, offers)
    except (*config.NET_ERRORS, SignInError, TimeoutError, ValueError, KeyError, TypeError, AttributeError) as e:
        log.warning("Your EA games: %s: %s", type(e).__name__, e)
        return kept.get("games") or []
    log.info("EA lists %d products you own: %d games", len(items), len(games))
    if (signins.get("ea") or {}).get("name") == who:  # not signed out (or in as someone else) meanwhile
        config.write_cache(LIBRARY_FILE, {"who": who, "at": time.time(), "games": games})
    return games


def _forget_games():
    config.write_cache(LIBRARY_FILE, {})


def _names(item):
    p = item.get("product") or {}
    return {n for n in (p.get("name"), (p.get("baseItem") or {}).get("title")) if n}


def playtime():
    """{title_key of the game's name: (minutes played, last played unix time)} as the EA app counts it; {} when not signed in.
    EA's games are matched by name, since Junction knows the installed ones by their uninstall entry."""
    if not signins.get("ea"):
        return {}
    token = _access()
    names = {}
    for it in _owned(token):
        p = it.get("product") or {}
        if p.get("gameSlug"):
            names.setdefault(p["gameSlug"], set()).update(_names(it))
    out = {}
    slugs = sorted(names)
    for i in range(0, len(slugs), 50):
        part = slugs[i:i + 50]
        q = f"query{{me{{recentGames(gameSlugs:{json.dumps(part)}){{items{{gameSlug lastSessionEndDate totalPlayTimeSeconds}}}}}}}}"
        for r in ((_query(token, q).get("me") or {}).get("recentGames") or {}).get("items") or []:
            seconds = int(r.get("totalPlayTimeSeconds") or 0)
            if not seconds:
                continue
            for n in names.get(r.get("gameSlug"), ()):
                out[title_key(n)] = (round(seconds / 60), _when(r.get("lastSessionEndDate")))
    return both_ways(out, {title_key(n) for ns in names.values() for n in ns})


def _achievements(names):
    """{title_key of the game's name: [(name, description, hidden, unlock unix time or 0)], or None when EA didn't answer for
    that game} for these games; games without achievements are left out. {} when not signed in."""
    if not signins.get("ea"):
        return {}
    token = _access()
    psd = ((_query(token, "query{me{player{psd}}}").get("me") or {}).get("player") or {}).get("psd")
    if not psd:
        raise ValueError("EA didn't say who you are.")
    offers = {title_key(n): it["originOfferId"] for it in _owned(token) if it.get("originOfferId") for n in _names(it)}
    offers = both_ways(offers, set(offers))

    def one(name):
        try:
            sets = _query(token, ACHIEVEMENTS_QUERY.format(json.dumps(offers[name]), json.dumps(psd))).get("achievements") or []
        except (*config.NET_ERRORS, TimeoutError):
            return name, None
        items = (sets[0].get("achievements") if sets else None) or []
        return name, [(a.get("name") or "", a.get("description") or "", bool(a.get("isHidden")),
                       (_when(a.get("date")) or 1) if a.get("awardCount") else 0) for a in items]
    with ThreadPoolExecutor(4) as pool:
        return {n: v for n, v in pool.map(one, [n for n in names if n in offers]) if v != []}


def achievement_counts(names):
    """{title_key of the game's name: [unlocked, total], or None when EA didn't answer for that game}, like _achievements."""
    return {n: v and [sum(1 for *_, at in v if at), len(v)] for n, v in _achievements(names).items()}


def achievement_list(name):
    """One game's achievements in the page's format, under "ea" as whose they are; None without any."""
    v = _achievements([name]).get(name)
    if not v:
        return None
    # [name, description, hidden, % of players, sheet, slot, icon, grey icon]: EA has no pictures or rarity.
    return {"list": [[n, d, int(h), None, -1, -1, None, None] for n, d, h, _ in v], "who": {"ea": [at for *_, at in v]}}


def signed_in():
    """Is there an EA sign-in (also one that has run out)?"""
    return bool(signins.get("ea"))


def sign_out():
    signins.put("ea", None)
    _forget_games()
