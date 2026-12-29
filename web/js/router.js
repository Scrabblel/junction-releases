// ---------- render + routing ----------
function sectionOf(view) {
  // A game page belongs to the tab you opened it from.
  if (view.name === 'game' && view.from) return view.from;
  if (view.name === 'price' && view.from === 'price' && view.up) return sectionOf(view.up);  // a DLC opened from its game's page
  if (view.name === 'stats') return 'stats';
  if (view.name === 'home' || (view.name === 'price' && view.from === 'home')) return 'home';
  if (view.name === 'store' || view.name === 'browse' || (view.name === 'price' && view.from !== 'wishlist')) return 'store';
  if (view.name === 'wishlist' || view.name === 'price') return 'wishlist';
  return 'library';
}
// Home → Library → Store → Wishlist → Stats: moving right slides in from the right; opening a game zooms in.
const SECTION_ORDER = ['home', 'library', 'store', 'wishlist', 'stats'];
const pageDepth = v => ['game', 'price', 'browse'].includes(v.name) ? 1 : 0;
function pageDirection(from, to) {
  if (!from) return '';
  if (pageDepth(from) !== pageDepth(to)) return pageDepth(to) > pageDepth(from) ? 'in' : 'out';
  const a = SECTION_ORDER.indexOf(sectionOf(from)), b = SECTION_ORDER.indexOf(sectionOf(to));
  return a === b || a < 0 || b < 0 ? '' : b > a ? 'fwd' : 'back';
}
async function render() {
  const section = sectionOf(state.view);
  $('#app').dataset.section = section;
  $('#app').dataset.density = prefs.density;
  $('#app').dataset.view = state.view.name;
  document.querySelectorAll('.nav button').forEach(b => b.toggleAttribute('aria-current', b.dataset.nav === section));
  document.querySelectorAll('.nav button[aria-current]').forEach(b => b.setAttribute('aria-current', 'page'));
  slideMarker($('.nav'), 'nav');
  closeMenu();
  // Fade new pages in, but not re-renders of the same page (filters, toggles).
  const key = `${state.view.name}:${state.view.id || ''}`, main = $('#main');
  render.fresh = key !== render.last;  // a page just opened, not drawn again (filters, a refresh)
  if (key !== render.last) {
    render.last = key;
    keepStrips();
    stopTrailer();
    render.dir = pageDirection(render.prev, state.view);
    main.classList.remove('enter');
    if (!render.dir) { void main.offsetWidth; main.classList.add('enter'); }
    $('#app').classList.remove('top-hidden', 'gp-stuck');
  }
  render.prev = { ...state.view };
  if (state.view.name !== 'game' && state.view.name !== 'price') main.style.removeProperty('--game');
  if (firstScan) return scanPage();  // no games to show yet
  if (section === 'stats' && state.view.name !== 'game') return renderStats();
  // A deal on Classic's Home opens its store page, which stays under Home (Back returns there).
  if (section === 'home' && state.view.name === 'price') {
    if (!(await ensureStore())) return;
    if (store.games[state.view.id]) return renderPrice(store.games[state.view.id]);
    state.view = { name: 'home' };
  }
  // A game page opened from the Store or Wishlist still belongs to those tabs, but it's a game page.
  if ((section === 'store' || section === 'wishlist') && state.view.name !== 'game') {
    if (!(await ensureStore())) return;
    if (countryNote) {
      toast(`Prices are for ${countryName(countryNote)}. To choose another country, click its name at the top of the Store.`);
      countryNote = null;
    }
    if (state.view.name === 'price' && store.games[state.view.id]) return renderPrice(store.games[state.view.id]);
    if (state.view.name === 'price') state.view = { name: section };
    if (state.view.name === 'browse') return renderBrowse();
    return section === 'store' ? renderFront() : renderWishlist();
  }
  if (state.view.name === 'game') {
    const g = findGame(state.view.id);
    if (g) return layout().game(g);
    state.view = { name: 'home' };
  }
  if (state.view.name === 'library') return layout().library();
  layout().home();
}
// The panel above the rows changes height from game to game (a logo or a long name, achievements, a
// news line). When the page is scrolled down, scroll by the same amount so the rows stay where they are.
const focusSize = new ResizeObserver(([e]) => {
  if (!e.target.isConnected) return focusSize.unobserve(e.target);
  const el = e.target, h = el.offsetHeight, was = +el.dataset.h || h, main = $('#main'), home = el.closest('.home');
  el.dataset.h = h;
  if (h === was || main.scrollTop < 1 || !home) return;
  // Not while the rows open or close, which changes it on purpose. A game chosen meanwhile (a quick controller)
  // may have moved with it, so look again once they're open. (The rows sliding in afterwards move nothing.)
  if (home.matches('.intro, .leaving') || Date.now() < introLock) {
    clearTimeout(focusSize.later);
    focusSize.later = setTimeout(chosenInView, Math.max(0, introLock - Date.now()) + 60);
    return;
  }
  main.scrollTop += h - was;
  lastY = main.scrollTop;
});
// The game chosen with the controller or the keyboard all in view again (not under the top bar).
function chosenInView() {
  const el = document.activeElement, main = $('#main');
  if (!el?.matches(':focus-visible') || !main.contains(el)) return;
  const r = el.getBoundingClientRect(), m = main.getBoundingClientRect();
  if (r.top >= m.top && r.bottom <= m.bottom) return;
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (!$('#app').classList.contains('top-hidden')) clearOfBar(el);
  lastY = main.scrollTop;
}
const renderPage = render;
render = async function () {
  const r = await renderPage();
  const f = $('#focus');
  if (f && !f.dataset.h) { f.dataset.h = f.offsetHeight; focusSize.observe(f); }
  measureTop();
  placeMarkers();
  markPicked();
  if (render.dir) { slidePage(render.dir); render.dir = ''; }
  return r;
};
const PAGE_MOVES = {
  fwd: [{ opacity: 0, translate: '56px 0' }, { opacity: 1, translate: '0 0' }],
  back: [{ opacity: 0, translate: '-56px 0' }, { opacity: 1, translate: '0 0' }],
  in: [{ opacity: 0, scale: '.985' }, { opacity: 1, scale: '1' }],
  out: [{ opacity: 0, scale: '1.015' }, { opacity: 1, scale: '1' }],
};
// The page's parts move, not the page itself, so its fixed backdrop stays put.
function slidePage(dir) {
  const page = $('#main').firstElementChild;
  if (!page || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of page.children) {
    if (el.matches('.backdrop, .scroll-hint, .cl-side')) continue;
    el.animate(PAGE_MOVES[dir], { duration: 380, easing: 'cubic-bezier(.2, .7, .2, 1)', fill: 'backwards' });
  }
}
function go(view) {
  // A Store game opened from a list (or Browse, from the Store's front page): Back returns to the same place, with the
  // same game selected.
  const was = state.view.name;
  if (view.name === 'price' ? ['store', 'wishlist', 'browse'].includes(was) : view.name === 'browse' && was === 'store') {
    state.scroll[was] = $('#main').scrollTop;
    const a = document.activeElement;  // not in a menu: that one was opened on a game
    state.backFocus[was] = focusKey($('#main').contains(a) ? a : pageFocus?.isConnected ? pageFocus : null);
  }
  state.view = view;
  return render().then(() => { $('#main').scrollTop = 0; });
}
// What scrolls on a page: Classic's Home scrolls in its own pane, every other page in #main.
const scroller = name => (name === 'home' && $('#main .classic[data-pick="home"] #cl-page')) || $('#main');
function open(id, from, tab, backTo) {
  // Remember where we came from, so Back returns to the same row or letter. Each game page keeps its own way back
  // (a game opened from another game goes back where that one would; a price page hands back its game's).
  const prev = state.view;
  let back = backTo;
  if (['home', 'library', 'store', 'wishlist', 'stats', 'price', 'browse'].includes(prev.name)) {
    state.scroll[prev.name] = scroller(prev.name).scrollTop;
    state.backFocus[prev.name] = focusKey(document.activeElement);  // the very card you opened, for Back
    back ||= prev.name === 'price' && prev.back === (findGame(id)?.id || id) ? prev.gameBack : { ...prev };
  }
  back ||= prev.name === 'game' ? prev.back : null;
  state.returnTo = back || state.returnTo;
  from = from || (state.view.name === 'game' ? state.view.from : sectionOf(state.view));
  if (state.view.id !== (findGame(id)?.id || id)) state.gameTab = null;
  if (tab) state.gameTab = tab;
  state.view = { name: 'game', id: findGame(id)?.id || id, from, back: state.returnTo };
  $('#app').dataset.drawer = '';
  const z = zoomSource();
  return render().then(() => { zoomInto(z); focusPlay(); });
}
function leavePrice() {
  if (state.view.from === 'price' && state.view.up) {  // a DLC or a similar game, back to the game it was opened from
    const id = state.view.id;
    state.view = state.view.up;
    return render().then(() => {
      $('#main').scrollTop = 0;
      const el = document.querySelector(`#main :is(.more-like, .dlc-list) [data-price="${CSS.escape(id)}"]`);
      if (el?.offsetParent) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    });
  }
  if (state.view.over) {  // opened over a page (its menu, a game in Classic's list): back to that page, as it was
    const to = state.view.over;
    state.view = { ...to };
    return render().then(() => {
      scroller(to.name).scrollTop = state.scroll[to.name] || 0;
      findByKey(state.backFocus[to.name])?.focus({ preventScroll: true });
    });
  }
  if (state.view.from === 'library') return state.view.back ? open(state.view.back, state.view.gameFrom, state.view.gameTab, state.view.gameBack) : go({ name: 'library' });
  if (state.view.from === 'home') return backHome(`[data-price="${CSS.escape(state.view.id)}"]`);  // a suggestion on Classic's Home
  const to = ['wishlist', 'browse'].includes(state.view.from) ? state.view.from : 'store';
  const id = state.view.id;
  return go({ name: to }).then(() => {
    $('#main').scrollTop = state.scroll[to] || 0;
    const had = findByKey(state.backFocus[to]);
    if (had?.dataset.price === id) had.focus({ preventScroll: true });
  });
}
// Home opens at its top, like any other page (#main keeps the scroll of the page before otherwise).
function goHome() { state.view = { name: 'home' }; return render().then(() => { scroller('home').scrollTop = 0; }); }
// Back to Home where you left it, on the card you opened.
function backHome(sel) {
  const y = state.scroll.home || 0;
  state.view = { name: 'home' };
  return render().then(() => { scroller('home').scrollTop = y; $(`#main ${sel}`)?.focus({ preventScroll: true }); });
}
function goBack() {
  const back = state.view.back || state.returnTo || 'home', to = typeof back === 'string' ? { name: back } : back;
  const y = state.scroll[to.name] || 0, id = state.view.id, from = zoomTarget();
  state.view = { ...to };
  render().then(() => {
    scroller(to.name).scrollTop = y;
    const q = id && CSS.escape(id);
    // The card you opened the game with; or else one that opens it (the same game can be on a page more than
    // once, so the one in view).
    const had = findByKey(state.backFocus[to.name]);
    const els = q ? [...document.querySelectorAll(`#main [data-focus="${q}"], #main [data-cl-pick="${q}"], #main [data-open="${q}"]`)] : [];
    const seen = els.find(e => { const r = e.getBoundingClientRect(); return r.height && r.top >= 0 && r.bottom <= innerHeight; });
    ((had && $('#main').contains(had) && had.matches(`[data-open="${q}"], [data-focus="${q}"], [data-cl-pick="${q}"]`) && had) || seen || els[0])?.focus({ preventScroll: true });
    zoomHome(from);
  });
}
function closePops() {
  state.pop = null;
  document.querySelectorAll('.pop.open').forEach(p => { p.classList.remove('open'); p.querySelector('[data-pop]')?.setAttribute('aria-expanded', 'false'); });
}
function resetLibraryFilters() {
  state.clQuery = ''; state.clFilter = 'all';  // Classic's own
  state.query = ''; state.lines.clear(); state.accounts.clear(); state.genre = ''; state.collection = ''; state.showAll = false; state.special = '';
}
// A store page opened for a game in your library. From its own page, Back returns to the game; from anywhere else, to
// the page you were on.
function openPriceOf(id, from) {
  const v = state.view;
  if (v.name === 'game') return go({ name: 'price', id, from: 'library', back: v.id, gameFrom: v.from, gameBack: v.back, gameTab: state.gameTab });
  const a = document.activeElement;
  state.scroll[v.name] = scroller(v.name).scrollTop;
  state.backFocus[v.name] = focusKey($('#main').contains(a) ? a : pageFocus?.isConnected ? pageFocus : null);
  return go({ name: 'price', id, from: from || sectionOf(v), over: { ...v } });
}
// From a library game to its prices in the Store.
async function comparePrices(t) {
  if (!store) {
    const view = state.view;
    toast('Fetching prices…');
    const ok = await loadStoreQuiet();
    if (state.view !== view) return;
    if (!ok) return toast('Junction couldn’t load prices right now. Try again in a minute.');
  }
  const n = normTitle(t.name);
  const sg = Object.values(store.games).find(x => t.steamAppId && x.steamAppId === t.steamAppId)
    || Object.values(store.games).find(x => normTitle(x.title) === n);
  if (sg) return openPriceOf(sg.id);
  open(t.id);
  toast(host.inApp ? `No store sells ${t.name} right now.` : `${t.name} isn't in this preview's price snapshot.`);
}
