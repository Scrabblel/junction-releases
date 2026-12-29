// ---------- arrow keys and controllers move between games ----------
// The top bar: the tabs, then your picture, friends, search, theme and refresh.
const barItems = () => [...document.querySelectorAll('.topbar .nav button, .topbar .top-right button')]
  .filter(el => el.offsetParent !== null && !el.disabled);
// Nearest in that direction. Up and down always go to the row right next to this one (never past it),
// and then to the item in that row closest to straight above or below.
function nearestIn(items, cur, dir) {
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const ahead = items.filter(el => el !== cur).map(el => {
    const b = el.getBoundingClientRect();
    return { el, dx: b.left + b.width / 2 - cx, dy: b.top + b.height / 2 - cy, gap: Math.abs(b.top - r.top) };
  }).filter(c => ({ left: c.dx < -4, right: c.dx > 4, up: c.dy < -4, down: c.dy > 4 })[dir]);
  if (!ahead.length) return null;
  if (dir === 'left' || dir === 'right') return ahead.reduce((a, c) => Math.abs(c.dx) + Math.abs(c.dy) * 6 < Math.abs(a.dx) + Math.abs(a.dy) * 6 ? c : a).el;
  const rowGap = Math.min(...ahead.map(c => c.gap));
  return ahead.filter(c => c.gap <= rowGap + 24).reduce((a, c) => Math.abs(c.dx) < Math.abs(a.dx) ? c : a).el;
}
function moveFocus(dir) {
  // In the top bar: left and right move along it; down goes back to where you were on the page.
  if (document.activeElement?.closest?.('.topbar')) {
    if (dir === 'left' || dir === 'right') return nearestIn(barItems(), document.activeElement, dir)?.focus();
    if (dir !== 'down') return;
    const back = moveFocus.back;
    document.activeElement.blur();
    if (back?.isConnected && back.offsetParent !== null) { back.focus({ preventScroll: true }); return back.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    return moveFocus('down');
  }
  if ($('#main .classic')) return moveClassic(dir);
  // The Store's banner: left and right go through its games; its buttons are below.
  if ((dir === 'left' || dir === 'right') && document.activeElement?.matches?.('#sf-feat .cl-feat-art')) return showFeature((state.sfFeat || 0) + (dir === 'left' ? -1 : 1));
  // Home and the Library: the covers and their buttons. Every other page (a game, prices, Browse, Wishlist,
  // Stats): every button, link and field you can see.
  const grid = ['home', 'library'].includes(state.view.name);
  const sel = grid
    ? `#main .tile, #main .lrow, #focus .pill, #main .play, #main .all-games, #main [data-edit-home], #main .hrow .line-chip, #main .gp-head .pill, #main .gp-tabs button, #main .lhead button,
    #main .fbar :is(button, select, input), #main .libchips button, #main .deal, #main .store-search input, #main .filters-toggle,
    #main .filter-panel :is(button, select, input), #main .results-bar :is(button, select), #main .btn.more, #main .empty-card button, #main .empty-state button`
    : `#main :is(button, a[href], select, input, textarea, summary, [tabindex="0"])`;
  const items = [...document.querySelectorAll(sel)]
    .filter(el => el.offsetParent !== null && !el.disabled && !el.closest('.pop-panel') && !el.matches('.strip-arrow, #sf-feat [data-sf-feat], [tabindex="-1"], [data-expand]'));
  const cur = document.activeElement && items.includes(document.activeElement) ? document.activeElement : null;
  // With nothing chosen yet, start on the first game rather than the search box or the Installed / All buttons.
  if (!cur) {
    const first = items.find(el => el.matches('.cl-feat-art, .tile, .lrow, .deal, .bar-row') && !el.closest('.more-like')) || items.find(el => !el.closest('.lhead') && !el.matches('input'));
    return (first || items[0])?.focus();
  }
  // Up and down stay in their own column: Browse's filters on the left, the results on the right.
  const inPanel = el => !!el.closest('.filter-panel');
  // Left and right stay in their own row of covers (Home, the Store): at its end, they go nowhere.
  const strip = (dir === 'left' || dir === 'right') && cur.closest('.hrow .tiles:not(.wrap), .big-rail');
  const pool = strip ? items.filter(el => strip.contains(el))
    : dir === 'up' || dir === 'down' ? items.filter(el => inPanel(el) === inPanel(cur)) : items;
  const best = nearestIn(pool, cur, dir);
  // Up from the top of the page goes into the top bar, starting on the tab you're on.
  if (!best && dir === 'up') {
    const tab = document.querySelector('.topbar .nav [aria-current="page"]') || barItems()[0];
    if (!tab) return;
    moveFocus.back = cur;
    $('#app').classList.remove('top-hidden');
    return tab.focus();
  }
  // On Home, moving down past the first row brings in the rest; moving up to the buttons puts them away.
  const h = introPage();
  if (h && dir === 'down' && h.classList.contains('intro') && !best) {
    expandIntro();
    return requestAnimationFrame(() => moveFocus('down'));
  }
  if (h && dir === 'up' && best && best.closest('#focus') && !h.classList.contains('intro')) collapseIntro();
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (dir === 'up' || !$('#app').classList.contains('top-hidden')) clearOfBar(best);
  }
}
// The top bar floats over Home, the Store and game pages, and moving up brings it back: scroll a little further, so
// what's chosen (a whole banner, not half of it) shows below the bar.
function clearOfBar(el) {
  const bar = $('.topbar');
  if (!bar || el.closest('.topbar')) return;
  const head = el.closest('.hrow')?.querySelector('h2');  // the row's title too, when it has one
  const room = bar.offsetHeight + 10, top = Math.min(el.getBoundingClientRect().top, head ? head.getBoundingClientRect().top : Infinity);
  if (top < room) $('#main').scrollTop -= room - top;
}
// Classic: the list and the game next to it are two columns. Up and down go through the list (search, filters,
// games); right goes over to the game's Play button and left comes back to the game you chose.
function moveClassic(dir) {
  const seen = el => el.offsetParent !== null && !el.disabled;
  const filters = [...document.querySelectorAll('.cl-filters button')].filter(el => seen(el) && !el.closest('.pop-panel'));
  const side = [$('#cl-q'), ...filters, ...document.querySelectorAll('#cl-list .cl-row')].filter(el => el && seen(el));
  const page = [...document.querySelectorAll('#cl-page :is(button, a[href], select, textarea, summary)')].filter(seen);
  const cur = document.activeElement, chosen = $('#cl-list [aria-current]') || $('#cl-list .cl-row');
  const show = el => { if (!el) return; el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  const toBar = from => {
    const tab = document.querySelector('.topbar .nav [aria-current="page"]') || barItems()[0];
    if (!tab) return;
    moveFocus.back = from;
    return tab.focus();
  };
  if (side.includes(cur)) {
    const i = side.indexOf(cur), chip = filters.includes(cur);
    // Sideways through the filter buttons; at the end of their line, right goes to the game as from anywhere here.
    if (chip && (dir === 'left' || dir === 'right')) {
      const mid = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
      const next = nearestIn(filters.filter(el => Math.abs(mid(el) - mid(cur)) < 12), cur, dir);
      if (next || dir === 'left' || cur.closest('.cl-chips')) return show(next);
    }
    if (dir === 'right') return show($('#cl-page #play, #cl-page #install') || page[0]);
    if (dir === 'left') return;
    // Through the filter buttons line by line: up from the list goes to the first one of their last line.
    let j = i + (dir === 'down' ? 1 : -1);
    if (chip) {
      const next = nearestIn(filters, cur, dir);
      j = next ? side.indexOf(next) : dir === 'down' ? side.findIndex(el => el.matches('.cl-row')) : side.indexOf($('#cl-q'));
    } else if (dir === 'up' && filters.includes(side[j])) {
      const y = side[j].getBoundingClientRect();
      j = side.indexOf(filters.find(el => el.getBoundingClientRect().bottom > y.top + 4));
    }
    if (j < 0) return dir === 'up' ? toBar(cur) : undefined;
    return show(side[j]);
  }
  if (page.includes(cur)) {
    // Sideways only along the same line; at its left end, back to the list.
    const r = cur.getBoundingClientRect();
    const line = el => { const q = el.getBoundingClientRect(); return q.bottom > r.top + 4 && q.top < r.bottom - 4; };
    const best = nearestIn(dir === 'left' || dir === 'right' ? page.filter(el => el === cur || line(el)) : page, cur, dir);
    if (best) return show(best);
    if (dir === 'left') return show(chosen);
    if (dir === 'up') return toBar(cur);
    return;
  }
  // Nothing chosen yet: the game in the list, or on Home (no list) the carousel's Play.
  return show(chosen || $('#cl-page .cl-feat .pill.primary') || page[0]);
}
// With a controller, a game that's just been opened starts on its Play button (or Install): one press starts it.
// Says whether it did.
function focusPlay() {
  if (!document.documentElement.classList.contains('pad-input')) return false;
  const b = $('#main #play, #main #install');
  if (!b || b.offsetParent === null) return false;
  b.focus({ preventScroll: true });
  return true;
}
let padPrev = {};
function pollPads() {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  const p = padFromApp ? null : pads[0];
  if (!p) { pollPads.on = false; return; }  // the app reads them, or there's none: the next one starts this again
  {
    const b = i => !!p.buttons[i]?.pressed, ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    const trig = i => b(i) || (p.buttons[i]?.value || 0) > .5;
    const now = { up: b(12) || ay < -.6, down: b(13) || ay > .6, left: b(14) || ax < -.6, right: b(15) || ax > .6, a: b(0), b: b(1), x: b(2), y: b(3),
                  lb: b(4), rb: b(5), lt: trig(6), rt: trig(7), menu: b(9) };
    for (const k in now) if (now[k] && !padPrev[k]) padPress(k);
    padPrev = now;
  }
  requestAnimationFrame(pollPads);
}
// A menu, dialog, search box or picture viewer in front takes the controller's input.
// (A toast lives in #layer too, but it's only a message: it never takes the controller.)
const padBox = () => document.getElementById('vkb') || document.getElementById('ctx') || document.querySelector('#layer > :not(.toast)') || document.querySelector('#main .pop.open .pop-panel');
const ARROWS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
function padKey(key) {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  (document.activeElement || document.body).dispatchEvent(ev);
  return ev.defaultPrevented;
}
// Move to the nearest button, link or field in that direction inside `box`.
function moveWithin(box, dir) {
  const items = [...box.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null && !el.disabled);
  const cur = items.includes(document.activeElement) ? document.activeElement : null;
  if (!cur) return items[0]?.focus();
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, score = Infinity;
  for (const el of items) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect(), dx = b.left + b.width / 2 - cx, dy = b.top + b.height / 2 - cy;
    if (!{ left: dx < -4, right: dx > 4, up: dy < -4, down: dy > 4 }[dir]) continue;
    const sc = dir === 'left' || dir === 'right' ? Math.abs(dx) + Math.abs(dy) * 6 : Math.abs(dy) + Math.abs(dx) * 0.6;
    if (sc < score) { score = sc; best = el; }
  }
  best?.focus();
  best?.scrollIntoView({ block: 'nearest' });
}
// The browser only outlines the selection after keyboard input, and clicking back into the window
// (after Alt+Tab) resets that. So while a controller is in use, :focus counts as :focus-visible:
// every :focus-visible rule gets a twin for html.pad-input. A click with the mouse ends it.
(function padFocusRules() {
  // The parts of a selector between its own commas, not those inside :is(…).
  const split = sel => {
    const out = [''];
    let depth = 0;
    for (const c of sel) {
      if (c === ',' && !depth) { out.push(''); continue; }
      depth += c === '(' ? 1 : c === ')' ? -1 : 0;
      out[out.length - 1] += c;
    }
    return out.map(p => p.trim());
  };
  const twinsOf = rules => [...rules].map(r => {
    if (r instanceof CSSMediaRule) { const inside = twinsOf(r.cssRules); return inside && `@media ${r.conditionText} { ${inside} }`; }
    const parts = split(r.selectorText || '').filter(p => p.includes(':focus-visible') && !/:not\([^)]*focus-visible/.test(p));
    return parts.length ? `${parts.map(p => (/^html\b/.test(p) ? p.replace('html', 'html.pad-input') : `html.pad-input ${p}`).replaceAll(':focus-visible', ':focus')).join(', ')} { ${r.style.cssText} }` : '';
  }).filter(Boolean).join('\n');
  const twins = [...document.styleSheets].map(s => { try { return twinsOf(s.cssRules); } catch { return ''; } });  // (the fonts' own sheet can't be read)
  const style = document.createElement('style');
  style.textContent = twins.join('\n');
  document.head.append(style);
  addEventListener('pointerdown', e => { if (e.isTrusted) document.documentElement.classList.remove('pad-input'); }, true);
  // The browser also sends mouse moves of its own when the page scrolls under a still mouse, so only a mouse
  // that really went somewhere ends controller mode.
  let at = null;  // where the mouse was when the controller took over
  addEventListener('mousemove', e => {
    if (!e.isTrusted) return;
    if (!at || !document.documentElement.classList.contains('pad-input')) return at = [e.screenX, e.screenY];
    if (Math.abs(e.screenX - at[0]) + Math.abs(e.screenY - at[1]) < 3) return;
    document.documentElement.classList.remove('pad-input');
    at = [e.screenX, e.screenY];
  }, true);
})();
function padPress(k) {
  document.documentElement.classList.add('pad-input');
  if ($('#vkb')) return keyboardPad(k);
  // Back in the window after Alt+Tab with nothing selected: the first press shows where you were.
  const a = document.activeElement;
  if ((!a || a === document.body || a === $('#main')) && !padBox()) {
    const el = padPress.last?.isConnected ? padPress.last : findByKey(padPress.lastKey) || (pageFocus?.isConnected ? pageFocus : findByKey(pageFocusKey));
    if (el && el.offsetParent !== null) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); clearOfBar(el); return; }
  }
  // Remember where the controller left the selection on the page.
  setTimeout(() => {
    const now = document.activeElement;
    if (now && now !== document.body && $('#app').contains(now)) { padPress.last = now; padPress.lastKey = focusKey(now); }
  }, 150);
  const box = padBox();
  if ($('#layer .lightbox') && (k === 'left' || k === 'right')) return stepLightbox(k === 'left' ? -1 : 1);
  if ((k === 'left' || k === 'right') && document.activeElement?.matches('.history .plot')) return stepHistory(document.activeElement, k === 'left' ? -1 : 1);
  // Behind a dialog, the palette or a menu, the page's own buttons (tabs, rows, search, the X menu) wait.
  if (box && ['lb', 'rb', 'lt', 'rt', 'y', 'x'].includes(k)) return;
  // The search palette: down moves from the box into the results, up from the first result back to the box.
  if (ARROWS[k] && document.activeElement?.id === 'pal-q' && (k === 'up' || k === 'down')) {
    const p = state.pal, pal = $('.palette');
    if (!p.moved) { if (k === 'down' && p.items.length) { p.moved = true; pal.classList.add('moved'); } return; }
    if (k === 'up' && p.index === 0) { p.moved = false; pal.classList.remove('moved'); return; }
  }
  if (box && ARROWS[k]) {
    if (!box.contains(document.activeElement) || box.matches('.pop-panel')) return moveWithin(box, k);
    return padKey(ARROWS[k]) || moveWithin(box, k);
  }
  if (k === 'a') {
    const el = document.activeElement;
    // On a text box, A opens the keyboard. (In the search palette, once you've moved down into the results, A opens
    // the chosen one.)
    if (el?.matches?.('input:not([type="checkbox"]):not([type="radio"]), textarea')) {
      if (el.id && !el.readOnly && el.type !== 'password' && !(el.id === 'pal-q' && state.pal?.moved)) return openKeyboard(el);
      return padKey('Enter');
    }
    // A drop-down list opens as a menu the controller can move through.
    if (el?.matches?.('select')) return selectMenu(el);
    // Most buttons here draw the page again; stay on the same button afterwards.
    const keep = focusKey(el), y = scroller(state.view.name).scrollTop;
    el?.click();
    return setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const again = findByKey(keep);
      if (again) { scroller(state.view.name).scrollTop = y; again.focus({ preventScroll: true }); }
    }, 80);
  }
  if (k === 'b') {
    if (!box && $('#session')?.contains(document.activeElement)) { $('#session .s-close').click(); return leaveSession(); }
    // B closes an open Launchers / More pop-up and goes back to its button.
    const pop = !$('#ctx') && document.querySelector('#main .pop.open');
    if (pop) { closePops(); return pop.querySelector('[data-pop]')?.focus(); }
    return document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  }
  if (k === 'y') return openPalette();
  // The Menu button (☰) opens the settings under your profile picture, and closes them again.
  if (k === 'menu') {
    if ($('#ctx')?.dataset.kind === 'profile') return closeMenu();
    if (box) return;
    return profileMenu();
  }
  if (k === 'x') {
    const el = document.activeElement?.closest?.('[data-open], [data-quick], [data-cl-pick]'), t = el && findGame(el.dataset.open || el.dataset.quick || el.dataset.clPick);
    if (t) { const r = el.getBoundingClientRect(); return contextMenu(t, r.left + 20, r.top + 20); }
    storeMenuHere();
    return;
  }
  if (k === 'lb' || k === 'rb') {
    const order = ['home', 'library', 'store', 'wishlist', 'stats'];
    const i = order.indexOf(sectionOf(state.view)), next = order[(i + (k === 'rb' ? 1 : -1) + order.length) % order.length];
    return (next === 'home' ? goHome() : go({ name: next })).then(() => setTimeout(() => moveFocus('down'), 60));
  }
  if (k === 'lt' || k === 'rt') return jumpRow(k === 'rt' ? 1 : -1);
  // The card about the game you just played, in the bottom right: right or down goes into it once there's nothing
  // further that way on the page, and left or up comes back out of it.
  const card = $('#session');
  if (card?.contains(a)) {
    const next = nearestIn([...card.querySelectorAll('button')], a, k);
    return next ? next.focus() : k === 'left' || k === 'up' ? leaveSession() : undefined;
  }
  const intro = introPage()?.classList.contains('intro');
  moveFocus(k);
  if (card && !intro && (k === 'right' || k === 'down') && document.activeElement === a) card.querySelector('button')?.focus();
}
function leaveSession() {
  const el = padPress.last?.isConnected ? padPress.last : findByKey(padPress.lastKey);
  if (el) el.focus({ preventScroll: true }); else document.activeElement?.blur();
}
// Jump to the next or previous row (Home, Store, Wishlist) or letter (Library).
function jumpRow(dir) {
  const h = introPage();
  if (dir > 0 && h?.classList.contains('intro')) { expandIntro(); return requestAnimationFrame(() => jumpRow(dir)); }
  const y = document.activeElement?.getBoundingClientRect?.().top ?? 0;
  // Classic's Home has sections instead of rows.
  const marks = [...document.querySelectorAll('#main .big-rail, #main .hrow, #main .letter, #main .cl-home-in > :is(section, .cl-dl)')].filter(el => el.offsetParent !== null);
  const pick = dir > 0 ? marks.find(m => m.getBoundingClientRect().top > y + 8)
    : marks.filter(m => m.getBoundingClientRect().bottom < y - 8).pop();
  if (!pick) return;
  const sec = pick.matches('.cl-home-in > *');
  const target = pick.classList.contains('letter') ? pick.nextElementSibling
    : sec ? ['.pill.primary', '.cl-deal', '.cl-news', '.cl-cap', '.tile', 'button'].map(q => pick.querySelector(q)).find(Boolean)
    : pick.querySelector('.tile, .all-games, .line-chip, [data-edit-home]');
  target?.focus({ preventScroll: true });
  pick.scrollIntoView({ block: sec ? 'start' : 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
addEventListener('gamepadconnected', () => {
  if (!pollPads.on && !padFromApp) { pollPads.on = true; requestAnimationFrame(pollPads); }
  padHints(true);
});
// In the app, Windows' own controller input arrives here instead. Once it does, the browser's
// gamepad reading stands down so a press doesn't count twice.
let padFromApp = false;
window.junctionPad = k => {
  padFromApp = true;
  padHints(true);
  if (document.hidden) return;
  padPress(k);
};
window.junctionPadConnected = on => { if (on) padFromApp = true; padHints(on); };
addEventListener('gamepaddisconnected', () => padHints([...navigator.getGamepads()].some(Boolean)));
// While a controller is connected, a small bar at the bottom says what its buttons do.
function padHints(on) {
  let bar = $('#pad-hints');
  if (!on) return bar?.remove();
  if (bar) return;
  const k = (key, label) => `<span><kbd class="pad">${key}</kbd>${label}</span>`;
  document.body.insertAdjacentHTML('beforeend', `<div class="pad-hints" id="pad-hints" aria-hidden="true">
    ${k('A', 'Open')}${k('B', 'Back')}${k('X', 'Menu')}${k('Y', 'Search')}${k('☰', 'Settings')}${k('LB RB', 'Tabs')}${k('LT RT', 'Rows')}</div>`);
}

