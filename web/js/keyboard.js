// ---------- a keyboard for the controller ----------
// A on a search box opens it. A types the chosen key, X deletes, Y types a space, ☰ searches, B closes it. Arrows
// wrap around at the edges. The top row offers names to fill in (your games, then the Store's), so a few letters are
// usually enough. Text always goes at the end of the box: a search box drawn anew while you type (the Store and
// Library searches are) starts with its cursor elsewhere. Search boxes don't take the cursor back while it's open.
const VKB_ROWS = ['1234567890', 'qwertyuiop', "asdfghjkl'", 'zxcvbnm-.:'];
const VKB_ALIAS = { 'store-search': 'browse-search' };  // the Store's search carries on in Browse all's box
const isSearchBox = el => el.type === 'search' || el.id === 'pal-q';
function openKeyboard(input) {
  closeKeyboard();
  const kb = document.createElement('div');
  kb.id = 'vkb';
  kb.className = 'vkb';
  kb.setAttribute('role', 'dialog');
  kb.setAttribute('aria-label', 'Keyboard');
  kb.dataset.for = input.id;
  const search = isSearchBox(input);
  const k = (key, label = key, cls = '') => `<button type="button" class="${cls}" data-vk="${esc(key)}" aria-label="${esc(label)}">${esc(label)}</button>`;
  kb.innerHTML = `<div class="vkb-text" aria-hidden="true"></div>
    ${search ? '<div class="vkb-row vkb-sugg" data-empty="Type a few letters for names to pick"></div>' : ''}
    ${VKB_ROWS.map(r => `<div class="vkb-row">${[...r].map(c => k(c)).join('')}</div>`).join('')}
    <div class="vkb-row">${k('shift', 'Shift', 'vk-wide')}${k(' ', 'Space', 'space')}${k('back', 'Delete', 'vk-wide')}${k('go', search ? 'Search' : 'Done', 'vk-wide go')}</div>
    <div class="vkb-foot"><span><kbd class="pad">A</kbd>Type</span><span><kbd class="pad">X</kbd>Delete</span><span><kbd class="pad">Y</kbd>Space</span><span><kbd class="pad">☰</kbd>${search ? 'Search' : 'Done'}</span><span><kbd class="pad">B</kbd>Close</span></div>`;
  document.body.append(kb);
  document.documentElement.style.setProperty('--vkb-h', `${kb.offsetHeight}px`);
  kb.addEventListener('click', e => {
    const b = e.target.closest('[data-vk], [data-fill]');
    if (!b) return;
    kb.last = b.matches('[data-fill]') ? kb.querySelector('[data-vk="go"]') : b;  // after picking a name, Search is next
    b.classList.add('hit');
    setTimeout(() => b.classList.remove('hit'), 110);
    if (b.dataset.fill != null) { vkbSet(b.dataset.fill); return kb.last.focus({ preventScroll: true }); }
    const key = b.dataset.vk;
    if (key === 'go') return vkbGo();
    if (key === 'shift') {
      const on = b.classList.toggle('on');
      kb.querySelectorAll('[data-vk]').forEach(x => { if (/^[a-z]$/.test(x.dataset.vk)) x.textContent = on ? x.dataset.vk.toUpperCase() : x.dataset.vk; });
      return;
    }
    vkbType(key === 'back' ? '\b' : kb.querySelector('[data-vk="shift"]').classList.contains('on') ? key.toUpperCase() : key);
    if (document.activeElement !== b) b.focus({ preventScroll: true });
  });
  vkbShow();
  kb.querySelector('[data-vk="q"]').focus({ preventScroll: true });
}
function vkbTarget() {
  const kb = $('#vkb');
  if (!kb) return null;
  const el = document.getElementById(kb.dataset.for) || document.getElementById(VKB_ALIAS[kb.dataset.for]);
  if (el) kb.dataset.for = el.id;
  return el;
}
// What's typed so far, and the names that start with it (or have a word that does).
function vkbShow() {
  const kb = $('#vkb'), el = vkbTarget();
  if (!kb) return;
  const label = el?.getAttribute('aria-label') || el?.placeholder || 'Type';
  kb.querySelector('.vkb-text').innerHTML = el?.value ? `<span>${esc(el.value)}</span>` : `<b>${esc(label)}</b>`;
  const box = kb.querySelector('.vkb-sugg');
  if (!box) return;
  const q = (el?.value || '').trim().toLowerCase();
  const had = box.contains(document.activeElement) ? document.activeElement.dataset.fill : null;
  const names = q.length < 2 ? [] : vkbNames(q);
  box.innerHTML = names.map(n => `<button type="button" data-fill="${esc(n)}">${esc(n)}</button>`).join('');
  if (had != null) (box.querySelector(`[data-fill="${CSS.escape(had)}"]`) || box.firstElementChild || kb.querySelector('[data-vk="q"]')).focus({ preventScroll: true });
}
function vkbNames(q) {
  const inStore = /store|browse/.test($('#vkb')?.dataset.for || '');
  const mine = titles.filter(t => !isHidden(t)).map(t => t.name);
  const theirs = store ? Object.values(store.games).map(g => g.title) : [];
  const pool = (inStore ? [...theirs, ...mine] : [...mine, ...theirs]).filter(Boolean);
  const starts = [], words = [], seen = new Set();
  for (const n of pool) {
    const l = n.toLowerCase();
    if (seen.has(l) || l === q) continue;
    if (l.startsWith(q)) { starts.push(n); seen.add(l); }
    else if (l.includes(` ${q}`)) { words.push(n); seen.add(l); }
    if (starts.length >= 4) break;
  }
  return [...starts, ...words].slice(0, 4);
}
// Types `ch` at the end of the box ('\b' deletes the last letter), as if typed on a real keyboard.
function vkbType(ch) {
  const el = vkbTarget();
  if (!el) return closeKeyboard();
  if (ch === '\b' && !el.value) return;
  vkbSet(ch === '\b' ? el.value.slice(0, -1) : el.value + ch);
}
function vkbSet(text) {
  const el = vkbTarget();
  if (!el) return;
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  vkbShow();
}
// Search (☰): finish typing and go to the results. Done on other boxes: back to the box.
function vkbGo() {
  const el = vkbTarget();
  if (!el) return closeKeyboard();
  const id = el.id;
  closeKeyboard();
  if (id === 'pal-q') {
    el.focus({ preventScroll: true });
    if (!state.pal.items.length) return;
    state.pal.moved = true;
    return $('.palette')?.classList.add('moved');
  }
  if (id === 'store-search' || id === 'browse-search') {
    clearTimeout(searchTimer);
    state.browse.q = el.value; state.browse.limit = 60;
    const done = state.view.name === 'browse' ? Promise.resolve(renderBrowse()) : go({ name: 'browse' });
    return done.then(() => ($('#main .deal-grid .deal') || $('#browse-search'))?.focus({ preventScroll: true }));
  }
  if (id === 'lib-search') {
    clearTimeout(libTimer);
    state.query = el.value;
    renderLibrary();
    return ($('#main .tile, #main .lrow') || $('#lib-search'))?.focus({ preventScroll: true });
  }
  if (id === 'cl-q') return ($('#cl-list .cl-row') || el).focus({ preventScroll: true });
  el.focus({ preventScroll: true });
  if (el.form) el.form.requestSubmit();
}
function closeKeyboard(back) {
  const kb = $('#vkb');
  if (!kb) return;
  const el = vkbTarget();
  kb.remove();
  if (back && el) { el.focus({ preventScroll: true }); el.setSelectionRange?.(el.value.length, el.value.length); }
}
// Arrows: along the row, wrapping at its ends; up and down to the key nearest above or below, wrapping top to bottom.
function vkbMove(dir) {
  const kb = $('#vkb'), cur = document.activeElement;
  const rows = [...kb.querySelectorAll('.vkb-row')].map(r => [...r.querySelectorAll('button')]).filter(r => r.length);
  const at = rows.findIndex(r => r.includes(cur));
  if (at < 0) return (kb.last || kb.querySelector('[data-vk="q"]')).focus({ preventScroll: true });
  const row = rows[at], i = row.indexOf(cur);
  let next;
  if (dir === 'left' || dir === 'right') next = row[(i + (dir === 'right' ? 1 : -1) + row.length) % row.length];
  else {
    const to = rows[(at + (dir === 'down' ? 1 : -1) + rows.length) % rows.length], r = cur.getBoundingClientRect(), x = r.left + r.width / 2;
    next = to.reduce((best, b) => { const q = b.getBoundingClientRect(), d = Math.abs(q.left + q.width / 2 - x); return d < best[0] ? [d, b] : best; }, [Infinity, null])[1];
  }
  next?.focus({ preventScroll: true });
  kb.last = next?.matches('[data-fill]') ? kb.last : next;
}
function keyboardPad(k) {
  const kb = $('#vkb'), inside = kb.contains(document.activeElement);
  // The selection always stays on the keyboard; if something took it, a press both brings it back and acts.
  if (!inside) (kb.last || kb.querySelector('[data-vk="q"]')).focus({ preventScroll: true });
  if (ARROWS[k]) return vkbMove(k);
  if (k === 'a') return document.activeElement.click();
  if (k === 'b') return closeKeyboard(true);
  if (k === 'menu') return vkbGo();
  if (k === 'x') return kb.querySelector('[data-vk="back"]').click();
  if (k === 'y') return kb.querySelector('[data-vk=" "]').click();
}
// Keys on a real keyboard while the controller's keyboard is open: arrows move over it, Escape closes it.
document.addEventListener('keydown', e => {
  const kb = $('#vkb');
  if (!kb || !kb.contains(e.target)) return;
  const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
  if (dir) { e.preventDefault(); e.stopPropagation(); return vkbMove(dir); }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeKeyboard(true); }
  if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();  // the key's own click types it
}, true);
// Using the mouse somewhere else puts the keyboard away.
addEventListener('pointerdown', e => { if (e.isTrusted && !e.target.closest?.('#vkb')) closeKeyboard(); }, true);
// The room it takes, for the palette above it: again when the window changes size.
addEventListener('resize', () => { const kb = $('#vkb'); if (kb) document.documentElement.style.setProperty('--vkb-h', `${kb.offsetHeight}px`); });

