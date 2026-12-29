// ---------- Ctrl+K: search your library, the store and Junction's actions in one box ----------
let storePromise = null;
function loadStoreQuiet() {
  if (store) return Promise.resolve(store);
  storePromise ||= host.store().then(s => { store = withWishStubs(s); pricesForGone().then(checkDeals); return store; })
    .catch(() => { storePromise = null; return null; });
  return storePromise;
}
// Games a search found outside the Store's list, kept when the Store refreshes (a price page may show one).
const liveGames = new Map();
// Wishlist games that aren't in the Store's list (they left it, or a search found them): ask for today's prices, so
// they still show what they cost, and a sale on them gets its notice too.
async function pricesForGone() {
  if (!host.inApp || !store) return;
  const gone = Object.values(store.games).filter(sg => (sg.gone || (liveGames.has(sg.id) && prefs.wishlist.includes(sg.id))) && !sg.priced);
  if (!gone.length) return;
  gone.forEach(sg => { sg.priced = true; });
  const got = await host.prices(gone.map(sg => sg.id)).catch(() => null);
  if (!got) { gone.forEach(sg => { sg.priced = false; }); return; }
  let changed = false;
  for (const sg of gone) {
    const p = got[sg.id];
    if (p && p.deals.length) { sg.deals = p.deals; sg.historyLow = p.historyLow; changed = true; }
  }
  if (changed && ['store', 'wishlist', 'browse', 'price'].includes(state.view.name)) redrawWhenFree($('#main').scrollTop);
}
// Prices come for the ~850 games in the Store's list. A game you put on your wishlist that has since left that
// list (the sale ended, it dropped out of the top) stays on your Wishlist from what was saved when you added it.
// Also leaves out giveaways that have already ended (an older saved Store can still have them).
const wishInfoOf = sg => ({ title: sg.title, image: sg.image || null, steamAppId: sg.steamAppId || null, tags: (sg.tags || []).slice(0, 6),
                            ...(sg.dlc ? { dlc: true } : {}) });
function withWishStubs(s) {
  if (!s || !s.games) return s;
  for (const [id, sg] of liveGames) if (!s.games[id]) { s.games[id] = sg; sg.priced = false; }  // its price is from before
  let saved = false;
  for (const id of prefs.wishlist) {
    const sg = s.games[id];
    if (sg && !prefs.wishInfo?.[id]) {
      (prefs.wishInfo ||= {})[id] = wishInfoOf(sg);
      saved = true;
    }
    const w = prefs.wishInfo?.[id];
    if (sg || !w) continue;
    s.games[id] = { id, title: w.title, image: w.image || null, steamAppId: w.steamAppId || null, tags: w.tags || [],
                    deals: [], owned: [], historyLow: null, gone: true, ...(w.dlc ? { dlc: true } : {}) };
  }
  if (saved) savePrefs();
  const now = Date.now() / 1000;
  if (Array.isArray(s.free)) s.free = s.free.filter(f => !f.until || f.until > now);
  return s;
}
const storeHits = (q, n) => !store ? [] : Object.values(store.games)
  .filter(sg => sg.title.toLowerCase().includes(q) && !ownsOf(sg).length && bestDeal(sg))
  .sort((a, b) => (a.rank || 9e9) - (b.rank || 9e9)).slice(0, n);
const paletteActions = () => [
  ['Go home', () => goHome()],
  ['Go to Library', () => go({ name: 'library' })],
  ['Go to Store', () => go({ name: 'store' })],
  ['Browse every store game', () => presetBrowse('')],
  ['Go to Wishlist', () => go({ name: 'wishlist' })],
  ['Go to Stats', () => go({ name: 'stats' })],
  [`Your ${recapYear()} in games`, () => yearRecap()],
  ['Show all games', () => { resetLibraryFilters(); prefs.scope = 'all'; go({ name: 'library' }); }],
  ['Rescan launchers', () => rescan()],
  ['Steam API keys', () => keysDialog('steam')],
  ['Prices key (IsThereAnyDeal)', () => keysDialog('prices')],
  ['Cover art key (SteamGridDB)', () => keysDialog('art')],
  ['Back up and restore', () => backupDialog()],
  ['Switch theme', () => $('#theme-btn').click()],
  ['Layout: large covers', () => { prefs.density = 'covers'; savePrefs(); render(); }],
  ['Layout: small covers', () => { prefs.density = 'compact'; savePrefs(); render(); }],
  ['Layout: list', () => { prefs.density = 'list'; savePrefs(); render(); }],
  ['New collection', () => collectionDialog(null)],
  ['Add a game by hand', () => addGameDialog()],
];
function openPalette() {
  closeMenu();
  $('#layer').innerHTML = `
    <div class="scrim top" id="scrim">
      <div class="palette" role="dialog" aria-modal="true" aria-label="Search everything">
        <label class="pal-input">
          ${ICON.search}
          <input id="pal-q" placeholder="Search your games, the store, or what to do" autocomplete="off" aria-controls="pal-results">
          <kbd>Esc</kbd>
        </label>
        <div class="pal-results" id="pal-results" role="listbox" aria-label="Results"></div>
        <div class="pal-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> choose</span><span><kbd>Enter</kbd> open</span><span><kbd>Ctrl</kbd> + <kbd>Enter</kbd> play</span></div>
      </div>
    </div>`;
  state.pal = { items: [], index: 0 };
  closeOnScrim();
  $('#pal-q').addEventListener('input', paletteResults);
  $('#pal-q').focus();
  paletteResults();
  if (!store) loadStoreQuiet().then(() => { if ($('#pal-q')) paletteResults(); });
}
function paletteResults() {
  const q = $('#pal-q').value.trim().toLowerCase();
  const items = [];
  const games = q ? sorted(titles.filter(t => !isHidden(t) && t.name.toLowerCase().includes(q)), 'recent').slice(0, 6)
                  : sorted(shownTitles().filter(t => t.lastPlayed && isInstalled(t)), 'recent').slice(0, 5);
  for (const t of games) items.push({ group: q ? 'Your games' : 'Recently played', t, label: t.name,
    sub: `${launcherNames(t)}${isInstalled(t) ? '' : ' · not installed'}`, run: () => open(t.id), play: () => startGame(t) });
  if (q) {
    if (!store) items.push({ group: 'Store', label: 'Loading the store…', sub: '', run: () => {} });
    for (const sg of storeHits(q, 5)) {
      const d = bestDeal(sg);
      items.push({ group: 'Store', sg, label: sg.title, sub: `${sg.dlc ? 'DLC · ' : ''}${money(d.price)} at ${shopName(d.shop)}${d.cut > 0 ? ` · −${d.cut}%` : ''}`,
                   run: () => go({ name: 'price', id: sg.id, from: 'store' }) });
    }
  }
  for (const [label, run] of paletteActions().filter(([l]) => !q || l.toLowerCase().includes(q)).slice(0, q ? 4 : 5)) {
    items.push({ group: 'Actions', label, sub: '', run });
  }
  state.pal = { items, index: 0 };
  $('.palette')?.classList.remove('moved');
  let html = '', last = '';
  items.forEach((it, i) => {
    if (it.group !== last) { html += `<div class="pal-group">${esc(it.group)}</div>`; last = it.group; }
    const thumb = it.t ? `<span class="pal-thumb">${coverArt(it.t)}</span>`
      : it.sg ? `<span class="pal-thumb wide">${storeImg(it.sg)}</span>` : `<span class="pal-thumb none">${ICON.chevron}</span>`;
    html += `
      <button class="pal-item" role="option" id="pal-${i}" data-pal="${i}" aria-selected="${i === 0}" ${it.t ? `style="${lineVar(it.t.launcher)}"` : ''}>
        ${thumb}<span class="pal-text"><b>${esc(it.label)}</b>${it.sub ? `<span>${esc(it.sub)}</span>` : ''}</span>
        ${it.play ? `<span class="pal-hint">${isInstalled(it.t) ? 'Play' : 'Install'}</span>` : ''}
      </button>`;
  });
  $('#pal-results').innerHTML = html || `<p class="note pal-empty">Nothing found${q ? ` for “${esc($('#pal-q').value.trim())}”` : ''}. Try part of the name.</p>`;
  $('#pal-q').setAttribute('aria-activedescendant', items.length ? 'pal-0' : '');
}
function palMove(d) {
  const p = state.pal;
  if (!p.items.length) return;
  p.index = (p.index + d + p.items.length) % p.items.length;
  document.querySelectorAll('.pal-item').forEach(el => el.setAttribute('aria-selected', String(Number(el.dataset.pal) === p.index)));
  $(`#pal-${p.index}`).scrollIntoView({ block: 'nearest' });
  $('#pal-q').setAttribute('aria-activedescendant', `pal-${p.index}`);
}
function palRun(i, play) {
  const it = state.pal.items[i];
  if (!it) return;
  closeLayer();
  (play && it.play ? it.play : it.run)();
}
// Library search also shows matching store games under your own.
async function fillStoreMatches(q) {
  await loadStoreQuiet();
  const box = $('#store-matches');
  if (!box || state.query.trim().toLowerCase() !== q) return;
  const hits = storeHits(q, 8);
  box.innerHTML = hits.length ? `
    <div class="section-head"><h2>In the store · ${hits.length}</h2><button class="link-btn" id="search-store">Search the whole store ›</button></div>
    <div class="deal-grid">${hits.map(dealCard).join('')}</div>` : '';
}

