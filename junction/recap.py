"""Your year in games: what the year recap on the Stats page shows.

Launchers don't say how many hours you played in a given year, only in total, so the recap counts what has a date:
the games you played this year (last played in it) and the achievements you unlocked in it, with their dates. Only
games played this year can have achievements unlocked this year, so only their lists are read.
"""
import datetime
import os
import struct
import zlib
from concurrent.futures import ThreadPoolExecutor


def year_bounds(year):
    start = datetime.datetime(year, 1, 1).timestamp()
    return start, datetime.datetime(year + 1, 1, 1).timestamp()


def source_of(g):
    """Where a game's achievement list comes from (the page's achSource): Steam by app id, others by their own id."""
    return str(g.get("steamAppId")) if g["launcher"] == "steam" and g.get("steamAppId") else g["id"]


def review(games, achievements_for, year):
    """{"year", "unlocked", "months": [12 counts], "games": {game id: count}, "rarest": [...], "perfect": [...],
    "first": {...} or None}. `achievements_for(source)` gives a list in the page's format (Api.get_achievements)."""
    start, end = year_bounds(year)
    played = [g for g in games if start <= (g.get("lastPlayed") or 0) < end and g.get("achievements")]
    by_source = {}
    for g in played:
        by_source.setdefault(source_of(g), g)
    with ThreadPoolExecutor(6) as pool:
        lists = dict(zip(by_source, pool.map(achievements_for, by_source)))
    months, per_game, unlocks, perfect = [0] * 12, {}, [], []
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
            months[datetime.datetime.fromtimestamp(when).month - 1] += 1
            per_game[g["id"]] = per_game.get(g["id"], 0) + 1
            pct = row[3] if len(row) > 3 else None
            unlocks.append({"game": g["id"], "name": row[0], "desc": row[1] if not (len(row) > 2 and row[2]) else "",
                            "pct": pct, "at": when, "icon": row[6] if len(row) > 6 else None})
        if got_all and start <= latest < end:
            perfect.append({"game": g["id"], "at": latest})
    rated = sorted((u for u in unlocks if u["pct"]), key=lambda u: u["pct"])
    unlocks.sort(key=lambda u: u["at"])
    return {"year": year, "unlocked": len(unlocks), "months": months, "games": per_game, "rarest": rated[:5],
            "perfect": sorted(perfect, key=lambda p: p["at"]), "first": unlocks[0] if unlocks else None,
            "looked": len(by_source), "answered": sum(1 for d in lists.values() if d)}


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
