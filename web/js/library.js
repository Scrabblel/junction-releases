// ---------- Library: every game, with filters, letters and an A–Z rail ----------
const SORTS = { name: 'Name', recent: 'Recently played', played: 'Most played', score: 'Best reviews', launcher: 'Launcher' };
// A filter button that opens a short list to pick one from, like Launchers and More: one look for every filter,
// and one a controller can move through (the browser's own drop-down lists don't follow the app's style).
function popPick(id, label, opts, cur, { on = false } = {}) {
  const open = state.pop === id;
  return `<div class="pop${open ? ' open' : ''}">
    <button class="fsel${on ? ' on' : ''}" data-pop="${id}" aria-expanded="${open}">${label}${ICON.chevron}</button>
    <div class="pop-panel pick" role="group">
      ${opts.map(([v, text, n]) => `<button class="pop-opt one" data-pick="${id}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}"><i></i>${text}<b>${n ?? ''}</b></button>`).join('')}
    </div></div>`;
}
// Picking from one of those lists: the list closes, and with keys or a controller you're back on its button.
function pickOption(id, v) {
  const byKeys = !!document.activeElement?.closest('.pop-panel');
  closePops();
  const b = state.browse;
  let redraw = renderLibrary;
  if (id === 'collection' && v === '__new') return collectionDialog(null);
  if (id === 'sort') { state.sort = prefs.libSort = v; savePrefs(); }
  else if (id === 'genre') state.genre = v;
  else if (id === 'collection') state.collection = v;
  else if (id === 'account') state.accounts = new Set(v ? [v] : []);
  else if (id === 'clcol') { state.collection = v; redraw = redrawHoldingPlace; }
  else if (id === 'price') { b.maxPrice = v; b.limit = 60; redraw = renderBrowse; }
  else if (id === 'bsort') { b.sort = v; redraw = renderBrowse; }
  else if (id === 'wsort') { prefs.wishSort = v; savePrefs(); redraw = renderWishlist; }
  else if (id === 'ach') { state.achSid[shownGame().id] = v; redraw = () => fillAchievements(shownGame()); }
  redraw();
  if (byKeys) $(`#main [data-pop="${id === 'account' ? 'more' : id}"]`)?.focus({ preventScroll: true });
}
function renderLibrary() {
  const games = sorted(visibleGames(), state.sort);
  const pool = titles.filter(t => state.showHidden || !isHidden(t));
  const inScope = pool.filter(t => prefs.scope === 'all' || isInstalled(t));
  const counts = {};
  for (const t of inScope) for (const l of new Set(t.copies.map(c => c.launcher))) counts[l] = (counts[l] || 0) + 1;
  const tagCounts = {};
  for (const t of pool) for (const g of t.tags) tagCounts[g] = (tagCounts[g] || 0) + 1;
  const genres = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 40).sort((a, b) => a[0].localeCompare(b[0]));
  const col = state.collection && findCollection(state.collection);
  const hiddenCount = titles.filter(isHidden).length;
  const letters = state.sort === 'name';
  const chips = [
    state.special && ['special', SPECIAL[state.special][0]],
    state.query.trim() && ['query', `“${state.query.trim()}”`],
  ].filter(Boolean);

  let body = '', last = '';
  const heading = g => {
    if (!letters) return '';
    const l = firstLetter(g.name);
    if (l === last) return '';
    last = l;
    return `<h3 class="letter" id="letter-${l}">${l}</h3>`;
  };
  if (!games.length) {
    const emptyCol = col && !titles.some(t => inCollection(t, col));
    body = emptyCol
      ? emptyState(ICON.folder, `Nothing in “${col.name}” yet`, 'Open a game and pick this collection under Details, or right-click a cover.',
          '<button class="pill" id="clear-library">Show every game</button>')
      : emptyState(ICON.search, 'No games match', [state.query.trim() && `Nothing is called “${state.query.trim()}”`,
          prefs.scope === 'installed' && 'only installed games are shown'].filter(Boolean).join(', and ') || 'Try fewer filters.',
          `<button class="pill" id="clear-library">Clear filters</button>${prefs.scope === 'installed' ? '<button class="pill" data-scope="all">Show all games</button>' : ''}`);
  }
  else if (prefs.density === 'list') body = `<div class="list-view">${games.map(g => heading(g) + listRow(g)).join('')}</div>`;
  else body = `<div class="lgrid${prefs.density === 'compact' ? ' compact' : ''}">${games.map(g => heading(g) + tile(g)).join('')}</div>`;
  const have = new Set(games.map(g => firstLetter(g.name)));

  $('#main').innerHTML = `
    <div class="library">
      <div class="backdrop" id="backdrop" aria-hidden="true"></div>
      <div class="lib-inner">
        <div class="lhead">
          <h1>Library <span>${games.length === inScope.length ? `${games.length} games` : `${games.length} of ${inScope.length}`}</span></h1>
          <div class="seg" role="group" aria-label="Which games">
            <button data-scope="installed" aria-pressed="${prefs.scope === 'installed'}">Installed <b>${pool.filter(isInstalled).length}</b></button>
            <button data-scope="all" aria-pressed="${prefs.scope === 'all'}">All <b>${pool.length}</b></button>
          </div>
          <div class="lhead-tools">
            <button class="pill" id="add-game">+ Add a game</button>
          </div>
        </div>
        <div class="fbar">
          <label class="lsearch">${ICON.search}
            <input id="lib-search" type="search" placeholder="Filter by name" autocomplete="off" aria-label="Filter your games by name" value="${esc(state.query)}"></label>
          <div class="pop${state.pop === 'launchers' ? ' open' : ''}">
            <button class="fsel${state.lines.size ? ' on' : ''}" data-pop="launchers" aria-expanded="${state.pop === 'launchers'}">${state.lines.size === 1 ? esc(lib.launchers[[...state.lines][0]]) : 'Launchers'}${state.lines.size > 1 ? ` <b>${state.lines.size}</b>` : ''}${ICON.chevron}</button>
            <div class="pop-panel" role="group" aria-label="Launchers">
              ${Object.keys(lib.launchers).filter(l => counts[l]).map(l => `
                <button class="pop-opt" style="${lineVar(l)}" data-line="${l}" aria-pressed="${state.lines.has(l)}"><i></i>${launcherIcon(l)}${esc(lib.launchers[l])}<b>${counts[l]}</b></button>`).join('')}
              ${state.lines.size ? '<button class="link-btn" data-line-clear>Every launcher</button>' : ''}
            </div>
          </div>
          ${popPick('genre', state.genre ? esc(state.genre) : 'All genres', [['', 'All genres'], ...genres.map(([g, n]) => [g, esc(g), n])], state.genre || '', { on: !!state.genre })}
          ${popPick('collection', state.collection ? esc(state.collection) : 'All collections',
            [['', 'All collections'], ...shownCollections().map(c => [c.name, esc(c.rules ? `${c.name} ✦` : c.name), titles.filter(t => inCollection(t, c)).length]), ['__new', '+ New collection…']],
            state.collection || '', { on: !!state.collection })}
          ${popPick('sort', `Sort: ${SORTS[state.sort]}`, Object.entries(SORTS), state.sort)}
          <div class="pop${state.pop === 'more' ? ' open' : ''}">
            <button class="fsel${state.accounts.size || state.showHidden ? ' on' : ''}" data-pop="more" aria-expanded="${state.pop === 'more'}">More${state.accounts.size + (state.showHidden ? 1 : 0) ? ` <b>${state.accounts.size + (state.showHidden ? 1 : 0)}</b>` : ''}${ICON.chevron}</button>
            <div class="pop-panel pick" role="group" aria-label="More filters">
              ${accounts().length > 1 ? `<span class="pop-label">Steam account</span>
                ${[['', 'Every Steam account'], ...accounts().map(a => [a.steamId, esc(a.name)])].map(([v, l]) =>
                  `<button class="pop-opt one" data-pick="account" data-v="${esc(v)}" aria-pressed="${state.accounts.has(v) || (!v && !state.accounts.size)}"><i></i>${l}<b></b></button>`).join('')}
                ${hiddenCount ? '<span class="pop-label">Games</span>' : ''}` : ''}
              ${hiddenCount ? `<button class="pop-opt" id="toggle-hidden" aria-pressed="${state.showHidden}"><i></i>Show hidden games<b>${hiddenCount}</b></button>` : ''}
              ${prefs.smartCollections ? `<span class="pop-label">Smart collection</span>
                <button class="pop-opt" id="save-smart"${libraryFiltered() || prefs.scope === 'installed' ? '' : ' disabled'}><i></i>Save these filters as one…<b></b></button>` : ''}
            </div>
          </div>
          <div class="tabs icons" role="group" aria-label="Layout">
            <button data-density="covers" aria-pressed="${prefs.density === 'covers'}" title="Large covers" aria-label="Large covers">${ICON.gridL}</button>
            <button data-density="compact" aria-pressed="${prefs.density === 'compact'}" title="Small covers" aria-label="Small covers">${ICON.gridS}</button>
            <button data-density="list" aria-pressed="${prefs.density === 'list'}" title="List" aria-label="List">${ICON.list}</button>
          </div>
        </div>
        ${chips.length || col ? `<div class="libchips">
          ${chips.map(([k, label]) => `<button class="line-chip active-chip" data-unlib="${k}" aria-label="Remove filter ${esc(label)}">${esc(label)} <span aria-hidden="true">×</span></button>`).join('')}
          ${col?.rules ? `<span class="note">Smart collection: ${esc(rulesSay(col.rules))}</span>` : ''}
          ${col ? `<button class="link-btn danger" id="delete-collection">Delete the ${esc(col.name)} ${col.rules ? 'smart ' : ''}collection</button>` : ''}
          ${libraryFiltered() ? '<button class="link-btn" id="clear-library">Clear all filters</button>' : ''}
        </div>` : ''}
        <div class="lbody${letters && games.length ? '' : ' no-rail'}">
          ${body}
          ${letters && games.length ? `<nav class="azr" aria-label="Jump to letter">${[...'#ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(l =>
            `<button data-jump="${l}" ${have.has(l) ? '' : 'disabled'} aria-label="Jump to ${l === '#' ? 'numbers' : l}">${l}</button>`).join('')}</nav>` : ''}
        </div>
        ${state.query.trim() ? '<section class="section" id="store-matches"></section>' : ''}
        <p class="note lib-hint">Type a letter to jump to it · Ctrl K searches your games and the store · arrow keys and a controller move between games</p>
      </div>
    </div>`;
  const f = (state.focus && findGame(state.focus)) || games[0];
  if (f) setFocus(f);
  if (state.query.trim()) fillStoreMatches(state.query.trim().toLowerCase());
  paintSaleBadges();
  paintUpdates();
  if (!store) loadStoreQuiet().then(paintSaleBadges);
  markPicked();
}
function jumpTo(letter) {
  const el = document.getElementById(`letter-${letter}`);
  if (!el) return;
  el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  // Covers passed on the way take their real size as they come on screen, which can move the letter a little.
  const main = $('#main');
  const snap = () => { main.removeEventListener('scrollend', snap); if (el.isConnected) el.scrollIntoView({ block: 'start' }); };
  main.addEventListener('scrollend', snap);
  setTimeout(() => main.removeEventListener('scrollend', snap), 2000);  // a jump that didn't need to scroll
  el.nextElementSibling?.focus({ preventScroll: true });
}

// ---------- sideways rows: arrow buttons for the mouse (keys and controllers already move along them) ----------
const stripSizes = new ResizeObserver(entries => entries.forEach(e => updateArrows(e.target)));
// A Home row's "See all" is only there when some of its games are out of sight: more than the row holds, or more
// than fit next to each other on the screen.
function fitSeeAll(strip) {
  const all = strip.querySelector(':scope > .tile.all[data-see]');
  if (!all || !strip.closest('.games-home, .bighome')) return;
  const games = strip.querySelectorAll(':scope > .tile:not(.all)');
  const last = games[games.length - 1];
  // Layout positions, not on-screen ones: tiles that are still sliding in would measure wrong.
  const end = last ? last.offsetLeft + last.offsetWidth - (last.offsetParent === strip ? 0 : strip.offsetLeft + strip.clientLeft) : 0;
  all.classList.toggle('unneeded', Number(strip.dataset.count) <= games.length && end <= strip.clientWidth + 1);
}
function updateArrows(strip) {
  const [prev, next] = strip.arrows || [];
  if (!strip.isConnected) return stripSizes.unobserve(strip);  // the page it was on is gone
  fitSeeAll(strip);
  if (!prev) return;
  prev.hidden = strip.scrollLeft <= 4;
  next.hidden = strip.scrollLeft >= strip.scrollWidth - strip.clientWidth - 4;
  // At the middle of the pictures, not of the row: that has room around it for a chosen cover's shadow.
  const art = strip.querySelector('.art'), cell = art?.closest('.tile');
  const middle = cell ? cell.getBoundingClientRect().top - strip.getBoundingClientRect().top + art.offsetHeight / 2 : strip.offsetHeight / 2;
  prev.style.top = next.style.top = `${strip.offsetTop + middle}px`;
}
function addArrows() {
  for (const strip of document.querySelectorAll('#main .tiles, #main .rail, #main .big-rail')) {
    if (strip.arrows) { updateArrows(strip); continue; }
    const box = strip.parentElement;
    box.classList.add('has-arrows');
    strip.arrows = [-1, 1].map(dir => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `strip-arrow ${dir < 0 ? 'prev' : 'next'}`;
      b.tabIndex = -1;
      b.setAttribute('aria-hidden', 'true');
      b.hidden = true;
      b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      b.onclick = e => { e.stopPropagation(); strip.scrollBy({ left: dir * strip.clientWidth * .8, behavior: 'smooth' }); };
      box.append(b);
      return b;
    });
    strip.addEventListener('scroll', () => updateArrows(strip), { passive: true });
    stripSizes.observe(strip);
    updateArrows(strip);
  }
}
// Rows are drawn (and filled in) at many moments; check for new ones once per frame after any change.
new MutationObserver(() => {
  if (addArrows.queued) return;
  addArrows.queued = true;
  requestAnimationFrame(() => { addArrows.queued = false; addArrows(); });
}).observe($('#main'), { childList: true, subtree: true });

