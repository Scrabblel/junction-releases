"""Cover art: every game uses Steam's library art, found by Steam app id.

Steam games already have an app id. For the other launchers we look the title up in
Steam's store search and only accept a match whose name is the same once trademark
signs, punctuation and edition labels are stripped, so a sequel never gets borrowed art.
"""
import json
import logging
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from . import config

log = logging.getLogger("junction")

UA = {"User-Agent": "Junction/0.1 (personal game launcher)"}
CDN = "https://cdn.cloudflare.steamstatic.com/steam/apps/{appid}/{file}"
ART_FILES = {"cover": "library_600x900.jpg", "hero": "library_hero.jpg", "logo": "logo.png", "header": "header.jpg"}

_EDITION = re.compile(
    r"\b(game of the year|goty|definitive|complete|deluxe|ultimate|standard|gold|anniversary|remastered)( edition)?\b")


# A remaster or remake is another game, though normalize() makes the names alike: "Oblivion - Game of the Year
# Edition" must not become "Oblivion Remastered".
_REMADE = re.compile(r"\b(remaster(ed)?|remake|definitive edition)\b")


def remade(name):
    return bool(_REMADE.search((name or "").lower()))


def normalize(name):
    n = re.sub(r"[™®©]", "", name or "").lower().replace("&", " and ")
    n = re.sub(r"['’]", "", n)
    # Accents and other marks between Latin letters go; a name in another script (Japanese, Russian) keeps its letters.
    latin = re.sub(r"[^a-z0-9]+", " ", n).strip()
    n = latin if re.search(r"[a-z]", latin) else re.sub(r"[\W_]+", " ", n).strip()
    short = re.sub(r"\s+", " ", _EDITION.sub(" ", n)).strip()
    return short or n  # a game that's called "Ultimate" keeps its name: "" would match any other like it


def title_key(name):
    """normalize(), with a remaster or remake told apart from the original."""
    return normalize(name) + (" (remade)" if remade(name) else "")


def both_ways(found, known):
    """{title_key: value}, also under the other kind of key (remade or not) for a game that `known` (every title_key
    there is) has in only one kind: launchers don't always agree on whether a name says "Remastered"."""
    out = dict(found)
    for k, v in found.items():
        other = k.removesuffix(" (remade)") if k.endswith(" (remade)") else k + " (remade)"
        if other not in known:
            out.setdefault(other, v)
    return out


STEAM_API = "https://api.steampowered.com/"
BLOCKED_FOR = 15 * 60           # seconds nothing is asked after Steam refuses this connection altogether
SLOW_DOWN = (60, 15 * 60)       # seconds one kind of question waits after "too many requests": at first, at most
_steam_waits = {}               # {"" (everything) or a kind like "ISteamNews/GetNewsForApp": (until, seconds)}
_waits_lock = threading.Lock()


def steam_blocks(e):
    """Is this error Steam refusing every request from this connection for a while, rather than an answer about one
    account, key or game? Those come from Steam itself, a block from the network in front of it."""
    return (isinstance(e, urllib.error.HTTPError) and e.code == 403
            and "akamai" in ((e.headers or {}).get("Server") or "").lower())


def steam_paused(kind=None):
    """Seconds until Junction asks Steam's Web API again (about this kind of question, or None: about all of them
    that wait). 0 when nothing waits."""
    now, waits = time.time(), dict(_steam_waits)
    return max([0] + [until - now for k, (until, _) in waits.items() if kind is None or k in ("", kind)])


def _slow_down(kind, e):
    """Steam said to stop asking: this kind of question waits a minute, and longer each time it happens again."""
    kind = "" if steam_blocks(e) else kind
    with _waits_lock:
        if steam_paused(kind):  # several questions are under way at once; the first one to hear it counts
            return
        wait = min(max(_steam_waits.get(kind, (0, 0))[1] * 2, SLOW_DOWN[0]), SLOW_DOWN[1]) if kind else BLOCKED_FOR
        _steam_waits[kind] = (time.time() + wait, wait)
    log.warning("Steam: HTTP %s for %s, asking again in %d min", e.code, kind or "everything", wait // 60)


def get_json(url, timeout=15, others_wait=True):
    """The JSON at this address. Asked too much, Steam's Web API first refuses one kind of question for a moment, then
    this whole connection for longer. Going on asking only makes that worse, so those questions wait. While they do,
    this raises HTTPError 429, never the 403 that means a wrong key. `others_wait=False`: a "too many requests" here
    says nothing about the next question (Steam always answers it for some people's profiles)."""
    if not url.startswith(STEAM_API):
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
            return json.loads(r.read())
    kind = "/".join(url[len(STEAM_API):].split("/")[:2])
    busy = urllib.error.HTTPError(STEAM_API + kind, 429, "Steam doesn't want more requests for now", None, None)
    if steam_paused(kind):
        raise busy
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
            data = json.loads(r.read())
    except urllib.error.HTTPError as e:
        if e.code != 429 and not steam_blocks(e):
            raise
        if others_wait or e.code != 429:
            _slow_down(kind, e)
        raise busy from None
    if kind in _steam_waits and not steam_paused(kind):
        _steam_waits.pop(kind, None)
    return data


def _search(term):
    url = "https://store.steampowered.com/api/storesearch/?" + urllib.parse.urlencode(
        {"term": term, "l": "english", "cc": "NL"})
    return [i for i in get_json(url).get("items", []) if i.get("type") == "app"]


def find_steam_appid(name):
    """Steam app id whose store name matches `name`, or None."""
    target, again = normalize(name), remade(name)
    if not target:
        return None
    no_year = lambda n: normalize(re.sub(r"\((19|20)\d\d\)", " ", n or ""))  # noqa: E731
    # Best first: the same name, both or neither a remaster; then a store name that only adds a year ("Oblivion GOTY
    # (2009)", now that the remaster has the plain name); then the same name where Steam calls its only version a
    # remaster ("The Witcher 3: Wild Hunt - Remastered"). Not the other way around: a remaster Steam doesn't sell isn't
    # the original it does ("Definitive Edition" is often only an edition, so that may be).
    rules = (lambda i: normalize(i["name"]) == target and remade(i["name"]) == again,
             lambda i: no_year(i["name"]) == target and remade(i["name"]) == again,
             lambda i: normalize(i["name"]) == target and not re.search(r"\b(remaster(ed)?|remake)\b", name.lower()))
    # Steam's search finds nothing for long edition names, so retry with the plain title.
    for term in dict.fromkeys([name, target]):
        items = _search(term)
        for rule in rules:
            hit = next((i for i in items if rule(i)), None)
            if hit:
                return hit["id"]
        # "Ghost Recon Breakpoint" is listed as "Tom Clancy's Ghost Recon Breakpoint".
        if len(target.split()) >= 3:
            for item in items:
                if normalize(item["name"]).endswith(" " + target) and remade(item["name"]) == again:
                    return item["id"]
    return None


ASSET_BASE = "https://shared.akamai.steamstatic.com/store_item_assets/"
ASSET_KEYS = {"cover": "library_capsule", "hero": "library_hero", "header": "header"}


def steam_items(appids, data_request=None):
    """Store details for app ids (name, type, and whatever data_request asks for). No key needed."""
    appids = [int(a) for a in appids]
    items = []
    for i in range(0, len(appids), 50):
        query = {"ids": [{"appid": a} for a in appids[i:i + 50]],
                 "context": {"language": "english", "country_code": config.country()},
                 "data_request": data_request or {}}
        url = ("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json="
               + urllib.parse.quote(json.dumps(query)))
        items += [it for it in get_json(url).get("response", {}).get("store_items", []) if it.get("success") == 1]
    return items


def steam_art(appids):
    """Art URLs per app id. Newer games only have hashed URLs, which this store API hands out."""
    found = {}
    for item in steam_items(appids, {"include_assets": True}):
        assets = item.get("assets") or {}
        fmt = assets.get("asset_url_format")
        if not fmt:
            continue
        urls = {kind: ASSET_BASE + fmt.replace("${FILENAME}", assets[key])
                for kind, key in ASSET_KEYS.items() if assets.get(key)}
        # The store API has no logo; older games still serve one at the classic path.
        urls["logo"] = art_url(item["appid"], "logo")
        found[item["appid"]] = urls
    return found


def art_url(appid, kind):
    return CDN.format(appid=appid, file=ART_FILES[kind])
