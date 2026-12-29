"""Prices from the launchers' own stores, in euros, plus free games and Steam wishlists.

Prices come from IsThereAnyDeal (https://docs.isthereanydeal.com/), limited to the first-party
stores in FIRST_PARTY. It needs a free API key from https://isthereanydeal.com/apps/my/ saved as
"itadApiKey" in local_settings.json, and it rate-limits hard, so this makes only a few dozen calls.
Genres, release dates and reviews come from Steam's store API instead, 50 games per call.

build_store() returns the shape web/index.html's Store and Wishlist pages read:
    {fetchedAt, currency, shops: {id: name}, games: {itadId: game}, catalog: [itadId],
     frontDeals: [itadId], topSellers: [itadId], free: [...], wishlist: [{id, from: [steamId]}],
     wishlistAccounts, upcoming: [itadId]}
where game = {id, title, image, steamAppId, rank, tags, released, score, scoreCount, earlyAccess, soon (not out yet),
              historyLow: {price, shop}, owned: [{launcher, label}],
              deals: [{shop, price, regular, cut, url, storeLow}] cheapest first}
"""
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from . import config
from .art import UA, get_json, normalize, steam_art, steam_items
from .config import NET_ERRORS
from .launchers import LAUNCHERS

API = "https://api.isthereanydeal.com"
STEAM_SHOP = 61
# The launchers' own stores (ITAD shop id: name shown in Junction). No resellers.
FIRST_PARTY = {61: "Steam", 16: "Epic Games", 35: "GOG", 62: "Ubisoft Store",
               52: "EA app", 4: "Battle.net", 48: "Microsoft Store"}
SHOPS_PARAM = ",".join(map(str, FIRST_PARTY))
EPIC_FREE = "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country={0}&allowCountries={0}"


# Which IsThereAnyDeal game a Steam game or a title is (and the other way round) hardly ever changes, so Junction
# remembers it, also when IsThereAnyDeal doesn't know a game, and asks only about games it hasn't seen in a while.
# That's most of the requests a price refresh would otherwise make again and again (one key is shared by everyone).
LOOKUPS = "itad_lookups.json"
LOOKUP_KEEP = 30 * 86400
_lookups_lock = threading.Lock()


def _remembered(kind, wanted, ask):
    """{key: value} for the `wanted` keys IsThereAnyDeal knows: remembered ones from this PC, `ask(keys)` for the rest
    (it answers {key: value} for the ones it knows)."""
    wanted = list(dict.fromkeys(wanted))
    now = time.time()
    with _lookups_lock:
        known = dict((config.read_cache(LOOKUPS, {}) or {}).get(kind) or {})
    new = [k for k in wanted if str(k) not in known or now - known[str(k)][1] > LOOKUP_KEEP]
    if new:
        got = ask(new)  # may raise: nothing is remembered then
        with _lookups_lock:
            saved = config.read_cache(LOOKUPS, {}) or {}
            mine = saved.setdefault(kind, {})
            mine.update({str(k): [got.get(k), int(now)] for k in new})
            for name, entries in saved.items():  # forget what's long gone (a game left the Store and the library)
                saved[name] = {k: v for k, v in entries.items() if now - v[1] < 2 * LOOKUP_KEEP}
            config.write_cache(LOOKUPS, saved)
            known = dict(mine)
    return {k: known[str(k)][0] for k in wanted if str(k) in known and known[str(k)][0] is not None}


def _chunks(items, size):
    items = list(items)
    for i in range(0, len(items), size):
        yield items[i:i + size]


def _ts(value):
    """ISO 8601 timestamp to epoch seconds (None stays None)."""
    if not value:
        return None
    return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp())


class Itad:
    # ITAD documents 1000 requests per 5 minutes but throttles new keys far sooner; pace calls out.
    MIN_INTERVAL = 0.5
    COOL_DOWN = 120   # seconds to stop asking after IsThereAnyDeal keeps turning requests away
    _quiet_until = 0.0

    def __init__(self, key, log=None, country=None):
        self.key = key
        self.log = log or (lambda msg: None)
        self.country = country or config.country()  # prices, deals and history are for this country, in its currency
        self._lock = threading.Lock()
        self._next = 0.0

    def _pace(self):
        with self._lock:
            wait = self._next - time.monotonic()
            self._next = max(self._next, time.monotonic()) + self.MIN_INTERVAL
        if wait > 0:
            time.sleep(wait)

    def _request(self, path, params=None, body=None):
        params = dict(params or {}, key=self.key)
        url = f"{API}{path}?{urllib.parse.urlencode(params)}"
        data = json.dumps(body).encode() if body is not None else None
        headers = dict(UA, **({"Content-Type": "application/json"} if data else {}))
        req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data else "GET")
        if time.monotonic() < Itad._quiet_until:
            raise urllib.error.URLError("IsThereAnyDeal asked Junction to wait; prices come back in a few minutes")
        for attempt in range(3):
            self._pace()
            try:
                with urllib.request.urlopen(req, timeout=30) as r:
                    return json.loads(r.read())
            except urllib.error.HTTPError as e:
                asked = str(e.headers.get("Retry-After") or "")  # seconds (or a date, which isn't worth reading)
                wait = int(asked) if asked.isdigit() else 5
                if e.code == 429 and attempt < 2 and wait <= 60:  # rate limited: wait as long as ITAD asks
                    self.log(f"IsThereAnyDeal asked us to slow down; waiting {wait} s")
                    time.sleep(wait)
                    continue
                if e.code == 429:
                    Itad._quiet_until = time.monotonic() + min(max(self.COOL_DOWN, wait), 3600)
                if e.code in (401, 403):
                    raise ValueError("IsThereAnyDeal turned down the API key. Check it was copied completely.") from None
                raise

    def deals(self, count, on_sale_only=True):
        """Popular games with their best first-party price, one entry per game, most popular first.

        on_sale_only=False gives the whole catalogue ("nondeals"), not just games on sale.
        "rank" is ITAD's popularity order (undocumented; without it the list is mostly obscure
        add-ons). Only full games are kept: no DLC, soundtracks or bundles ("package").
        """
        found, offset = [], 0
        while len(found) < count:
            params = {"country": self.country, "limit": 200, "offset": offset, "sort": "rank", "shops": SHOPS_PARAM}
            if not on_sale_only:
                params["nondeals"] = "true"
            page = self._request("/deals/v2", params)
            found += [d for d in page.get("list", []) if d.get("type") == "game"]
            if not page.get("hasMore"):
                break
            offset = page["nextOffset"]
        return found[:count]

    def prices(self, ids):
        out = {}
        for chunk in _chunks(ids, 200):
            for p in self._request("/games/prices/v3", {"country": self.country, "shops": SHOPS_PARAM}, chunk):
                out[p["id"]] = p
        return out

    def ids_for_steam(self, appids):
        """{steam appid: ITAD id}"""
        def ask(appids):
            out = {}
            for chunk in _chunks([f"app/{a}" for a in appids], 200):
                for shop_id, itad_id in self._request(f"/lookup/id/shop/{STEAM_SHOP}/v1", body=chunk).items():
                    if itad_id:
                        out[int(shop_id.split("/")[1])] = itad_id
            return out
        return _remembered("steam", appids, ask)

    def steam_for_ids(self, itad_ids):
        """{ITAD id: [steam appids]} for games sold on Steam. Some have more than one: a demo, a server, an old edition."""
        def ask(itad_ids):
            out = {}
            for chunk in _chunks(itad_ids, 200):
                for itad_id, shop_ids in self._request(f"/lookup/shop/{STEAM_SHOP}/id/v1", body=chunk).items():
                    apps = [s for s in shop_ids or [] if s.startswith("app/")]
                    if apps:
                        out[itad_id] = [int(s.split("/")[1]) for s in apps[:12]]
            return out
        return _remembered("steamApps", itad_ids, ask)

    def ids_for_titles(self, titles):
        def ask(titles):
            out = {}
            for chunk in _chunks(titles, 200):
                out.update({t: i for t, i in self._request("/lookup/id/title/v1", body=chunk).items() if i})
            return out
        return _remembered("titles", titles, ask)

    def history(self, itad_id, days=365):
        """Price changes at the first-party stores over the last `days`, newest first."""
        since = datetime.fromtimestamp(time.time() - days * 86400, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        return self._request("/games/history/v2", {"id": itad_id, "country": self.country, "shops": SHOPS_PARAM,
                                                    "since": since})

    def search(self, title, results=30):
        return self._request("/games/search/v1", {"title": title, "results": results})

    def giveaways(self):
        return self._request("/giveaways/v1", {"limit": 50})


# ---------- Steam store details: genres, release dates, reviews ----------

_tag_names = {}


def _load_tags():
    tags = get_json("https://api.steampowered.com/IStoreService/GetTagList/v1/?language=english")
    _tag_names.update({t["tagid"]: t["name"] for t in tags["response"]["tags"]})


def steam_details(appids, tag_count=8):
    """{appid: {name, tags, released, score, scoreCount, earlyAccess}} from Steam's store API."""
    if not _tag_names:
        _load_tags()
    out = {}
    request = {"include_tag_count": tag_count, "include_release": True, "include_reviews": True}
    for item in steam_items(appids, request):
        reviews = (item.get("reviews") or {}).get("summary_filtered") or {}
        release = item.get("release") or {}
        released = release.get("steam_release_date")
        out[item["appid"]] = {
            "name": item.get("name") or "",
            "tags": [_tag_names[t] for t in item.get("tagids") or [] if t in _tag_names],
            "released": datetime.fromtimestamp(released, timezone.utc).date().isoformat() if released else None,
            "score": reviews.get("percent_positive"), "scoreCount": reviews.get("review_count"),
            "earlyAccess": bool(item.get("is_early_access")), "soon": bool(release.get("is_coming_soon")),
            "isGame": item.get("type") == 0,  # not hardware, software or a demo
        }
    return out


def main_apps(apps, details):
    """{id: appid} out of {id: [appids]}: the game itself, not its demo or server. That's the one people review."""
    def reviewed(a):
        d = details.get(a, {})
        return d.get("isGame", False), d.get("scoreCount") or 0
    return {i: max(ids, key=reviewed) for i, ids in apps.items()}


def steam_top_sellers(country):
    """App ids of Steam's current top sellers in this country."""
    data = get_json(f"https://store.steampowered.com/api/featuredcategories?cc={country.lower()}&l=english")
    return list(dict.fromkeys(i["id"] for i in data.get("top_sellers", {}).get("items", []) if i.get("id")))


# Steam's own orders for its store lists: what's popular now, what sells, what's on people's wishlists.
BY_TREND, BY_SALES, BY_WISHLISTS = 10, 11, 12
ADULT = {3, 4}  # Steam's content marks for adults-only and frequent nudity


def _steam_query(country, sort, filters, count=50, data=None):
    """Games from Steam's store list, in one of the orders above. No key needed. Adults-only games are left out."""
    query = {"query": {"start": 0, "count": count, "sort": sort,
                       "filters": {"type_filters": {"include_games": True}, **filters}},
             "context": {"language": "english", "country_code": country}, "data_request": data or {}}
    url = ("https://api.steampowered.com/IStoreQueryService/Query/v1/?input_json="
           + urllib.parse.quote(json.dumps(query)))
    return [i for i in get_json(url).get("response", {}).get("store_items") or []
            if i.get("appid") and i.get("type") == 0 and not ADULT & set(i.get("content_descriptorids") or [])]


# Tags that say how a game is played or sold, not what kind of game it is.
BROAD_TAGS = {"Singleplayer", "Multiplayer", "Co-op", "Online Co-Op", "Local Co-Op", "Local Multiplayer", "Split Screen",
              "Action", "Adventure", "Indie", "Casual", "Free to Play", "Early Access", "Controller", "VR", "2D", "3D",
              "Third Person", "First-Person", "Great Soundtrack", "Atmospheric", "PvP", "PvE", "Competitive",
              "Team-Based", "Funny", "Violent", "Gore", "Nudity", "Sexual Content", "Mature", "Classic", "eSports",
              "Multiple Endings", "Female Protagonist", "Moddable", "Simulation", "Colorful", "Cute", "Difficult"}
TASTE_GAMES, TASTE_PAIRS, TASTE_MAX = 30, 10, 320


def taste_pairs(library):
    """The kinds of game you play most, as pairs of Steam genres: [("Racing", "Driving"), ...]. `library` is the page's
    list of games, with tags and play time."""
    played = sorted((g for g in library or [] if g.get("tags") and (g.get("playtimeMinutes") or 0) >= 120),
                    key=lambda g: -g["playtimeMinutes"])[:TASTE_GAMES]
    pairs = []
    for g in played:
        pair = tuple(t for t in g["tags"] if t not in BROAD_TAGS)[:2]
        if pair and not any(set(pair) == set(p) for p in pairs):
            pairs.append(pair)
    return pairs[:TASTE_PAIRS]


def steam_for_taste(pairs, country):
    """(app ids of popular games of these kinds, a few of each kind in turn; whether Steam answered for every kind)."""
    if pairs and not _tag_names:
        _load_tags()
    ids = {name: i for i, name in _tag_names.items()}
    lists, whole = [], True
    for pair in pairs:
        tags = [ids[t] for t in pair if t in ids]
        if not tags:
            continue
        try:
            found = _steam_query(country, BY_TREND, {"released_only": True,
                                                     "tagids_must_match": [{"tagids": [str(t)]} for t in tags]})
        except NET_ERRORS:
            whole = False
            continue
        lists.append([i["appid"] for i in found])
    out = []
    for row in range(50):
        out += [found[row] for found in lists if row < len(found)]
    return list(dict.fromkeys(out))[:TASTE_MAX], whole


SOON_MAX = 30


def steam_upcoming(country):
    """App ids of the games people look forward to most, with a release date. Steam's lists have a tail of unknown
    games, so a game counts when it's near the top of at least two of them."""
    seen, score = {}, {}
    for sort in (BY_TREND, BY_SALES, BY_WISHLISTS):
        for n, item in enumerate(_steam_query(country, sort, {"coming_soon_only": True}, data={"include_release": True})):
            release = item.get("release") or {}
            if release.get("coming_soon_display") != "date_full" or not release.get("steam_release_date"):
                continue
            seen[item["appid"]] = seen.get(item["appid"], 0) + 1
            score[item["appid"]] = score.get(item["appid"], 0) + 1 / (n + 5)
    return sorted((a for a, n in seen.items() if n > 1), key=lambda a: -score[a])[:SOON_MAX]


def steam_wishlist(steamid, key=""):
    """App ids on an account's wishlist. Empty when the wishlist is private (or empty)."""
    params = {"steamid": steamid, **({"key": key} if key else {})}
    url = "https://api.steampowered.com/IWishlistService/GetWishlist/v1/?" + urllib.parse.urlencode(params)
    return [i["appid"] for i in get_json(url).get("response", {}).get("items", [])]


# ---------- free games ----------

def epic_free(country):
    """Games Epic is giving away right now in this country."""
    now = time.time()
    out = []
    for el in get_json(EPIC_FREE.format(country))["data"]["Catalog"]["searchStore"]["elements"]:
        offers = ((el.get("promotions") or {}).get("promotionalOffers") or [{}])[0].get("promotionalOffers") or []
        live = [o for o in offers if o["discountSetting"]["discountPercentage"] == 0
                and _ts(o["startDate"]) <= now <= _ts(o["endDate"])]
        if not live:
            continue
        images = {k["type"]: k["url"] for k in el.get("keyImages", [])}
        slug = ((el.get("catalogNs") or {}).get("mappings") or [{}])[0].get("pageSlug") \
            or (el.get("productSlug") or "").split("/")[0]
        out.append({"title": el["title"], "store": "Epic Games",
                    "image": images.get("OfferImageWide") or images.get("DieselStoreFrontWide") or images.get("Thumbnail"),
                    "until": _ts(live[0]["endDate"]),
                    "url": f"https://store.epicgames.com/p/{slug}" if slug else "https://store.epicgames.com/free-games"})
    return out


def itad_free(itad):
    """Full games given away by the launchers' own stores."""
    out = []
    for g in itad.giveaways():
        shop_id = (g.get("shop") or {}).get("id")
        games = [x for x in g.get("games") or [] if x.get("type") == "game"]
        if shop_id not in FIRST_PARTY or not games:
            continue
        assets = games[0].get("assets") or {}
        out.append({"title": games[0]["title"], "store": FIRST_PARTY[shop_id],
                    "image": assets.get("banner400") or assets.get("banner300"),
                    "until": _ts(g.get("expiry")), "url": g["url"]})
    return out


def best_price_line(changes, now=None, today=None):
    """Turn ITAD price changes into the cheapest first-party price over time.

    Returns [[unix time, price], ...], oldest first, one point per change in the best price,
    ending with today's price. Each store's price holds until its next change.
    """
    current, line = {}, []
    for c in sorted(changes, key=lambda c: c["timestamp"]):
        current[c["shop"]["id"]] = c["deal"]["price"]["amount"]
        best = min(current.values())
        ts = int(datetime.fromisoformat(c["timestamp"]).timestamp())
        if line and line[-1][1] == best:
            continue
        if line and ts - line[-1][0] < 3600:  # several stores changing at once: keep the result
            line[-1] = [line[-1][0], best]
        else:
            line.append([ts, best])
    if line:
        line.append([int(now or time.time()), line[-1][1]])
        # A store that stopped selling the game keeps its last price above; end at today's real best price.
        if today is not None and line[-1][1] != today:
            line.append([line[-1][0], today])
    return line


# ---------- putting it together ----------

def deals_from(price):
    """One game's first-party offers from an ITAD prices entry, cheapest first, and its lowest price ever."""
    offers = [x for x in (price or {}).get("deals", []) if x["shop"]["id"] in FIRST_PARTY]
    deals = sorted(({"shop": x["shop"]["id"], "price": x["price"]["amount"], "regular": x["regular"]["amount"],
                     "cut": x.get("cut") or 0, "url": x["url"],
                     "storeLow": (x.get("storeLow") or {}).get("amount")} for x in offers),
                   key=lambda x: (x["price"], -x["cut"]))
    lows = [d for d in deals if d["storeLow"] is not None]
    low = min(lows, key=lambda d: d["storeLow"]) if lows else None
    return deals, ({"price": low["storeLow"], "shop": low["shop"]} if low else None)


def _owned_label(g, account_names):
    if g["launcher"] == "steam" and g["owners"] and len(account_names) > 1:
        return f'Steam ({", ".join(account_names.get(o, o) for o in g["owners"])})'
    return LAUNCHERS.get(g["launcher"], g["launcher"])


def build_store(itad, library_games, accounts, deal_count=150, catalog_count=600, taste=(), before=None):
    """Everything the Store and Wishlist pages need. `library_games` and `accounts` come from
    launchers.find_all() + steam_owned.add_accounts(), so deals can be matched to what you own.
    `taste` is taste_pairs(): popular games of those kinds join the catalogue, so there's enough to recommend.
    `before` is what this returned last time: where Steam doesn't answer now, its lists from then stay."""
    log = itad.log
    before = before or {}

    def still(ids):
        """The games of a list from last time, with their Steam ids."""
        ids = [i for i in ids or [] if i in (before.get("games") or {})]
        steam_of.update({i: before["games"][i]["steamAppId"] for i in ids if before["games"][i].get("steamAppId")})
        return ids
    account_names = {a["steamId"]: a["name"] for a in accounts}

    # What you own, as ITAD ids. Steam app ids are exact; everything else goes by title.
    log("Matching your library")
    owned, by_appid = {}, {}
    for g in library_games:
        if g.get("artAppId"):
            by_appid.setdefault(int(g["artAppId"]), []).append(g)
    for appid, itad_id in itad.ids_for_steam(by_appid).items():
        for g in by_appid[appid]:
            owned.setdefault(itad_id, []).append(g)
    leftover = [g for g in library_games if not g.get("artAppId")]
    for title, itad_id in itad.ids_for_titles([g["name"] for g in leftover]).items():
        owned.setdefault(itad_id, []).extend(g for g in leftover if g["name"] == title)

    # Wishlists of every Steam account.
    wished, wishlist_accounts, steam_of = {}, 0, {}
    for a in accounts:
        try:
            appids = steam_wishlist(a["steamId"], a.get("apiKey", ""))
        except NET_ERRORS:
            was = still([w["id"] for w in before.get("wishlist") or [] if a["steamId"] in w["from"]])
            for itad_id in was:
                wished.setdefault(itad_id, []).append(a["steamId"])
            wishlist_accounts += bool(was)
            continue
        wishlist_accounts += bool(appids)
        for appid, itad_id in (itad.ids_for_steam(appids) if appids else {}).items():
            wished.setdefault(itad_id, []).append(a["steamId"])
            steam_of[itad_id] = appid

    log("Fetching the catalogue and deals")
    games = {}

    def add(d):
        assets = d.get("assets") or {}
        games.setdefault(d["id"], {"id": d["id"], "title": d["title"],
                                   "image": assets.get("banner400") or assets.get("banner300")})
        return d["id"]

    catalog = [add(d) for d in itad.deals(catalog_count, on_sale_only=False)]
    front = [add(d) for d in itad.deals(deal_count)]
    try:
        sellers = itad.ids_for_steam(steam_top_sellers(itad.country))
        steam_of.update({i: a for a, i in sellers.items()})
        top_sellers = list(dict.fromkeys(sellers.values()))
    except NET_ERRORS:
        top_sellers = still(before.get("topSellers"))
    log("Finding games like the ones you play, and what's coming")
    yours, soon = [], []
    try:
        popular, whole = steam_for_taste(taste, itad.country)
        new = [a for a in popular if a not in by_appid]
        found = itad.ids_for_steam(new) if new else {}
        steam_of.update({i: a for a, i in found.items()})
        yours = [found[a] for a in new if a in found]
        if not whole:  # the kinds Steam didn't answer about now: from last time
            yours += still(before.get("yours"))
        yours = [i for i in dict.fromkeys(yours) if i not in owned][:TASTE_MAX]
    except (*NET_ERRORS, KeyError, ValueError):
        yours = [i for i in still(before.get("yours")) if i not in owned]
    try:
        coming = steam_upcoming(itad.country)
        found = itad.ids_for_steam(coming) if coming else {}
        steam_of.update({i: a for a, i in found.items()})
        soon = list(dict.fromkeys(found[a] for a in coming if a in found))  # some are in the catalogue already
    except (*NET_ERRORS, KeyError, ValueError):
        soon = still(before.get("upcoming"))
    browsable = list(dict.fromkeys(catalog + front + top_sellers + yours + list(wished)))
    for itad_id, gs in owned.items():
        if gs[0].get("artAppId"):
            steam_of.setdefault(itad_id, int(gs[0]["artAppId"]))

    # Steam app ids for everything, then genres, release dates and reviews from Steam.
    log("Looking up genres, release dates and reviews on Steam")
    apps = itad.steam_for_ids([i for i in browsable if i not in steam_of])
    was = {i: g for i, g in (before.get("games") or {}).items() if g.get("steamAppId")}
    try:
        details = steam_details({steam_of[i] for i in browsable + soon if i in steam_of} | {a for ids in apps.values() for a in ids})
        steam_of.update(main_apps(apps, details))
    except (*NET_ERRORS, KeyError):  # as they were; the prices are new all the same
        details = {g["steamAppId"]: dict(g, name=g["title"], soon=bool(g.get("soon")), isGame=True) for g in was.values()}
        steam_of.update({**main_apps(apps, details), **{i: was[i]["steamAppId"] for i in apps if i in was}})
    # Steam's top sellers include hardware like the Steam Deck; keep games only.
    top_sellers = [i for i in top_sellers if details.get(steam_of.get(i), {}).get("isGame")]
    soon = [i for i in soon if details.get(steam_of.get(i), {}).get("soon")]
    browsable = list(dict.fromkeys(catalog + front + top_sellers + yours + list(wished)))
    try:
        pictures = steam_art([steam_of[i] for i in browsable + soon if i in steam_of and i not in games])
    except (*NET_ERRORS, KeyError):
        pictures = {g["steamAppId"]: {"header": g.get("image")} for g in was.values()}
    rank = {itad_id: n for n, itad_id in enumerate(catalog, 1)}
    for itad_id in browsable + soon:
        appid = steam_of.get(itad_id)
        det = details.get(appid, {})
        g = games.setdefault(itad_id, {"id": itad_id, "title": det.get("name", ""),
                                       "image": pictures.get(appid, {}).get("header")})
        g.update(steamAppId=appid, rank=rank.get(itad_id), tags=det.get("tags", []), released=det.get("released"),
                 score=det.get("score"), scoreCount=det.get("scoreCount"), earlyAccess=det.get("earlyAccess", False),
                 **({"soon": True} if det.get("soon") else {}))
    # Owned games outside the catalogue, so a search can tell you "you already own this".
    for itad_id, gs in owned.items():
        if itad_id not in games:
            games[itad_id] = {"id": itad_id, "title": gs[0]["name"], "image": None, "steamAppId": gs[0].get("artAppId")}

    log(f"Fetching prices for {len(games)} games")
    prices = itad.prices(list(games))
    for itad_id, g in games.items():
        deals, low = deals_from(prices.get(itad_id))
        g.update(deals=deals, historyLow=low,
                 owned=[{"launcher": o["launcher"], "label": _owned_label(o, account_names)} for o in owned.get(itad_id, [])])

    free = []
    for source in (lambda: epic_free(itad.country), lambda: itad_free(itad)):
        try:
            free += source()
        except (*NET_ERRORS, KeyError, ValueError):
            pass
    seen, unique_free = set(), []
    for f in free:
        if normalize(f["title"]) not in seen:
            seen.add(normalize(f["title"]))
            unique_free.append(f)

    # The currency comes with the prices: the country's own (a few countries pay in US dollars).
    currency = next((x["price"]["currency"] for p in prices.values() for x in p.get("deals") or []), None)
    return {"fetchedAt": int(time.time()), "currency": currency or "USD", "country": itad.country,
            "shops": {str(k): v for k, v in FIRST_PARTY.items()}, "games": games, "frontDeals": front,
            "catalog": browsable, "topSellers": top_sellers, "yours": yours, "upcoming": soon, "free": unique_free,
            "wishlist": [{"id": i, "from": f} for i, f in wished.items()], "wishlistAccounts": wishlist_accounts}
