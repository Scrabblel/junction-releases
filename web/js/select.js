// ---------- picking several games in the Library: Ctrl or Shift and click, then act on them all at once ----------
state.picked = new Set();  // title ids
let pickAnchor = null;     // where a Shift-click range starts
const pickedGames = () => [...state.picked].map(findGame).filter(Boolean);
// The Library's covers or rows; in Classic, the list of games on the left (on every page).
const PICKABLE = '#main .lbody [data-open], #cl-list [data-cl-pick]';
const canPick = () => prefs.layout === 'classic' || state.view.name === 'library';
const pickCards = () => [...document.querySelectorAll(PICKABLE)];
const pickId = el => el.dataset.open || el.dataset.clPick;
// Ctrl-click picks one more (or drops it); Shift-click picks everything from the last one to this one.
function pickCard(card, range) {
  const id = pickId(card), ids = pickCards().map(pickId);
  const a = ids.indexOf(pickAnchor), b = ids.indexOf(id);
  if (range && a >= 0 && b >= 0) for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) state.picked.add(x);
  else {
    state.picked.has(id) ? state.picked.delete(id) : state.picked.add(id);
    pickAnchor = id;
  }
  markPicked();
}
function clearPicked() {
  if (!state.picked.size) return false;
  state.picked.clear();
  pickAnchor = null;
  markPicked();
  return true;
}
// The picked covers get a tick, and the bar at the bottom says what you can do with them.
function markPicked() {
  if (!canPick()) state.picked.clear();
  for (const el of pickCards()) el.classList.toggle('picked', state.picked.has(pickId(el)));
  let bar = document.getElementById('pickbar');
  const games = pickedGames();
  if (!games.length) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'pickbar';
    bar.className = 'pickbar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Picked games');
    // Kept from the page's own click handler, which would close the collection menu as soon as it opens.
    bar.onclick = e => { e.stopPropagation(); const b = e.target.closest('[data-pk]'); if (b) pickAction(b.dataset.pk, b); };
    document.body.append(bar);
  }
  const allFav = games.every(isFav), allHidden = games.every(isHidden);
  bar.innerHTML = `
    <b>${games.length} ${games.length === 1 ? 'game' : 'games'}</b>
    <button class="pill" data-pk="collection">${ICON.folder} Add to collection</button>
    <button class="pill" data-pk="fav">${ICON.star} ${allFav ? 'Remove from favourites' : 'Add to favourites'}</button>
    <button class="pill" data-pk="hide">${ICON.eyeOff} ${allHidden ? 'Show in library' : 'Hide'}</button>
    <span class="pk-gap"></span>
    <button class="link-btn" data-pk="all">Pick all ${pickCards().length}</button>
    <button class="link-btn" data-pk="clear">Clear <kbd>Esc</kbd></button>`;
}
function pickAction(what, btn) {
  const games = pickedGames(), n = games.length, them = n === 1 ? games[0].name : `${n} games`;
  if (what === 'clear') return clearPicked();
  if (what === 'all') { for (const el of pickCards()) state.picked.add(pickId(el)); return markPicked(); }
  if (what === 'fav') {
    const on = !games.every(isFav);
    for (const t of games) {
      for (const id of idsOf(t)) toggle('favorites', id, false);
      if (on) for (const id of keepIds(t)) toggle('favorites', id, true);
    }
    savePrefs(); clearPicked(); render();
    return toast(on ? `Added ${them} to your favourites.` : `Removed ${them} from your favourites.`);
  }
  if (what === 'hide') {
    const hide = !games.every(isHidden);
    for (const t of games) {
      for (const id of idsOf(t)) { toggle('hidden', id, false); toggle('shown', id, false); }
      for (const id of keepIds(t)) { if (hide) toggle('hidden', id, true); else if (t.hiddenByDefault) toggle('shown', id, true); }
    }
    savePrefs(); clearPicked(); render();
    return toast(hide ? `${them} ${n === 1 ? 'is' : 'are'} hidden. Find ${n === 1 ? 'it' : 'them'} again in the Library, ${hiddenWhere()}.` : `${them} ${n === 1 ? 'is' : 'are'} back in your library.`);
  }
  if (what === 'collection') {
    // A small menu over the button: your collections, or a new one.
    closeMenu();
    const menu = document.createElement('div');
    menu.id = 'ctx';
    menu.className = 'ctx';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Add to collection');
    menu.back = () => setTimeout(() => document.querySelector('#pickbar [data-pk="collection"]')?.focus({ preventScroll: true }), 0);
    menu.innerHTML = prefs.collections.map((c, i) => `<button role="menuitem" data-col="${i}">${esc(c.name)}<b>${games.filter(t => inCollection(t, c)).length || ''}</b></button>`).join('')
      + '<button role="menuitem" data-col="new">New collection…</button>';
    document.body.append(menu);
    const r = btn.getBoundingClientRect(), m = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.width - 8))}px`;
    menu.style.top = `${Math.max(8, r.top - m.height - 6)}px`;
    menu.onclick = e => {
      const b = e.target.closest('[data-col]');
      if (!b) return;
      closeMenu();
      if (b.dataset.col === 'new') return collectionDialog(null, games);
      const c = prefs.collections[Number(b.dataset.col)];
      for (const t of games) if (!inCollection(t, c)) c.ids.push(...keepIds(t));
      savePrefs(); clearPicked(); render();
      toast(`Added ${them} to ${c.name}.`);
    };
    menu.querySelector('button').focus();
    menuArrows(menu);
  }
}
