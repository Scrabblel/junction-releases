// ---------- shared small actions (game page, right-click menu, search) ----------
function toggleFav(t) {
  const on = !isFav(t);
  for (const id of idsOf(t)) toggle('favorites', id, false);
  if (on) for (const id of keepIds(t)) toggle('favorites', id, true);
  savePrefs();
  // The game page stays still; only the star moves.
  state.tabSwitch = !!shownGame();
  const y = $('#main').scrollTop;
  const done = render().then(() => {
    state.tabSwitch = false;
    if (shownGame()) $('#main').scrollTop = y;
    if (on) popStar($('#fav'));
  });
  toast(on ? `${t.name} is a favourite.` : `${t.name} is no longer a favourite.`, t.launcher);
  return done;
}
function popStar(el) {
  if (!el) return;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  setTimeout(() => el.classList.remove('pop'), 800);
}
function toggleHide(t) {
  const hide = !isHidden(t);
  for (const id of idsOf(t)) { toggle('hidden', id, false); toggle('shown', id, false); }
  for (const id of keepIds(t)) { if (hide) toggle('hidden', id, true); else if (t.hiddenByDefault) toggle('shown', id, true); }
  savePrefs(); redrawInPlace();
  toast(hide ? `${t.name} is hidden. Find it again in the Library, ${hiddenWhere()}.` : `${t.name} is back in your library.`, t.launcher);
}
// Where hidden games are: Classic has a filter for them above its list, the others under More.
const hiddenWhere = () => (prefs.layout === 'classic' ? 'under Hidden' : 'under More › Show hidden games');
function toggleCollection(t, col) {
  const add = !inCollection(t, col);
  col.ids = col.ids.filter(id => !idsOf(t).includes(id));
  if (add) col.ids.push(...keepIds(t));
  savePrefs(); redrawInPlace();
  toast(add ? `Added ${t.name} to ${col.name}.` : `Removed ${t.name} from ${col.name}.`);
}
// Closing a menu or dialog puts the selection back on what was selected before it opened.
let pageFocus = null, pageFocusKey = null;
document.addEventListener('focusin', e => { if ($('#app').contains(e.target)) { pageFocus = e.target; pageFocusKey = focusKey(e.target); } });
const refocus = () => setTimeout(() => {
  if (document.activeElement && document.activeElement !== document.body) return;
  const el = pageFocus?.isConnected ? pageFocus : findByKey(pageFocusKey);
  el?.focus({ preventScroll: true });
}, 0);
const closeLayer = () => { $('#layer').innerHTML = ''; state.lb = null; if (!vkbTarget()) closeKeyboard(); refocus(); };
// A click on the dimmed backdrop around a dialog closes it.
const closeOnScrim = () => { $('#scrim').onclick = e => { if (e.target.id === 'scrim') closeLayer(); }; };

// ---------- right-click menu ----------
// ↑ and ↓ move through a menu's buttons, round and round.
function menuArrows(menu) {
  menu.addEventListener('keydown', e => {
    const btns = [...menu.querySelectorAll('button')].filter(b => !b.hidden), i = btns.indexOf(document.activeElement);
    const go = b => { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); };
    if (e.key === 'ArrowDown') { e.preventDefault(); go(btns[(i + 1) % btns.length]); }
    if (e.key === 'ArrowUp') { e.preventDefault(); go(btns[(i - 1 + btns.length) % btns.length]); }
  });
}
async function makeShortcut(t) {
  const copy = t.copies?.find(isInstalled) || t;
  const res = await host.makeShortcut(copy.id).catch(() => null);
  toast(res?.ok ? `There’s a shortcut to ${t.name} on your desktop now. It starts the game through Junction.` : res?.error || 'Junction couldn’t make the shortcut.', copy.launcher);
}
function closeMenu() { const m = document.getElementById('ctx'); if (m) { m.remove(); (m.back || refocus)(); } }
function contextMenu(t, x, y) {
  const items = [
    [isInstalled(t) ? 'Play' : 'Install', () => startGame(t), 'strong'],
    ['Open game page', () => open(t.id)],
    [isFav(t) ? 'Remove from favourites' : 'Add to favourites', () => toggleFav(t)],
    ...prefs.collections.map(c => [`${inCollection(t, c) ? '✓ ' : ''}${c.name}`, () => toggleCollection(t, c), 'indent']),
    ['New collection…', () => collectionDialog(t), prefs.collections.length ? 'indent' : ''],
    ['Compare prices', () => comparePrices(t)],
    ['Change cover…', () => coverDialog(t)],
    ...(host.inApp && isInstalled(t) ? [['Create desktop shortcut', () => makeShortcut(t)]] : []),
    ...(host.inApp && earlierCopy(t) ? [[earlierCopy(t).playtimeEarlier ? 'Change earlier play time…' : 'Add earlier play time…', () => earlierDialog(t)]] : []),
    [isHidden(t) ? 'Show in library' : 'Hide', () => toggleHide(t)],
    ...(uninstallable(t).length ? [['Uninstall…', () => uninstallDialog(t), 'danger']] : []),
  ];
  popMenu(t.name, items, x, y, prefs.collections.filter(c => inCollection(t, c)).length);
}
// A menu at a point. `items` are [label, what it does, look]; the 'indent' ones sit folded under one Collections row,
// which says how many of them have this game (`inN`).
function popMenu(name, items, x, y, inN = 0) {
  closeMenu();
  const menu = document.createElement('div');
  menu.id = 'ctx';
  menu.className = 'ctx';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', name);
  menu.innerHTML = `<div class="ctx-title">${esc(name)}</div>` +
    items.map(([label, , kind], i) => `${kind === 'indent' && items[i - 1]?.[2] !== 'indent'
      ? `<button role="menuitem" class="ctx-group" data-ctx-group aria-expanded="false">Collections${inN ? `<b>${inN}</b>` : ''}${ICON.chevron}</button>` : ''}
      <button role="menuitem" data-ctx="${i}" class="${kind || ''}"${kind === 'indent' ? ' hidden' : ''}>${esc(label)}</button>`).join('');
  document.body.append(menu);
  const place = () => {
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  };
  place();
  const group = menu.querySelector('[data-ctx-group]');
  const fold = open => {
    group.setAttribute('aria-expanded', open);
    menu.querySelectorAll('button.indent').forEach(b => { b.hidden = !open; });
    place();
  };
  // B or Escape on an open group folds it first; the next one closes the menu.
  menu.subBack = () => {
    if (group?.getAttribute('aria-expanded') !== 'true') return false;
    fold(false);
    group.focus({ preventScroll: true });
    return true;
  };
  menu.onclick = e => {
    if (e.target.closest('[data-ctx-group]')) return fold(group.getAttribute('aria-expanded') !== 'true');
    const b = e.target.closest('[data-ctx]');
    if (!b) return;
    closeMenu();
    items[Number(b.dataset.ctx)][1]();
  };
  // → opens the group and steps into it, ← steps back out and folds it.
  menu.addEventListener('keydown', e => {
    const a = document.activeElement;
    if (e.key === 'ArrowRight' && a === group) {
      e.preventDefault();
      fold(true);
      menu.querySelector('button.indent')?.focus({ preventScroll: true });
    }
    if (e.key === 'ArrowLeft' && a?.classList.contains('indent')) { e.preventDefault(); menu.subBack(); }
  });
  menu.querySelector('button').focus();
  menuArrows(menu);
}

// A drop-down list as a menu, so a controller can choose from it (a native list can't be driven).
function selectMenu(sel) {
  closeMenu();
  const menu = document.createElement('div');
  menu.id = 'ctx';
  menu.className = 'ctx';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', sel.getAttribute('aria-label') || 'Choose');
  // Afterwards, back to the list (or the same list on the page drawn anew).
  const keep = focusKey(sel);
  menu.back = () => setTimeout(() => { if (!$('#layer .scrim')) (sel.isConnected ? sel : findByKey(keep))?.focus({ preventScroll: true }); }, 0);
  menu.innerHTML = [...sel.options].map((o, i) =>
    `<button role="menuitem" data-opt="${i}" class="${o.selected ? 'strong' : ''}">${o.selected ? '✓ ' : ''}${esc(o.text)}</button>`).join('');
  document.body.append(menu);
  const r = sel.getBoundingClientRect(), m = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(r.bottom + 4, innerHeight - m.height - 8))}px`;
  menu.onclick = e => {
    const b = e.target.closest('[data-opt]');
    if (!b) return;
    closeMenu();
    if (sel.selectedIndex === Number(b.dataset.opt)) return;
    sel.selectedIndex = Number(b.dataset.opt);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const on = menu.querySelector('.strong') || menu.querySelector('button');
  on.focus({ preventScroll: true });
  on.scrollIntoView({ block: 'nearest' });
  menuArrows(menu);
}

