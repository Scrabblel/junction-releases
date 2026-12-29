// ---------- helpers ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lineVar = l => `--c: var(--line-${l})`;
// The year recap's year (Stats). In January it's still last year's: the new one has barely started.
const recapYear = () => { const d = new Date(); return d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear(); };
const ICON = {
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1-3.7 3.9-5.6 7.5-5.6s6.5 1.9 7.5 5.6"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8Z"/></svg>',
  starLine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8Z"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7a12 12 0 0 1-3 4.2M6.6 6.6A12 12 0 0 0 2 12c1 2.5 5 7 10 7a9.6 9.6 0 0 0 4.4-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  gridL: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/></svg>',
  gridS: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="5" height="5" rx=".8"/><rect x="9.5" y="3" width="5" height="5" rx=".8"/><rect x="16" y="3" width="5" height="5" rx=".8"/><rect x="3" y="9.5" width="5" height="5" rx=".8"/><rect x="9.5" y="9.5" width="5" height="5" rx=".8"/><rect x="16" y="9.5" width="5" height="5" rx=".8"/><rect x="3" y="16" width="5" height="5" rx=".8"/><rect x="9.5" y="16" width="5" height="5" rx=".8"/><rect x="16" y="16" width="5" height="5" rx=".8"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg>',
  auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17A8.5 8.5 0 0 0 12 3.5Z" fill="currentColor"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="m4 17 5-5 4 4 2.5-2.5L20 18"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1l8 8a1 1 0 0 1 0 1.4l-7.7 7.7a1 1 0 0 1-1.4 0Z"/><circle cx="8.5" cy="8.5" r="1.4"/></svg>',
};

function initials(name) {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(the|of|a|and)$/i.test(w));
  return (words.slice(0, 2).map(w => w[0]).join('') || name.slice(0, 2)).toUpperCase();
}
function hours(min) {
  min = Math.round(min || 0);  // counted minutes can have fractions
  if (!min) return null;
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return `${h < 9.95 ? h.toFixed(1) : Math.round(h).toLocaleString('en-GB')} h`;
}
// "A", "A and B", "A, B and C".
const listOf = items => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : (items[0] || '');
// "today", "yesterday" or a date, for the middle of a sentence.
const whenLower = ts => ts && (/^(Today|Yesterday)$/.test(when(ts)) ? when(ts).toLowerCase() : when(ts));
function when(ts) {
  if (!ts) return null;
  const d = new Date(ts * 1000), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);  // a day the clocks change isn't 24 hours
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
function releasedLabel(s) {
  if (!s || isNaN(new Date(s))) return null;  // "soon" isn't a date
  return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: /^\d{4}-\d{2}-\d{2}$/.test(s) ? 'UTC' : undefined });
}

// ---------- one entry per game, however many launchers it's on ----------
// lib.games holds one "copy" per launcher. A game you own on Epic and Ubisoft is two copies and one title.
// Copies join up when they share a Steam app id, or else the same name minus edition words.
// A name in another script (原神, Мор) keeps its own letters; one that's only edition words stays as it is.
const normTitle = s => {
  const name = String(s).toLowerCase(), other = /(?!\p{Script=Latin})\p{L}/u.test(name);
  return name.replace(/[™®©’']/g, '')
    .replace(/\b(game of the year|goty|definitive|complete|deluxe|ultimate|standard|gold|anniversary(?= edition))\b|\bedition\b/g, '')
    .replace(other ? /[^\p{L}\p{N}]+/gu : /[^a-z0-9]+/g, ' ').trim() || name.trim();
};
let titles = [];
let titleOf = new Map();  // copy id -> title
const launcherRank = c => { const i = prefs.launcherOrder.indexOf(c.launcher); return i < 0 ? 99 : i; };
const isInstalled = g => g.installed !== false;

function buildTitles() {
  const own = lib.ownTimes || {};
  const manual = prefs.manual.map(m => own[m.id] ? { ...m, playtimeMinutes: own[m.id].minutes, lastPlayed: own[m.id].lastPlayed,
    playtimeCounted: own[m.id].counted, playtimeEarlier: own[m.id].earlier } : m);
  const copies = lib.games.concat(manual).slice().sort((a, b) => !!b.steamAppId - !!a.steamAppId);
  const groups = new Map(), keyOfName = new Map();
  for (const c of copies) {
    const n = normTitle(c.name);
    const key = c.steamAppId ? `a${c.steamAppId}` : (keyOfName.get(n) || `n${n}`);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
    if (!keyOfName.has(n)) keyOfName.set(n, key);
  }
  titleOf = new Map();
  titles = [...groups.entries()].map(([key, cs]) => {
    cs.sort((a, b) => isInstalled(b) - isInstalled(a) || launcherRank(a) - launcherRank(b));
    const p = cs[0];
    const pick = f => cs.map(f).find(v => v != null && !(Array.isArray(v) && !v.length));
    const t = {
      id: cs.length === 1 ? p.id : `title:${key}`, key, name: p.name, launcher: p.launcher, copies: cs,
      installed: cs.some(isInstalled),
      playtimeMinutes: titleMinutes(cs) || null,
      lastPlayed: Math.max(0, ...cs.map(c => c.lastPlayed || 0)) || null,
      owners: [...new Set(cs.flatMap(c => (c.launcher === 'steam' && c.owners) || []))],
      // The installed copy's art wins (it has the hero and logo), any copy fills the gaps.
      art: Object.assign({}, ...cs.map(c => c.art || {}).reverse()),
      steamAppId: pick(c => c.steamAppId), tags: pick(c => c.tags) || [], released: pick(c => c.released),
      score: pick(c => c.score), scoreCount: pick(c => c.scoreCount),
      hiddenByDefault: cs.every(c => c.hiddenByDefault),
    };
    for (const c of cs) titleOf.set(c.id, t);
    return t;
  });
  // An EA game has another id once it's installed: the old one still leads to it.
  for (const t of titles) for (const c of t.copies) for (const id of c.alias || []) if (!titleOf.has(id)) titleOf.set(id, t);
}
// A game's play time over its copies. Ubisoft Connect and the EA app count every session of a game, also the ones
// started through Steam (those games run through their app from any store), so their total isn't added to another
// store's copy of the same game: the larger of the two counts.
function titleMinutes(cs) {
  const everywhere = c => (c.launcher === 'ubisoft' || c.launcher === 'ea') && c.playtimeFrom === 'launcher';
  const rest = cs.filter(c => !everywhere(c)).reduce((sum, c) => sum + (c.playtimeMinutes || 0), 0);
  return Math.max(rest, ...cs.filter(everywhere).map(c => c.playtimeMinutes || 0));
}
// Favourites, collections and hidden games match a game by any of its ids. A game's own id changes when a copy in
// another launcher comes or goes, so what's saved is every id that stays put: each copy's id and the title's key.
const copyIds = t => t.copies.flatMap(c => [c.id, ...(c.alias || [])]);
const idsOf = t => [t.id, `title:${t.key}`, ...copyIds(t)];
const keepIds = t => [...new Set([`title:${t.key}`, ...copyIds(t)])];
const launcherNames = t => [...new Set(t.copies.map(c => lib.launchers[c.launcher]))].join(' + ');
const activeCopy = t => t.copies.find(c => c.id === state.copy[t.id]) || t.copies[0];

// ---------- derived data ----------
function isHidden(t) {
  if (idsOf(t).some(id => prefs.hidden.includes(id))) return true;
  return t.hiddenByDefault && !idsOf(t).some(id => prefs.shown.includes(id));
}
const isFav = t => idsOf(t).some(id => prefs.favorites.includes(id));
const inCollection = (t, col) => col.rules ? fitsRules(t, col.rules) : idsOf(t).some(id => col.ids.includes(id));
// Smart collections (Preferences › Library, off by default) are saved Library filters with a name: they fill
// themselves. They show wherever collections do, after yours; you can't put games in them by hand.
const shownCollections = () => [...prefs.collections, ...(prefs.smartCollections ? prefs.smart || [] : [])];
const findCollection = name => shownCollections().find(c => c.name === name);
function fitsRules(t, r) {
  if (isHidden(t)) return false;
  const inner = r.collection && prefs.collections.find(c => c.name === r.collection);
  return (r.scope !== 'installed' || isInstalled(t))
    && (!r.lines?.length || t.copies.some(c => r.lines.includes(c.launcher)))
    && (!r.accounts?.length || owners(t).some(sid => r.accounts.includes(sid)))
    && (!r.genre || t.tags.includes(r.genre))
    && (!inner || inCollection(t, inner))
    && (!r.query || t.name.toLowerCase().includes(r.query.toLowerCase()))
    && (!r.special || !SPECIAL[r.special] || SPECIAL[r.special][1](t));
}
// What a smart collection is made of, in words (its row on Home, the dialog).
function rulesSay(r) {
  return [r.scope === 'installed' ? 'installed' : null, r.lines?.length ? r.lines.map(l => lib.launchers[l] || l).join(' or ') : null,
    r.genre, r.collection ? `in ${r.collection}` : null, r.query ? `“${r.query}”` : null, r.special && SPECIAL[r.special]?.[0],
    r.accounts?.length ? r.accounts.map(accountName).join(' or ') : null].filter(Boolean).join(' · ') || 'every game';
}

// Steam accounts: who owns a game, and whether PLAY has to switch Steam to another account first.
const accounts = () => lib.steamAccounts || [];
const accountName = sid => (accounts().find(a => a.steamId === sid) || {}).name || 'another account';
const owners = g => g.copies ? g.owners : ((g.launcher === 'steam' && g.owners) || []);
const libraryFiltered = () => !!(state.query.trim() || state.lines.size || state.accounts.size || state.genre || state.collection || state.special);
function visibleGames() {
  const q = state.query.trim().toLowerCase();
  const col = state.collection && findCollection(state.collection);
  return titles.filter(t =>
    (state.showHidden || !isHidden(t)) &&
    (prefs.scope === 'all' || isInstalled(t)) &&
    (!state.accounts.size || owners(t).some(sid => state.accounts.has(sid))) &&
    (!state.lines.size || t.copies.some(c => state.lines.has(c.launcher))) &&
    (!state.genre || t.tags.includes(state.genre)) &&
    (!col || inCollection(t, col)) &&
    (!q || t.name.toLowerCase().includes(q)) &&
    (!state.special || SPECIAL[state.special][1](t)));
}
function sorted(games, how) {
  const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  const list = games.slice();
  if (how === 'name') return list.sort(byName);
  if (how === 'launcher') return list.sort((a, b) => a.launcher.localeCompare(b.launcher) || byName(a, b));
  if (how === 'played') return list.sort((a, b) => (b.playtimeMinutes || 0) - (a.playtimeMinutes || 0) || byName(a, b));
  if (how === 'score') return list.sort((a, b) => (b.score || 0) - (a.score || 0) || byName(a, b));
  // Recently played: installed games first, then the rest, each newest first.
  return list.sort((a, b) => isInstalled(b) - isInstalled(a) || (b.lastPlayed || 0) - (a.lastPlayed || 0) || byName(a, b));
}
// A game's genre, from its tags: the first that names a kind of game (store tags also say "Multiplayer", "Pirates"...).
const GENRES = new Set(['Action-Adventure', 'Action RPG', 'RPG', 'JRPG', 'CRPG', 'MMORPG', 'Strategy', 'Turn-Based Strategy', 'RTS', 'Grand Strategy',
  '4X', 'Simulation', 'Racing', 'Sports', 'FPS', 'Shooter', 'Third-Person Shooter', 'Looter Shooter', 'Hero Shooter', 'Tactical', 'Battle Royale',
  'Open World', 'Survival', 'Survival Horror', 'Horror', 'Puzzle', 'Platformer', 'Metroidvania', 'Fighting', 'Beat \'em up', 'Hack and Slash',
  'Roguelike', 'Roguelite', 'Souls-like', 'Stealth', 'Sandbox', 'City Builder', 'Colony Sim', 'Farming Sim', 'Card Game', 'Deckbuilding',
  'Visual Novel', 'Point & Click', 'Rhythm', 'Party Game', 'Tower Defense', 'MOBA', 'Bullet Hell', 'Incremental', 'Idler', 'Walking Simulator']);
const LOOSE_GENRES = ['Action', 'Adventure', 'Casual'];
const genreOf = t => (t.tags || []).find(g => GENRES.has(g)) || (t.tags || []).find(g => LOOSE_GENRES.includes(g)) || null;
const findGame = id => titles.find(t => t.id === id) || titleOf.get(id);
// The library entry for a store game, so the Store can say "you own this" and link to it.
// Remembers what make() built until one of deps() changes (by identity), so pages that ask the same
// question for every game don't scan the whole library or store each time.
function memo(deps, make) {
  let last = null, value;
  return () => {
    const d = deps();
    if (!last || d.some((x, i) => x !== last[i])) { last = d; value = make(); }
    return value;
  };
}
const libraryIndex = memo(() => [titles], () => {
  const byApp = new Map(), byName = new Map();
  for (const t of titles) {
    if (t.steamAppId && !byApp.has(t.steamAppId)) byApp.set(t.steamAppId, t);
    const n = normTitle(t.name);
    if (!byName.has(n)) byName.set(n, t);
  }
  return { byApp, byName };
});
function libraryTitleFor(sg) {
  const { byApp, byName } = libraryIndex();
  return (sg.steamAppId && byApp.get(sg.steamAppId)) || byName.get(normTitle(sg.title)) || null;
}
// Whether you own a Store game: from your library as it is now (a game bought since the prices were fetched
// counts, a removed account's games don't). Before the library has loaded, what the Store said.
const ownedNow = memo(() => [lib], () => ({
  launchers: new Set(lib.games.map(g => g.launcher)),
  accounts: (lib.steamAccounts || []).map(a => a.name).filter(Boolean),
}));
function ownsOf(sg) {
  const was = sg.owned || [];
  if (!lib.games.length) return was;
  const { launchers, accounts: names } = ownedNow();
  const still = was.filter(o => o.launcher === 'steam'
    ? names.length && (!/\(/.test(o.label || '') || (o.label.match(/\((.*)\)/)?.[1] || '').split(', ').some(n => names.includes(n)))
    : launchers.has(o.launcher));
  if (still.length) return still;
  const t = libraryTitleFor(sg);
  return t ? [{ launcher: t.copies[0]?.launcher, label: launcherNames(t) }] : [];
}

// ---------- art ----------
function coverArt(g) {
  const a = g.art || {};
  const own = customCover(g);
  if (own) return `<img src="${esc(own)}" alt="" loading="lazy">`;
  if (a.cover) return `<img src="${esc(a.cover)}" alt="" loading="lazy">`;
  if (a.header) return `<img src="${esc(a.header)}" alt="" loading="lazy">`;
  if (a.icon) return `<div class="fallback-art"><img class="icon" src="${esc(a.icon)}" alt=""><span class="t">${esc(g.name)}</span></div>`;
  return `<div class="fallback-art"><span class="initials">${esc(initials(g.name))}</span><span class="t">${esc(g.name)}</span></div>`;
}

// ---------- launchers, friends, DLC sales and disk space ----------
const LAUNCHER_SHORT = { steam: 'Steam', epic: 'Epic', gog: 'GOG', ubisoft: 'Ubisoft', ea: 'EA', battlenet: 'Battle.net', rockstar: 'Rockstar', xbox: 'Xbox', manual: 'Own' };
// Launcher logos: one-colour marks from Simple Icons (CC0).
const LOGO = {
  steam: 'M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z',
  epic: 'M3.537 0C2.165 0 1.66.506 1.66 1.879V18.44a4.262 4.262 0 00.02.433c.031.3.037.59.316.92.027.033.311.245.311.245.153.075.258.13.43.2l8.335 3.491c.433.199.614.276.928.27h.002c.314.006.495-.071.928-.27l8.335-3.492c.172-.07.277-.124.43-.2 0 0 .284-.211.311-.243.28-.33.285-.621.316-.92a4.261 4.261 0 00.02-.434V1.879c0-1.373-.506-1.88-1.878-1.88zm13.366 3.11h.68c1.138 0 1.688.553 1.688 1.696v1.88h-1.374v-1.8c0-.369-.17-.54-.523-.54h-.235c-.367 0-.537.17-.537.539v5.81c0 .369.17.54.537.54h.262c.353 0 .523-.171.523-.54V8.619h1.373v2.143c0 1.144-.562 1.71-1.7 1.71h-.694c-1.138 0-1.7-.566-1.7-1.71V4.82c0-1.144.562-1.709 1.7-1.709zm-12.186.08h3.114v1.274H6.117v2.603h1.648v1.275H6.117v2.774h1.74v1.275h-3.14zm3.816 0h2.198c1.138 0 1.7.564 1.7 1.708v2.445c0 1.144-.562 1.71-1.7 1.71h-.799v3.338h-1.4zm4.53 0h1.4v9.201h-1.4zm-3.13 1.235v3.392h.575c.354 0 .523-.171.523-.54V4.965c0-.368-.17-.54-.523-.54zm-3.74 10.147a1.708 1.708 0 01.591.108 1.745 1.745 0 01.49.299l-.452.546a1.247 1.247 0 00-.308-.195.91.91 0 00-.363-.068.658.658 0 00-.28.06.703.703 0 00-.224.163.783.783 0 00-.151.243.799.799 0 00-.056.299v.008a.852.852 0 00.056.31.7.7 0 00.157.245.736.736 0 00.238.16.774.774 0 00.303.058.79.79 0 00.445-.116v-.339h-.548v-.565H7.37v1.255a2.019 2.019 0 01-.524.307 1.789 1.789 0 01-.683.123 1.642 1.642 0 01-.602-.107 1.46 1.46 0 01-.478-.3 1.371 1.371 0 01-.318-.455 1.438 1.438 0 01-.115-.58v-.008a1.426 1.426 0 01.113-.57 1.449 1.449 0 01.312-.46 1.418 1.418 0 01.474-.309 1.58 1.58 0 01.598-.111 1.708 1.708 0 01.045 0zm11.963.008a2.006 2.006 0 01.612.094 1.61 1.61 0 01.507.277l-.386.546a1.562 1.562 0 00-.39-.205 1.178 1.178 0 00-.388-.07.347.347 0 00-.208.052.154.154 0 00-.07.127v.008a.158.158 0 00.022.084.198.198 0 00.076.066.831.831 0 00.147.06c.062.02.14.04.236.061a3.389 3.389 0 01.43.122 1.292 1.292 0 01.328.17.678.678 0 01.207.24.739.739 0 01.071.337v.008a.865.865 0 01-.081.382.82.82 0 01-.229.285 1.032 1.032 0 01-.353.18 1.606 1.606 0 01-.46.061 2.16 2.16 0 01-.71-.116 1.718 1.718 0 01-.593-.346l.43-.514c.277.223.578.335.9.335a.457.457 0 00.236-.05.157.157 0 00.082-.142v-.008a.15.15 0 00-.02-.077.204.204 0 00-.073-.066.753.753 0 00-.143-.062 2.45 2.45 0 00-.233-.062 5.036 5.036 0 01-.413-.113 1.26 1.26 0 01-.331-.16.72.72 0 01-.222-.243.73.73 0 01-.082-.36v-.008a.863.863 0 01.074-.359.794.794 0 01.214-.283 1.007 1.007 0 01.34-.185 1.423 1.423 0 01.448-.066 2.006 2.006 0 01.025 0zm-9.358.025h.742l1.183 2.81h-.825l-.203-.499H8.623l-.198.498h-.81zm2.197.02h.814l.663 1.08.663-1.08h.814v2.79h-.766v-1.602l-.711 1.091h-.016l-.707-1.083v1.593h-.754zm3.469 0h2.235v.658h-1.473v.422h1.334v.61h-1.334v.442h1.493v.658h-2.255zm-5.3.897l-.315.793h.624zm-1.145 5.19h8.014l-4.09 1.348z',
  gog: 'M7.15 15.24H4.36a.4.4 0 0 0-.4.4v2c0 .21.18.4.4.4h2.8v1.32h-3.5c-.56 0-1.02-.46-1.02-1.03v-3.39c0-.56.46-1.02 1.03-1.02h3.48v1.32zM8.16 11.54c0 .58-.47 1.05-1.05 1.05H2.63v-1.35h3.78a.4.4 0 0 0 .4-.4V6.39a.4.4 0 0 0-.4-.4H4.39a.4.4 0 0 0-.41.4v2.02c0 .23.18.4.4.4H6v1.35H3.68c-.58 0-1.05-.46-1.05-1.04V5.68c0-.57.47-1.04 1.05-1.04H7.1c.58 0 1.05.47 1.05 1.04v5.86zM21.36 19.36h-1.32v-4.12h-.93a.4.4 0 0 0-.4.4v3.72h-1.33v-4.12h-.93a.4.4 0 0 0-.4.4v3.72h-1.33v-4.42c0-.56.46-1.02 1.03-1.02h5.61v5.44zM21.37 11.54c0 .58-.47 1.05-1.05 1.05h-4.48v-1.35h3.78a.4.4 0 0 0 .4-.4V6.39a.4.4 0 0 0-.4-.4h-2.03a.4.4 0 0 0-.4.4v2.02c0 .23.18.4.4.4h1.62v1.35H16.9c-.58 0-1.05-.46-1.05-1.04V5.68c0-.57.47-1.04 1.05-1.04h3.43c.58 0 1.05.47 1.05 1.04v5.86zM13.72 4.64h-3.44c-.58 0-1.04.47-1.04 1.04v3.44c0 .58.46 1.04 1.04 1.04h3.44c.57 0 1.04-.46 1.04-1.04V5.68c0-.57-.47-1.04-1.04-1.04m-.3 1.75v2.02a.4.4 0 0 1-.4.4h-2.03a.4.4 0 0 1-.4-.4V6.4c0-.22.17-.4.4-.4H13c.23 0 .4.18.4.4zM12.63 13.92H9.24c-.57 0-1.03.46-1.03 1.02v3.39c0 .57.46 1.03 1.03 1.03h3.39c.57 0 1.03-.46 1.03-1.03v-3.39c0-.56-.46-1.02-1.03-1.02m-.3 1.72v2a.4.4 0 0 1-.4.4v-.01H9.94a.4.4 0 0 1-.4-.4v-1.99c0-.22.18-.4.4-.4h2c.22 0 .4.18.4.4zM23.49 1.1a1.74 1.74 0 0 0-1.24-.52H1.75A1.74 1.74 0 0 0 0 2.33v19.34a1.74 1.74 0 0 0 1.75 1.75h20.5A1.74 1.74 0 0 0 24 21.67V2.33c0-.48-.2-.92-.51-1.24m0 20.58a1.23 1.23 0 0 1-1.24 1.24H1.75A1.23 1.23 0 0 1 .5 21.67V2.33a1.23 1.23 0 0 1 1.24-1.24h20.5a1.24 1.24 0 0 1 1.24 1.24v19.34z',
  ubisoft: 'M23.561 11.988C23.301-.304 6.954-4.89.656 6.634c.282.206.661.477.943.672a11.747 11.747 0 00-.976 3.067 11.885 11.885 0 00-.184 2.071C.439 18.818 5.621 24 12.005 24c6.385 0 11.556-5.17 11.556-11.556v-.455zm-20.27 2.06c-.152 1.246-.054 1.636-.054 1.788l-.282.098c-.108-.206-.37-.932-.488-1.908C2.163 10.308 4.7 6.96 8.57 6.33c3.544-.52 6.937 1.68 7.728 4.758l-.282.098c-.087-.087-.228-.336-.77-.878-4.281-4.281-11.002-2.32-11.956 3.74zm11.002 2.081a3.145 3.145 0 01-2.59 1.355 3.15 3.15 0 01-3.155-3.155 3.159 3.159 0 012.927-3.144c1.018-.043 1.972.51 2.416 1.398a2.58 2.58 0 01-.455 2.95c.293.205.575.4.856.595zm6.58.12c-1.669 3.782-5.106 5.766-8.77 5.712-7.034-.347-9.083-8.466-4.38-11.393l.207.206c-.076.108-.358.325-.791 1.182-.51 1.041-.672 2.081-.607 2.732.369 5.67 8.314 6.83 11.045 1.214C21.057 8.217 11.822.401 3.626 6.374l-.184-.184C5.599 2.808 9.816 1.3 13.837 2.309c6.147 1.55 9.453 7.956 7.035 13.94z',
  ea: 'M16.635 6.162l-5.928 9.377H4.24l1.508-2.3h4.024l1.474-2.335H2.264L.79 13.239h2.156L0 17.84h12.072l4.563-7.259 1.652 2.66h-1.401l-1.473 2.299h4.347l1.473 2.3H24zm-11.461.107L3.7 8.604l9.52-.035 1.474-2.3z',
  battlenet: 'M18.94 8.296C15.9 6.892 11.534 6 7.426 6.332c.206-1.36.714-2.308 1.548-2.508 1.148-.275 2.4.48 3.594 1.854.782.102 1.71.28 2.355.429C12.747 2.013 9.828-.282 7.607.565c-1.688.644-2.553 2.97-2.448 6.094-2.2.468-3.915 1.3-5.013 2.495-.056.065-.181.227-.137.305.034.058.146-.008.194-.04 1.274-.89 2.904-1.373 5.027-1.676.303 3.333 1.713 7.56 4.055 10.952-1.28.502-2.356.536-2.946-.087-.812-.856-.784-2.318-.19-4.04a26.764 26.764 0 0 1-.807-2.254c-2.459 3.934-2.986 7.61-1.143 9.11 1.402 1.14 3.847.725 6.502-.926 1.505 1.672 3.083 2.74 4.667 3.094.084.015.287.043.332-.034.034-.06-.08-.124-.131-.149-1.408-.657-2.64-1.828-3.964-3.515 2.735-1.929 5.691-5.263 7.457-8.988 1.076.86 1.64 1.773 1.398 2.595-.336 1.131-1.615 1.84-3.403 2.185a27.697 27.697 0 0 1-1.548 1.826c4.634.16 8.08-1.22 8.458-3.565.286-1.786-1.295-3.696-4.053-5.17.696-2.139.832-4.04.346-5.588-.029-.08-.106-.27-.196-.27-.068 0-.067.13-.063.187.135 1.547-.263 3.2-1.062 5.19zm-8.533 9.869c-1.96-3.145-3.09-6.849-3.082-10.594 3.702-.124 7.474.748 10.714 2.627-1.743 3.269-4.385 6.1-7.633 7.966h.001z',
  rockstar: 'M5.971 6.816h3.241c1.469 0 2.741-.448 2.741-2.084 0-1.3-1.117-1.576-2.19-1.576H6.748l-.777 3.66Zm12.834 8.753h5.168l-4.664 3.228.755 5.087-4.041-3.07L10.599 24l2.536-5.392s-2.95-3.075-2.947-3.075c-.198-.262-.265-.936-.265-1.226 0-.367.024-.739.049-1.134.028-.451.058-.933.058-1.476 0-1.338-.59-2.038-2.036-2.038H5.283l-1.18 5.525H.026L3.269 0h7.672c2.852 0 5.027.702 5.027 3.936 0 2.276-1.12 3.894-3.592 4.233v.045c1.162.276 1.598 1.062 1.598 2.527 0 .585-.018 1.098-.034 1.581-.015.428-.03.834-.03 1.243 0 .525.137 1.382.48 1.968h.567l3.028-5.06.82 5.096Zm-1.233-2.948-2.187 3.654h-3.457l2.103 2.189-1.73 3.672 3.777-2.218 2.976 2.263-.553-3.731 3.093-2.139h-3.43l-.592-3.69Z',
  xbox: 'M4.102 21.033C6.211 22.881 8.977 24 12 24c3.026 0 5.789-1.119 7.902-2.967 1.877-1.912-4.316-8.709-7.902-11.417-3.582 2.708-9.779 9.505-7.898 11.417zm11.16-14.406c2.5 2.961 7.484 10.313 6.076 12.912C23.002 17.48 24 14.861 24 12.004c0-3.34-1.365-6.362-3.57-8.536 0 0-.027-.022-.082-.042-.063-.022-.152-.045-.281-.045-.592 0-1.985.434-4.805 3.246zM3.654 3.426c-.057.02-.082.041-.086.042C1.365 5.642 0 8.664 0 12.004c0 2.854.998 5.473 2.661 7.533-1.401-2.605 3.579-9.951 6.08-12.91-2.82-2.813-4.216-3.245-4.806-3.245-.131 0-.223.021-.281.046v-.002zM12 3.551S9.055 1.828 6.755 1.746c-.903-.033-1.454.295-1.521.339C7.379.646 9.659 0 11.984 0H12c2.334 0 4.605.646 6.766 2.085-.068-.046-.615-.372-1.52-.339C14.946 1.828 12 3.545 12 3.545v.006z',
};
const launcherIcon = l => LOGO[l]
  ? `<svg class="li" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${LOGO[l]}"/></svg>`
  : `<svg class="li" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5h6l2 2h9v9h-17z"/></svg>`;
const launcherBadge = t => {
  const ls = [...new Set((t.copies || [t]).map(c => c.launcher))];
  const label = ls.map(l => lib.launchers[l] || LAUNCHER_SHORT[l] || l).join(', ');
  return `<span class="lbadge" role="img" aria-label="${esc(label)}" title="${esc(label)}">${ls.map(l => `<i style="${lineVar(l)}">${launcherIcon(l)}</i>`).join('')}</span>`;
};
const sizeOf = t => Math.max(0, ...t.copies.map(c => c.sizeBytes || 0)) || null;
const friendsOwning = appid => (appid && (lib.friendOwners || {})[appid] || []).map(i => lib.friends[i]).filter(Boolean);
const friendsIn = appid => (lib.friends || []).filter(f => f.playing && String(f.playing.appid) === String(appid));
const dlcSalesOf = t => (t.steamAppId && (lib.dlcSales || {})[t.steamAppId]) || [];
// A Steam game's DLC as Store games, with prices at every store, asked for the first time one of its pages opens
// (Steam says which DLC a game has, so other games have none): Steam app id -> ids, null while asking.
const dlcLists = new Map();
const dlcListOf = appid => (appid && dlcLists.get(String(appid))?.map(id => store?.games[id] || liveGames.get(id)).filter(Boolean)) || null;
async function askDlc(appid, then) {
  if (!host.inApp || !appid || dlcLists.has(String(appid))) return;
  dlcLists.set(String(appid), null);
  const found = await host.dlcFor(appid).catch(() => null);
  if (!found) return dlcLists.delete(String(appid));  // asked again the next time
  for (const g of found) {
    if (!liveGames.has(g.id)) liveGames.set(g.id, g);
    if (store && !store.games[g.id]) store.games[g.id] = g;
  }
  // On sale first, then what's for sale, cheapest first; what no store sells goes last.
  const sorted = found.map(g => store?.games[g.id] || g).sort((a, b) => {
    const x = bestDeal(a), y = bestDeal(b);
    return !x - !y || (y?.cut > 0) - (x?.cut > 0) || (x?.price ?? 0) - (y?.price ?? 0);
  });
  dlcLists.set(String(appid), sorted.map(g => g.id));
  if (found.length) then();
}
// That star as it is now, wherever the DLC is on the page.
function drawDlcWish(sg) {
  const on = isWished(sg.id);
  for (const btn of document.querySelectorAll(`#main [data-wish-dlc="${CSS.escape(sg.id)}"]`)) {
    btn.setAttribute('aria-pressed', on);
    btn.setAttribute('aria-label', `${on ? 'Remove from wishlist' : 'Add to wishlist'}: ${sg.title}`);
    btn.title = on ? 'On your wishlist' : 'Add to wishlist';
    btn.innerHTML = on ? ICON.star : ICON.starLine;
  }
}
// The star next to a DLC (the wishlist lives with the Store's prices, which may not have loaded yet on a game page).
async function wishDlc(btn) {
  const id = btn.dataset.wishDlc;
  if (!store && !(await loadStoreQuiet())) return toast('Junction couldn’t load prices right now. Try again in a minute.');
  const sg = store.games[id] || liveGames.get(id);
  if (!sg) return;
  store.games[id] ||= sg;
  setWished(id, !isWished(id));
  const on = isWished(id);
  drawDlcWish(sg);
  if (on) popStar(btn);
  toast(on ? `Added ${sg.title} to your wishlist.` : `Removed ${sg.title} from your wishlist.`);
}
// A game's DLC: each opens its store page, and the star puts it on the wishlist.
// `first`: only that many until you ask for the rest.
const DLC_FIRST = 8;
function dlcRowsHtml(list, first = list.length) {
  const more = list.length > first + 2 ? list.length - first : 0;
  return `
    <h2>DLC · ${list.length}</h2>
    <div class="dlc-list">${list.map((sg, i) => {
      const d = bestDeal(sg), on = isWished(sg.id);
      return `
      <div class="dlc-row"${more && i >= first ? ' hidden' : ''}>
        <button class="dlc" data-price="${esc(sg.id)}"><span class="n">${esc(sg.title)}</span>${d?.cut > 0 ? `<span class="cut">-${d.cut}%</span><span class="was">${money(d.regular)}</span>` : '<span class="cut"></span><span class="was"></span>'}<b>${d ? money(d.price) : 'Not for sale'}</b></button>
        <button class="pill round dlc-wish" data-wish-dlc="${esc(sg.id)}" aria-pressed="${on}" aria-label="${on ? 'Remove from wishlist' : 'Add to wishlist'}: ${esc(sg.title)}" title="${on ? 'On your wishlist' : 'Add to wishlist'}">${on ? ICON.star : ICON.starLine}</button>
      </div>`;
    }).join('')}</div>${more ? `<button class="btn dlc-more" data-dlc-more>Show all ${list.length}</button>` : ''}`;
}
// The developer's latest Steam announcements; patch notes count as an update.
const newsOf = t => (t && t.steamAppId && (lib.news || {})[t.steamAppId]) || [];
const NEWS_DAYS = 21, UPDATED_DAYS = 7;  // the game's own panel; Home's "Recently updated" row
function latestNews(t, days = NEWS_DAYS) {
  const fresh = newsOf(t).filter(x => Date.now() / 1000 - x.date < days * 864e2);
  return fresh.find(x => x.patch) || fresh[0] || null;
}
const newsKind = x => x.patch ? 'Patch notes' : 'News';
function newsHtml(t) {
  return `<section class="news" aria-label="News">${newsOf(t).map(x => `
    <a class="news-item" href="${esc(x.url)}" target="_blank" rel="noopener">
      <span class="when"><i class="${x.patch ? 'patch' : ''}">${newsKind(x)}</i>${esc(when(x.date))}</span>
      <b>${esc(x.title)}</b>
      ${x.text ? `<span class="txt">${esc(x.text)}</span>` : ''}
      <span class="more">Read it on Steam ↗</span>
    </a>`).join('')}</section>
    <p class="note">The developer's own announcements on Steam${host.inApp ? '' : ', as of the last scan'}.</p>`;
}
// "No games match" and friends: a short title, one line, and a way out.
const emptyState = (icon, title, text, actions = '') => `
  <div class="empty-card">${icon ? `<span class="ei">${icon}</span>` : ''}<b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}${actions ? `<div class="btns">${actions}</div>` : ''}</div>`;
const avatar = f => f.avatar ? `<img class="face" src="${esc(f.avatar)}" alt="" title="${esc(f.name)}">` : `<span class="face" title="${esc(f.name)}">${esc(initials(f.name))}</span>`;
// "Alex, Sam and 3 more own this" with their pictures.
function friendsLine(appid) {
  const own = friendsOwning(appid), playing = friendsIn(appid);
  if (!own.length && !playing.length) return '';
  const names = list => list.length <= 2 ? list.map(f => f.name).join(' and ') : `${list[0].name}, ${list[1].name} and ${list.length - 2} more`;
  return `<p class="friends-line"><span class="faces">${[...new Set([...playing, ...own])].slice(0, 4).map(avatar).join('')}</span>
    <span>${playing.length ? `<b>${esc(names(playing))} ${playing.length > 1 ? 'are' : 'is'} playing now</b>${own.length ? ' · ' : ''}` : ''}${own.length ? `${esc(names(own))} ${own.length > 1 ? 'own' : 'owns'} this` : ''}</span></p>`;
}
// Store games in the same series as a game you own (a sequel, prequel or spin-off) that are on sale and you don't own.
const seriesKey = name => normTitle(name).replace(/\b(\d+|ii|iii|iv|v|vi|vii|viii|ix|x)\b.*$/, '').split(' ').slice(0, 3).join(' ').trim();
// Store games on sale that you don't own, by series, biggest discount first.
const seriesOnSale = memo(() => [store, titles, [...shopsNow()].join()], () => {
  const bySeries = new Map();
  for (const sg of Object.values(store.games)) {
    if (ownsOf(sg).length || !(bestDeal(sg)?.cut > 0) || libraryTitleFor(sg)) continue;
    const k = seriesKey(sg.title);
    if (!bySeries.has(k)) bySeries.set(k, []);
    bySeries.get(k).push(sg);
  }
  for (const list of bySeries.values()) list.sort((a, b) => bestDeal(b).cut - bestDeal(a).cut);
  return bySeries;
});
function seriesSales(t) {
  if (!store) return [];
  const k = seriesKey(t.name);
  if (k.length < 4) return [];
  const base = editionBase(t.name);
  return (seriesOnSale().get(k) || []).filter(sg => editionBase(sg.title) !== base);
}
// Small "DLC -60%" / "Series -75%" badges on Library covers, added once the data is there.
function paintSaleBadges() {
  if (state.view.name !== 'library') return;
  for (const el of document.querySelectorAll('#main .lgrid .tile[data-focus], #main .lrow[data-focus]')) {
    if (el.querySelector('.sale')) continue;
    const t = findGame(el.dataset.focus);
    if (!t) continue;
    const dlc = dlcSalesOf(t), series = seriesSales(t);
    const label = dlc.length ? `DLC -${dlc[0].cut}%` : series.length ? `Series -${bestDeal(series[0]).cut}%` : '';
    if (!label) continue;
    const tip = dlc.length ? `${dlc.length} DLC on sale on Steam` : `${series[0].title} is on sale`;
    (el.querySelector('.art') || el.querySelector('.n')).insertAdjacentHTML('beforeend', `<span class="sale" title="${esc(tip)}">${esc(label).replace(/-\d+%/, '<i>$&</i>')}</span>`);
  }
}

