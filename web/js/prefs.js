// ---------- per-viewer preferences (favourites, hidden games, collections, layout, theme) ----------
const PREFS_KEY = 'junction.prefs.v1';
// Which launcher's copy a game uses when you own it on several, first wins. Installed copies always go first.
const LAUNCHER_ORDER = ['steam', 'gog', 'epic', 'ubisoft', 'ea', 'battlenet', 'rockstar', 'xbox', 'manual'];
function loadPrefs(saved) {
  const defaults ={ favorites: [], hidden: [], shown: [], manual: [], sort: 'recent', scope: 'all',
                     wishlist: [], unwished: [], showOwned: false,
                     launcherOrder: LAUNCHER_ORDER.slice(), collections: [], density: 'covers', theme: 'dark',
                     layout: 'console', style: 'junction',
                     uninstalledOpen: true, showFilters: false, accountsOpen: false, playWith: {}, wishAdded: {}, wishSort: 'cut',
                     trailers: true, trailersFocus: true, perfectMoment: true, perfectSeen: {}, perfectDue: [], smartCollections: false, smart: [], statsCards: null, storeSections: null, homeSections: null, notInterested: [] };
  try {
    const start = { ...defaults }, p = Object.assign(defaults, saved || JSON.parse(localStorage.getItem(PREFS_KEY)) || {});
    // A list that isn't one (a file changed by hand, a damaged backup) would stop every page: start that one over.
    for (const k in start) {
      const list = Array.isArray(start[k]) || k === 'statsCards' || k === 'storeSections';
      if (list ? !Array.isArray(p[k]) && p[k] !== start[k] : start[k] && typeof start[k] === 'object' && (!p[k] || typeof p[k] !== 'object')) p[k] = start[k];
    }
    // Home's sections: a list for each layout.
    if (p.homeSections && (typeof p.homeSections !== 'object' || Array.isArray(p.homeSections))) p.homeSections = null;
    for (const l in p.homeSections || {}) if (!Array.isArray(p.homeSections[l])) p.homeSections[l] = null;
    for (const l of LAUNCHER_ORDER) {
      if (!p.launcherOrder.includes(l)) p.launcherOrder.splice(Math.min(LAUNCHER_ORDER.indexOf(l), p.launcherOrder.length), 0, l);
    }
    return p;
  }
  catch { return defaults; }
}
function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} keepSaved('prefs', prefs); }

// In the app, the preferences and covers are kept in files next to Junction's settings (preferences.json and
// covers.json): the page's own storage is only a quick copy for opening at once, and it can get cleared. At the start
// the files win; when there are none yet, what the page has is saved to them, so nothing made before is lost.
const savedSync = { ready: false, chain: Promise.resolve() };
function keepSaved(name, data) {
  if (!savedSync.ready) return;  // the files are read first (syncSaved), so a save can't put an older copy over them
  const copy = JSON.parse(JSON.stringify(data));  // as it is now, even when an earlier save is still going
  // One at a time, in order: the last change is the one that stays.
  savedSync.chain = savedSync.chain.then(() => window.pywebview.api.save_saved(name, copy)).catch(() => {});
}
async function syncSaved() {
  if (!host.inApp) return;
  let saved;
  try { saved = await window.pywebview.api.get_saved(); } catch { return; }
  if (!saved) return;
  const toFile = [];
  if ('prefs' in saved) {  // left out: the file couldn't be read just now, so the page keeps its copy
    if (saved.prefs) {
      prefs = loadPrefs(saved.prefs);
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
    } else toFile.push('prefs');
  }
  if ('covers' in saved) {
    if (saved.covers) {
      customCovers = saved.covers;
      try { localStorage.setItem(COVERS_KEY, JSON.stringify(customCovers)); } catch {}
    } else toFile.push('covers');
  }
  savedSync.ready = true;
  for (const name of toFile) keepSaved(name, name === 'prefs' ? prefs : customCovers);
  applyLook();
}

let lib = { games: [], launchers: {} };
let prefs = loadPrefs();
const state = { view: { name: 'home' }, query: '', lines: new Set(), accounts: new Set(), showHidden: false,
                genre: '', collection: '', showAll: false, copy: {},
                special: '', sort: prefs.libSort || 'name', focus: null, returnTo: 'home', scroll: {}, backFocus: {}, running: {}, opened: {}, achSid: {}, achFilter: 'all', achAll: false,
                shops: new Set(),
                browse: { q: '', genres: new Set(), maxPrice: '', onSale: false, sort: 'rank', limit: 60 } };
let store = null;  // price data, loaded the first time the Store or Wishlist opens

const THEMES = { dark: 'Dark', light: 'Light', system: 'Match Windows' };
// Layouts arrange the pages (each draws its own Home, Library and game page; the Store, Wishlist, Stats, menus
// and dialogs are shared). Styles are the look, and work with every layout: a style is CSS under
// html[data-style="…"]. Only a style with `themes` has light and dark versions; the others are always dark.
const LAYOUTS = {
  console: { name: 'Console', about: 'Big covers, made for a controller', home: () => renderHome(), library: () => renderLibrary(), game: g => renderGame(g) },
  classic: { name: 'Classic', about: 'Your games in a list on the left', home: () => renderClassic(), library: () => renderClassic(), game: () => renderClassic(),
             shown: () => (state.view.name === 'library' ? classicGame() : null) },
  big: { name: 'Big screen', about: 'For a TV: full screen, big covers in one row', home: () => renderBigHome(), library: () => renderLibrary(), game: g => renderGame(g) },
};
const STYLES = {
  junction: { name: 'Junction', about: 'The original look, light or dark', themes: true },
  glass: { name: 'Glass', about: 'Frosted panels over the artwork' },
  mono: { name: 'Monochrome', about: 'Black and white, no colour' },
  sharp: { name: 'Sharp', about: 'Cut corners and a bold accent' },
};
const layout = () => LAYOUTS[prefs.layout] || LAYOUTS.console;
const style = () => (STYLES[prefs.style] ? prefs.style : 'junction');
function applyLook() {
  document.documentElement.dataset.layout = LAYOUTS[prefs.layout] ? prefs.layout : 'console';
  document.documentElement.dataset.style = style();
  applyTheme();
  syncBigScreen();
}
// Big screen fills the screen and zooms the page to it; any other layout is a normal window again.
let bigFull = false;
function syncBigScreen(full) {
  const big = prefs.layout === 'big';
  if (!host.inApp || (full === undefined && big === syncBigScreen.was)) return;
  if (full === undefined && !big && syncBigScreen.was === undefined) { syncBigScreen.was = false; return; }
  syncBigScreen.was = big;
  return host.bigScreen(big, full).then(r => { if (r) bigFull = r.fullScreen; }).catch(() => {});
}
addEventListener('resize', () => {
  clearTimeout(syncBigScreen.t);
  if (prefs.layout === 'big') syncBigScreen.t = setTimeout(() => host.fitBigScreen().catch(() => {}), 250);
});
function applyTheme() {
  const theme = STYLES[style()].themes ? prefs.theme : 'dark';
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  const b = document.getElementById('theme-btn');
  if (b) { b.title = `Theme: ${THEMES[prefs.theme]}`; b.innerHTML = ICON[prefs.theme === 'system' ? 'auto' : prefs.theme === 'light' ? 'sun' : 'moon']; b.hidden = !STYLES[style()].themes; }
}

