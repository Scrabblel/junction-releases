// ---------- events ----------
document.addEventListener('click', e => {
  // Ctrl or Shift and click picks games in the Library (select.js) instead of opening them.
  if ((e.ctrlKey || e.metaKey || e.shiftKey) && canPick() && !e.target.closest('[data-quick]')) {
    const card = e.target.closest(PICKABLE);
    if (card) { e.preventDefault(); return pickCard(card, e.shiftKey); }
  }
  if (e.target.closest?.('#recap-open')) return yearRecap();
  const rid = e.target.closest?.('[data-uninstall]');  // Stats' disk space
  if (rid) return uninstallDialog(findGame(rid.dataset.uninstall));
  const stop = e.target.closest('[data-stop]');
  if (stop) { e.preventDefault(); return stopDialog(stop.dataset.stop); }
  const running = e.target.closest('.pill.running');
  if (running) { e.preventDefault(); return focusGame(running.dataset.run.split(':').slice(1).join(':')); }
  const quick = e.target.closest('[data-quick]');
  if (quick) {
    e.preventDefault();
    const g = findGame(quick.dataset.quick);
    return g && startGame(g);
  }
  if (e.target.closest('#signed-in') && $('#ctx')?.dataset.kind === 'profile') return closeMenu();
  if (!e.target.closest('#ctx')) closeMenu();
  if (state.pop && !e.target.closest('.pop')) closePops();
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.pop) {
    const was = state.pop === t.dataset.pop;
    closePops();
    if (!was) { state.pop = t.dataset.pop; t.parentElement.classList.add('open'); t.setAttribute('aria-expanded', 'true'); }
    return;
  }
  if (t.dataset.pick) return pickOption(t.dataset.pick, t.dataset.v);
  if (t.dataset.genre && state.view.name === 'browse') {
    const g = t.dataset.genre, b = state.browse;
    b.genres.has(g) ? b.genres.delete(g) : b.genres.add(g);
    b.limit = 60;
    return renderBrowse();
  }
  if (t.id === 'on-sale') { state.browse.onSale = !state.browse.onSale; state.browse.limit = 60; return renderBrowse(); }
  if (t.id === 'show-owned') { prefs.showOwned = !prefs.showOwned; savePrefs(); return renderBrowse(); }
  if ('lineClear' in t.dataset) { state.lines.clear(); return render(); }
  if (t.dataset.pal) return palRun(Number(t.dataset.pal), e.ctrlKey || e.metaKey);
  if (t.id === 'palette-btn') return openPalette();
  if (t.id === 'friends-btn') return friendsPanel();
  if (t.dataset.shot) {
    const i = Number(t.dataset.shot);
    return state.view.name === 'price' ? openShots(store.games[state.view.id].screenshots || [], i) : lightbox(shownGame(), i);
  }
  if (t.dataset.unwish) {
    const sg = store.games[t.dataset.unwish];
    setWished(sg.id, false);
    renderWishlist();
    return toast(`Removed ${sg.title} from your wishlist.`);
  }
  if (t.id === 'lb-prev') return stepLightbox(-1);
  if (t.id === 'lb-next') return stepLightbox(1);
  if (t.id === 'search-store') { state.browse.q = state.query.trim(); state.browse.limit = 60; return go({ name: 'browse' }); }
  if (t.dataset.open) return open(t.dataset.open, undefined, t.dataset.tab);
  if (t.id === 'theme-btn') {
    if (!STYLES[style()].themes) return toast(`The ${STYLES[style()].name} style is always dark.`);
    const order = ['dark', 'light', 'system'];
    prefs.theme = order[(order.indexOf(prefs.theme) + 1) % order.length];
    savePrefs(); applyTheme();
    return toast(`Theme: ${THEMES[prefs.theme]}`);
  }
  if ('home' in t.dataset) return goBack();
  if (t.dataset.line) {
    state.lines.has(t.dataset.line) ? state.lines.delete(t.dataset.line) : state.lines.add(t.dataset.line);
    state.view = { name: 'library' };
    return render();
  }
  if (t.dataset.scope) {
    prefs.scope = t.dataset.scope; savePrefs();
    // Stay on the button (with a controller there's nothing else to go back to).
    const keep = focusKey(t), y = $('#main').scrollTop;
    return render().then(() => { $('#main').scrollTop = y; findByKey(keep)?.focus({ preventScroll: true }); });
  }
  if (t.dataset.account) {
    state.accounts.has(t.dataset.account) ? state.accounts.delete(t.dataset.account) : state.accounts.add(t.dataset.account);
    state.view = { name: 'library' };
    return render();
  }
  if ('country' in t.dataset) return countryDialog();
  if (t.dataset.nav === 'home') return goHome();
  if (t.dataset.nav) return go({ name: t.dataset.nav });
  if (t.dataset.wishDlc) return wishDlc(t);
  // A DLC or a similar game on a store page opens its own, and Back returns to the game you came from.
  if (t.dataset.price && state.view.name === 'price' && t.closest('.dlc-list, .more-like')) return go({ name: 'price', id: t.dataset.price, from: 'price', up: { ...state.view } });
  if (t.dataset.price) {
    if (state.view.name === 'home') state.scroll.home = scroller('home').scrollTop;
    // From a game page, Back on the store page returns to that game.
    if (shownGame() || state.view.name === 'stats') return openPriceOf(t.dataset.price);
    const from = t.dataset.from || (state.view.name === 'browse' ? 'browse' : sectionOf(state.view)), z = zoomSource();
    return go({ name: 'price', id: t.dataset.price, from }).then(() => zoomInto(z));
  }
  if ('back' in t.dataset) return leavePrice();
  if (t.dataset.unfilter) {
    const k = t.dataset.unfilter, b = state.browse;
    if (k === 'q') b.q = '';
    else if (k === 'sale') b.onSale = false;
    else if (k === 'price') b.maxPrice = '';
    else if (k.startsWith('genre:')) b.genres.delete(k.slice(6));
    else if (k.startsWith('shop:')) state.shops.delete(k.slice(5));
    b.limit = 60;
    return renderBrowse();
  }
  if (t.dataset.jump) return jumpTo(t.dataset.jump);
  if ('expand' in t.dataset) return expandIntro();
  if (t.dataset.gameTab && shownGame()) {
    state.gameTab = t.dataset.gameTab;
    redrawHoldingPlace();
    return document.querySelector(`[data-game-tab="${state.gameTab}"][role="tab"]`)?.focus({ preventScroll: true });
  }
  if ('miniPlay' in t.dataset && shownGame()) return startGame(shownGame());
  if (t.dataset.update) return updateGame(t.dataset.update);
  if (t.dataset.achFilter) {
    const f = state.achFilter = t.dataset.achFilter;
    state.achAll = false;
    return fillAchievements(shownGame()).then(() => $(`[data-ach-filter="${f}"]`)?.focus({ preventScroll: true }));
  }
  if ('achMore' in t.dataset) { state.achAll = true; return fillAchievements(shownGame()).then(() => $('[data-ach-filter][aria-pressed="true"]')?.focus({ preventScroll: true })); }
  if (t.dataset.clPick) return classicPick(t.dataset.clPick);
  if (t.dataset.clFeat) return classicFeat(Number(t.dataset.clFeat));
  if (t.dataset.sfFeat) return showFeature(Number(t.dataset.sfFeat));
  if (t.dataset.sfwish) {
    wishToggle(store.games[t.dataset.sfwish]);
    const btn = $('#sf-feat .wish-btn');
    if (isWished(t.dataset.sfwish)) popStar(btn);
    return btn?.focus({ preventScroll: true });
  }
  if ('clGenreOff' in t.dataset) { state.genre = ''; return redrawHoldingPlace(); }
  if (t.dataset.clFilter) { state.clFilter = t.dataset.clFilter; return refreshClassicList(); }
  if ('revealName' in t.dataset) {
    const txt = t.closest('.txt');
    txt.innerHTML = `<b>${esc(t.dataset.revealName)}</b>${t.dataset.reveal ? `<span>${esc(t.dataset.reveal)}</span>` : ''}`;
    return;
  }
  if (t.dataset.swish) {
    const id = t.dataset.swish, on = !isWished(id);
    setWished(id, on);
    if (state.view.name === 'wishlist') {
      // The tile goes; the selection moves on to the first one left.
      renderWishlist();
      ($(`#main [data-sfocus]`) || $('#main button'))?.focus({ preventScroll: true });
      return toast(`Removed ${store.games[id].title} from your wishlist.`);
    }
    setStoreFocus(id);
    const btn = $(`#focus [data-swish="${CSS.escape(id)}"]`);
    if (on) popStar(btn);
    return btn?.focus({ preventScroll: true });
  }
  if ('dlcMore' in t.dataset) {
    const rest = [...t.parentNode.querySelectorAll('.dlc-row[hidden]')];
    rest.forEach(r => { r.hidden = false; });
    t.remove();
    return rest[0]?.querySelector('button')?.focus({ preventScroll: true });
  }
  if ('editHome' in t.dataset) return homeSectionsDialog();
  if (t.dataset.see) {
    resetLibraryFilters();
    prefs.scope = 'all';  // all of the row's games, also when the Library was on Installed
    const s = t.dataset.see;
    if (s.startsWith('col:')) state.collection = s.slice(4);
    else if (SPECIAL[s]) { state.special = s; state.sort = SPECIAL[s][2]; }
    else state.sort = prefs.libSort || 'name';
    return go({ name: 'library' });
  }
  if (t.dataset.menu) {
    const g = findGame(t.dataset.menu), r = t.getBoundingClientRect();
    return g && contextMenu(g, r.left, r.bottom + 6);
  }
  if (t.dataset.unlib) {
    if (t.dataset.unlib === 'special') state.special = '';
    if (t.dataset.unlib === 'query') state.query = '';
    return renderLibrary();
  }
  if (t.dataset.option) return chooseOption(Number(t.dataset.option));
  if (t.dataset.density) { prefs.density = t.dataset.density; savePrefs(); return render(); }
  if (t.dataset.copy) { state.copy[state.view.id] = t.dataset.copy; return render(); }
  if (t.dataset.libGenre) { resetLibraryFilters(); prefs.scope = 'all'; state.genre = t.dataset.libGenre; return go({ name: 'library' }); }
  if (t.dataset.collection) {
    state.collection = state.collection === t.dataset.collection ? '' : t.dataset.collection;
    state.view = { name: 'library' };
    return render();
  }
  if (t.dataset.inCollection) {
    const g = shownGame(), col = prefs.collections.find(c => c.name === t.dataset.inCollection);
    return g && col && toggleCollection(g, col);
  }
  if (t.dataset.shop) {
    state.shops.has(t.dataset.shop) ? state.shops.delete(t.dataset.shop) : state.shops.add(t.dataset.shop);
    state.browse.limit = 60;
    return render();
  }
  if (t.dataset.storeTab) return go({ name: t.dataset.storeTab });
  if (t.dataset.browse) return presetBrowse(t.dataset.browse);
  if (t.id === 'more-browse') { state.browse.limit += 60; return renderBrowse(); }
  if (t.id === 'clear-filters') { state.shops.clear(); return presetBrowse(''); }
  if (t.id === 'show-owned-hits') { prefs.showOwned = true; savePrefs(); renderBrowse(); return $('#show-owned')?.focus({ preventScroll: true }); }
  if (t.id === 'wish' && state.view.name === 'price') {
    const id = state.view.id;
    setWished(id, !isWished(id));
    renderPrice(store.games[id]);
    $('#wish')?.focus({ preventScroll: true });
    if (isWished(id)) popStar($('#wish'));
    return toast(isWished(id) ? `Added ${store.games[id].title} to your wishlist.` : `Removed ${store.games[id].title} from your wishlist.`);
  }

  const g = shownGame();
  const copy = g && activeCopy(g);
  switch (t.id) {
    case 'play': case 'install': return g && startGame(g);
    case 'forget-choice': forgetChoice(g); savePrefs(); redrawShown(); return startGame(g);
    case 'fav': return toggleFav(g);
    case 'perfect': return g && perfectMoment(g);
    case 'hide': return toggleHide(g);
    case 'uninstall': return uninstallDialog(g);
    case 'cover': return coverDialog(g);
    case 'folder': {
      const c = g.copies.find(isInstalled) || copy;
      return host.openFolder(c).then(r => r?.prototype ? toast(`Preview only: the app opens ${c.installDir}`, c.launcher)
        : r?.error && toast(r.error, c.launcher));
    }
    case 'remove':
      prefs.manual = prefs.manual.filter(m => !idsOf(g).includes(m.id)); savePrefs(); buildTitles();
      toast(`Removed ${g.name}.`, 'manual'); return goHome();
    case 'prefer-launcher':
      prefs.launcherOrder = [copy.launcher, ...prefs.launcherOrder.filter(l => l !== copy.launcher)];
      savePrefs(); buildTitles(); state.copy = {};
      render();
      return toast(`Games you own more than once now use ${lib.launchers[copy.launcher]} unless another copy is installed.`, copy.launcher);
    case 'compare': return comparePrices(g);
    case 'new-collection': return collectionDialog(g || null);
    case 'new-collection-side': return collectionDialog(null);
    case 'show-all': resetLibraryFilters(); prefs.scope = 'all'; return go({ name: 'library' });
    case 'clear-library': resetLibraryFilters(); return render();
    case 'delete-collection': {
      const name = state.collection;
      prefs.collections = prefs.collections.filter(c => c.name !== name); state.collection = '';
      prefs.smart = (prefs.smart || []).filter(c => c.name !== name);
      savePrefs(); render();
      return toast(`Deleted the collection ${name}. The games are still in your library.`);
    }
    case 'toggle-hidden': state.showHidden = !state.showHidden; return render();
    case 'save-smart': closePops(); return smartDialog();
    case 'add-game': return addGameDialog();
    case 'menu-btn': $('#app').dataset.drawer = $('#app').dataset.drawer === 'open' ? '' : 'open'; return;
    case 'rescan': return rescan();
    case 'signed-in': return profileMenu();
  }
});
// <details> toggles don't bubble, so listen while capturing.
document.addEventListener('toggle', e => {
  if (e.target.id === 'acc-more' && prefs.accountsOpen !== e.target.open) { prefs.accountsOpen = e.target.open; savePrefs(); }
}, true);
document.addEventListener('input', e => {
  if (e.target.id === 'cl-q') { state.clQuery = e.target.value; refreshClassicList(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'show-owned') { prefs.showOwned = e.target.checked; savePrefs(); const y = $('#main').scrollTop; return render().then(() => { $('#main').scrollTop = y; $('#show-owned')?.focus({ preventScroll: true }); }); }  // the Store front's box
});
// Typing in either store search box shows the results on Browse all, keeping the cursor in the box.
let searchTimer;
document.addEventListener('input', e => {
  if (e.target.id !== 'store-search' && e.target.id !== 'browse-search') return;
  if (e.target.id === 'store-search') cleanBrowse();  // from the front page: every game, not what Browse was set to before
  state.browse.q = e.target.value;
  liveFailed = null;  // a new search may reach every store again
  state.browse.limit = 60;
  clearTimeout(searchTimer);
  // With the controller's keyboard, wait for a pause between letters, and leave the selection on the keyboard.
  const kb = !!$('#vkb'), on = state.view.name;
  searchTimer = setTimeout(async () => {
    if (state.view.name !== on) return;  // on to another page meanwhile
    const y = $('#main').scrollTop;
    if (state.view.name === 'browse') { renderBrowse(); $('#main').scrollTop = y; } else await go({ name: 'browse' });
    if (kb && $('#vkb')) return vkbShow();
    const box = $('#browse-search');
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, kb ? 650 : 180);
});
// The Library's name filter narrows the grid as you type, keeping the cursor in the box.
let libTimer;
document.addEventListener('input', e => {
  if (e.target.id !== 'lib-search') return;
  state.query = e.target.value;
  clearTimeout(libTimer);
  const kb = !!$('#vkb');
  libTimer = setTimeout(() => {
    if (state.view.name !== 'library') return;
    const y = $('#main').scrollTop;
    renderLibrary();
    if (kb && $('#vkb')) { $('#main').scrollTop = y; return; }
    const box = $('#lib-search');
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, kb ? 450 : 150);
});
// Pointing at a game, by mouse or keyboard, shows its art behind Home and the Library. Its trailer plays only while
// you stay on it: a page opening on a game doesn't start one, and moving off the game (to anything but its own panel,
// or out of the window) stops it.
let pointTimer, lastInput = 'mouse';
addEventListener('mousemove', e => { if (e.isTrusted && !document.documentElement.classList.contains('pad-input')) lastInput = 'mouse'; }, true);
addEventListener('keydown', () => { lastInput = 'key'; }, true);
function offGame(e) {
  // The mouse moving off a game, but not the page scrolling under a mouse you aren't using.
  if (e.type !== 'focusin' && (lastInput !== 'mouse' || document.documentElement.classList.contains('pad-input'))) return;
  clearTimeout(pointTimer);
  if (queueTrailer.appid || $('video.trailer')) queueTrailer(null);
}
function onPoint(e) {
  const sel = e.target.closest?.('[data-sfocus]');
  if (sel && (state.view.name === 'store' || state.view.name === 'wishlist')) {
    clearTimeout(pointTimer);
    return pointTimer = setTimeout(() => {
      const appid = store.games[sel.dataset.sfocus]?.steamAppId;
      if (state.view.name === 'store') return sel.isConnected && queueTrailer(appid, sel.querySelector('.sf-stage, .art'));
      if (sel.dataset.sfocus !== state.sfocus) setStoreFocus(sel.dataset.sfocus);
      queueTrailer(appid);
    }, e.type === 'focusin' ? 0 : 90);
  }
  const el = e.target.closest?.('[data-focus]');
  if (el && (state.view.name === 'home' || state.view.name === 'library')) {
    clearTimeout(pointTimer);
    return pointTimer = setTimeout(() => {
      const t = findGame(el.dataset.focus);
      if (!t) return;
      // Big screen's rows further down only change the art: the panel belongs to the big row at the top.
      if (el.closest('.big-rows')) setBackdrop(...artOf(t));
      else if (t.id !== state.focus) setFocus(t);
      else if (prefs.layout === 'big') setBackdrop(...artOf(t));
      queueTrailer(t.steamAppId);
    }, e.type === 'focusin' ? 0 : 90);
  }
  if (e.target.closest?.('.big-first #focus') && state.focus) setBackdrop(...artOf(findGame(state.focus)));
  if (!e.target.closest?.('#focus, #ctx, #layer')) offGame(e);
}
document.addEventListener('mouseover', onPoint);
document.addEventListener('focusin', onPoint);
document.addEventListener('mouseout', e => { if (!e.relatedTarget && e.isTrusted) offGame(e); });
document.addEventListener('contextmenu', e => {
  const el = e.target.closest('[data-open], [data-cl-pick]');  // a cover or row, or a game in Classic's list
  const t = el && findGame(el.dataset.open || el.dataset.clPick);
  const sg = !t && store?.games[e.target.closest('[data-price]')?.dataset.price];  // or a Store game
  if (!t && !sg) return;
  e.preventDefault();
  t ? contextMenu(t, e.clientX, e.clientY) : storeMenu(sg, e.clientX, e.clientY, e.target);
});
// The Store's menu from the keyboard or a controller, on the Store game that's selected.
function storeMenuHere() {
  const el = document.activeElement?.closest?.('[data-price]'), sg = store?.games[el?.dataset.price];
  if (!sg) return false;
  const r = el.getBoundingClientRect();
  storeMenu(sg, r.left + 20, r.top + 20, el);
  return true;
}
// Scrolling the page closes the right-click menu; scrolling inside the menu itself doesn't.
addEventListener('scroll', e => { if (!(e.target instanceof Element && e.target.closest('#ctx'))) closeMenu(); }, true);
addEventListener('toggle', e => { if (e.target.matches?.('details.tech')) state.techOpen = e.target.open; }, true);
addEventListener('resize', closeMenu);
addEventListener('resize', () => sizeIntro());
addEventListener('resize', () => { measureTop(); placeMarkers(); });
// Pointing at the top edge brings the bar back.
addEventListener('mousemove', e => { if (e.clientY < 56 && !document.documentElement.classList.contains('pad-input') && $('#app').classList.contains('top-hidden')) { $('#app').classList.remove('top-hidden'); topLock = Date.now() + 420; } }, { passive: true });
// A turn of the wheel upwards brings it back at once, before the page has even started to move.
$('#main').addEventListener('wheel', e => {
  if (e.deltaY < 0 && !e.ctrlKey && $('#app').classList.contains('top-hidden') && !document.querySelector('.pop.open')) {
    $('#app').classList.remove('top-hidden');
    topLock = Date.now() + 420;
  }
}, { passive: true });
measureTop();
document.fonts?.ready.then(() => { measureTop(); placeMarkers(); });
let lastY = 0, topLock = 0;
function measureTop() { $('#app').style.setProperty('--top-h', `${$('.topbar').offsetHeight}px`); }
$('#main').addEventListener('scroll', e => {
  const app = $('#app'), fb = $('#main .fbar'), y = e.target.scrollTop, dy = y - lastY;
  lastY = y;
  app.classList.toggle('scrolled', y > 8);
  // Hide the top bar while scrolling down, bring it back on the way up. The bar's own slide changes the
  // page height, so ignore the scroll events that causes.
  if (!document.querySelector('.pop.open')) {
    // At the very bottom, a jump up is the page settling after the bar hid, not the user scrolling.
    const atEnd = y + e.target.clientHeight >= e.target.scrollHeight - 2;
    const hide = y < 80 ? false : dy > 6 ? true : dy < -6 && !atEnd ? false : null;
    // Bringing the bar back never waits; hiding it again waits until it has finished sliding in.
    if (hide !== null && hide !== app.classList.contains('top-hidden') && (!hide || Date.now() > topLock)) {
      if (hide) measureTop();
      app.classList.toggle('top-hidden', hide);
      topLock = Date.now() + 420;
    }
  }
  // Game page: once the big Play button scrolls away, the tab bar shows the game's name and Play.
  const pb = $('#main #play, #main #install'), bar = $('#main .gp-bar');
  const line = bar && e.target.getBoundingClientRect().top + (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight;
  app.classList.toggle('gp-stuck', !!pb && !!bar && pb.getBoundingClientRect().bottom < line);
  app.classList.toggle('fbar-stuck', !!fb && fb.getBoundingClientRect().top <= e.target.getBoundingClientRect().top + 1 && e.target.scrollTop > 0);
}, { passive: true });
// Scrolling down on Home or the Store brings in the other rows; scrolling up at the top puts them away,
// straight away: the moment an upward scroll reaches the top, or an upward turn of the wheel while there.
let wheelAt = 0, wheelUp = false, wheelFromTop = false, touchY = null;
$('#main').addEventListener('wheel', e => {
  const h = introPage();
  if (!h || e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
  const main = $('#main');
  wheelAt = Date.now();
  wheelUp = e.deltaY < 0;
  if (Date.now() < introLock) return e.preventDefault();
  if (h.classList.contains('intro')) {
    if (e.deltaY > 0) { e.preventDefault(); expandIntro(); }
  } else if (e.deltaY < 0 && main.scrollTop <= 1) { e.preventDefault(); collapseIntro(); }
}, { passive: false });
$('#main').addEventListener('scroll', e => {
  if (e.target.scrollTop <= 1 && wheelUp && Date.now() - wheelAt < 300) collapseIntro();
}, { passive: true });
$('#main').addEventListener('touchstart', e => { touchY = e.touches[0].clientY; wheelFromTop = $('#main').scrollTop <= 0; }, { passive: true });
$('#main').addEventListener('touchmove', e => {
  const h = introPage();
  if (!h || touchY == null) return;
  const dy = e.touches[0].clientY - touchY;
  if (h.classList.contains('intro') && dy < -30) { touchY = null; expandIntro(); }
  else if (!h.classList.contains('intro') && dy > 60 && wheelFromTop && $('#main').scrollTop <= 0) { touchY = null; collapseIntro(); }
}, { passive: true });
// Tab stays in the menu or dialog that's open, going round: the page behind it can't be seen or used meanwhile.
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.defaultPrevented) return;
  const box = document.getElementById('ctx') || document.querySelector('#layer > :not(.toast)');
  if (!box) return;
  const items = [...box.querySelectorAll('button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[inert]'));
  const i = items.indexOf(document.activeElement);
  // Somewhere in the middle the browser does it itself; also from something in the box that isn't on the list.
  if (i < 0 && box.contains(document.activeElement) && items.length) return;
  if (i >= 0 && (e.shiftKey ? i > 0 : i < items.length - 1)) return;
  e.preventDefault();
  items[e.shiftKey ? items.length - 1 : 0]?.focus();
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return $('#pal-q') ? closeLayer() : openPalette(); }
  if ($('#pal-q')) {
    if (e.key === 'ArrowDown') { e.preventDefault(); return palMove(1); }
    if (e.key === 'ArrowUp') { e.preventDefault(); return palMove(-1); }
    if (e.key === 'Enter') { e.preventDefault(); return palRun(state.pal.index, e.ctrlKey || e.metaKey); }
  }
  if ($('#layer .lightbox') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return stepLightbox(e.key === 'ArrowLeft' ? -1 : 1);
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  if (!typing && !$('#layer .scrim') && !$('#ctx') && ['home', 'library', 'game', 'store', 'wishlist', 'browse', 'price', 'stats'].includes(state.view.name)) {
    const onControl = document.activeElement?.closest?.('button, a');
    if ((['PageDown', 'End'].includes(e.key) || (e.key === ' ' && !onControl)) && introPage()?.classList.contains('intro')) { e.preventDefault(); return expandIntro(); }
    if (['PageUp', 'Home'].includes(e.key) && introPage() && $('#main').scrollTop <= 0) { e.preventDefault(); return collapseIntro(); }
    const dir = !e.altKey && { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];  // Alt+←/→: back and forward
    if (dir) { e.preventDefault(); return moveFocus(dir); }
    if (state.view.name === 'library' && /^[a-z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) return jumpTo(e.key.toUpperCase());
  }
  if (e.key === 'F11' && host.inApp) { e.preventDefault(); return syncBigScreen(!bigFull); }
  // The context-menu key (or Shift+F10) on a focused game opens its menu.
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
    const el = document.activeElement?.closest?.('[data-open]'), t = el && findGame(el.dataset.open);
    if (t) { e.preventDefault(); const r = el.getBoundingClientRect(); return contextMenu(t, r.left + 20, r.top + 20); }
    if (storeMenuHere()) return e.preventDefault();
  }
  if (e.key === 'Escape') return stepBack();
  // The keyboard's own Back and Forward keys, and Alt+← / Alt+→ as in a browser.
  if (e.key === 'BrowserBack' || (e.altKey && e.key === 'ArrowLeft')) { e.preventDefault(); return stepBack(); }
  if (e.key === 'BrowserForward' || (e.altKey && e.key === 'ArrowRight')) { e.preventDefault(); return stepForward(); }
});
// The mouse's side buttons go back and forward. (The page has no browser history, so they did nothing before.)
addEventListener('mousedown', e => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
addEventListener('mouseup', e => {
  if (e.button !== 3 && e.button !== 4) return;
  e.preventDefault();
  if (e.button === 3) stepBack(); else stepForward();
});

// Back, as Esc, B and the mouse's back button do it: an open menu, pop-up or dialog closes first, then the page
// goes back. A page you go back from is remembered, so Forward can return to it.
const forwardTo = [];
function stepBack() {
  if (hideLaunch()) return;
  if (!$('#ctx') && !$('#layer .scrim') && clearPicked()) return;
  if ($('#ctx')) { if (!$('#ctx').subBack?.()) closeMenu(); return; }
  if ($('#layer .setup')) return setupWizard.back();
  if (state.pop) { closePops(); return; }
  if ($('#layer .scrim')) return closeLayer();
  if ($('#app').dataset.drawer === 'open') { $('#app').dataset.drawer = ''; return; }
  const left = { view: state.view, tab: state.gameTab };
  if (state.view.name === 'game') goBack();
  else if (state.view.name === 'price') leavePrice();
  else if (state.view.name === 'browse') {
    go({ name: 'store' }).then(() => {
      $('#main').scrollTop = state.scroll.store || 0;
      findByKey(state.backFocus.store)?.focus({ preventScroll: true });
    });
  }
  else return;
  // Each way back sets a new state.view; going anywhere else replaces it, which ends the way forward.
  forwardTo.push({ ...left, at: state.view });
}
function stepForward() {
  const f = forwardTo.at(-1);
  if (!f || f.at !== state.view || document.querySelector('#ctx, #layer .scrim, #layer .setup')) return;
  forwardTo.pop();
  if (state.view.name !== 'game' && state.view.name !== 'price') state.scroll[state.view.name] = scroller(state.view.name).scrollTop;
  state.view = f.view;
  state.gameTab = f.tab;
  render().then(() => { $('#main').scrollTop = 0; });
}

function friendsPanel() {
  const fs = lib.friends || [];
  const group = (label, list) => !list.length ? '' : `<div class="fp-group">${esc(label)} <i>${list.length}</i></div>` + list.map(f => {
    const t = f.playing && titles.find(x => String(x.steamAppId) === String(f.playing.appid));
    const sg = !t && f.playing && store && Object.values(store.games).find(x => String(x.steamAppId) === String(f.playing.appid));
    const act = t ? `data-open="${esc(t.id)}"` : sg ? `data-price="${esc(sg.id)}" data-from="store"` : '';
    return `<${act ? `button ${act}` : 'div'} class="fp-row${f.playing ? ' in-game' : f.state ? ' online' : ''}">${avatar(f)}
      <span class="fp-text"><b>${esc(f.name)}</b><span>${esc(friendStatus(f))}</span></span>
      ${f.owns ? `<span class="fp-owns" title="Games you both have, or that are in the store snapshot">${f.owns} games</span>` : ''}</${act ? 'button' : 'div'}>`;
  }).join('');
  $('#layer').innerHTML = `
    <div class="scrim side" id="scrim">
      <div class="friends-panel" role="dialog" aria-modal="true" aria-labelledby="fp-title">
        <div class="fp-head"><h2 id="fp-title">Friends</h2><button class="icon-btn" id="fp-close" aria-label="Close">×</button></div>
        <div class="fp-list">
          ${group('Playing now', fs.filter(f => f.playing))}
          ${group('Online', fs.filter(f => !f.playing && f.state))}
          ${group('Offline', fs.filter(f => !f.playing && !f.state).sort((a, b) => (b.lastOnline || 0) - (a.lastOnline || 0)))}
          ${fs.length ? '' : '<p class="note">No Steam friends found. Friend lists that are set to private can\'t be read.</p>'}
        </div>
        <p class="note">${steamQuiet() ? 'Steam isn’t answering right now, so this is from a while ago.' : host.inApp ? 'Live from Steam.' : `As of the last scan (${esc(whenLower(lib.scannedAt) || 'unknown')}). The app keeps this live.`}</p>
      </div>
    </div>`;
  $('#scrim').onclick = e => { if (e.target.id === 'scrim' || e.target.closest('#fp-close') || e.target.closest('[data-open],[data-price]')) closeLayer(); };
  $('.friends-panel .fp-row, #fp-close')?.focus();
}
function stampScan() {
  checkSignIns();
  const fb = $('#friends-btn'), active = (lib.friends || []).filter(f => f.playing || f.state).length;
  fb.hidden = !(lib.friends || []).length;
  $('#friends-count').hidden = !active;
  $('#friends-count').textContent = active;
  fb.title = `Steam friends · ${active} online`;
  const d = new Date(lib.scannedAt * 1000);
  const si = $('#signed-in');
  // Your Steam profile picture, or the first letter of your name if there isn't one. It opens the settings menu.
  const me = accounts().find(a => a.steamId === lib.steamSignedIn);
  if (me?.avatar) si.innerHTML = `<img src="${esc(me.avatar)}" alt="">`;
  else if (lib.steamSignedIn) si.textContent = (accountName(lib.steamSignedIn).replace(/[^A-Za-z0-9]/g, '')[0] || 'S').toUpperCase();
  else si.innerHTML = ICON.person;
  si.classList.toggle('pic', !!me?.avatar);
  si.title = lib.steamSignedIn ? `Steam is signed in as ${accountName(lib.steamSignedIn)} · accounts and settings` : 'Accounts and settings';
  checkSteam();
  $('#rescan').title = `Rescan launchers (last scan ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`;
}
async function rescan() {
  const fresh = await host.rescan(), before = perfectBefore();
  if (!fresh) return toast('Preview only: this snapshot was scanned on your PC. The app rescans your launchers live.');
  lib = fresh; buildTitles(); stampScan(); perfectNews(before); redrawWhenFree($('#main').scrollTop);
  toast(`Found ${lib.games.length} games.${steamQuiet() ? ' Steam isn’t answering, so what’s on it is from before.' : ''}`);
}

// The app tells the page when a background refresh has new data.
addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.classList.contains('logo')) img.replaceWith(Object.assign(document.createElement('h1'), { textContent: img.alt }));
  else if (img.closest('.art, .thumb')) img.style.visibility = 'hidden';
}, true);
// A way to find "the same" element again after the page is drawn anew: a selector, plus which
// match it was (Home's "Details" and its news chip both open the same game).
function focusKey(el) {
  if (!el || el === document.body || !$('#app').contains(el)) return null;
  let sel = null;
  if (el.id) sel = `#${CSS.escape(el.id)}`;
  else for (const a of ['data-focus', 'data-sfocus', 'data-sf-feat', 'data-sfwish', 'data-open', 'data-price', 'data-menu', 'data-quick', 'data-cl-pick', 'data-cl-filter', 'data-swish', 'data-nav', 'data-game-tab', 'data-ach-filter', 'data-ach-more', 'data-in-collection', 'data-cl-genre-off', 'data-update', 'data-see', 'data-browse', 'data-scope', 'data-pop', 'data-line', 'data-line-clear', 'data-density', 'data-shop', 'data-genre', 'data-unlib', 'data-unfilter', 'data-shot', 'data-wish-dlc', 'data-lib-genre', 'data-store-tab', 'data-edit-home', 'data-lt-to', 'data-lt-step', 'data-uninstall', 'href']) {
    const v = el.getAttribute(a);
    if (v != null) { sel = `${el.closest('#focus') ? '#focus ' : ''}${el.tagName.toLowerCase()}[${a}="${CSS.escape(v)}"]`; break; }
  }
  if (!sel) return null;
  return { sel, i: [...document.querySelectorAll(sel)].indexOf(el), text: el.textContent.trim() };
}
function findByKey(k) {
  if (!k) return null;
  if (k.sel[0] === '#' && !k.sel.includes(' ')) return $(k.sel);  // an id: there's one, whatever it says now
  const all = [...document.querySelectorAll(k.sel)];
  // Same position and the same label, or else the one with the same label.
  return (all[k.i]?.textContent.trim() === k.text ? all[k.i] : all.find(x => x.textContent.trim() === k.text)) || null;
}
// Redraw with fresh data, but not while a menu, dialog or text box is in use: try again shortly.
function redrawWhenFree(y) {
  clearTimeout(redrawWhenFree.t);
  if (document.querySelector('#layer > :not(.toast), #ctx') || document.activeElement?.matches('input, select, textarea')) {
    redrawWhenFree.t = setTimeout(() => redrawWhenFree($('#main').scrollTop), 2000);
    return;
  }
  const keep = focusKey(document.activeElement);
  // Keep the selection where it was (it matters with a controller or the keyboard).
  const refocus = () => findByKey(keep)?.focus({ preventScroll: true });
  // Still the same game on screen: redraw it in place, so the page (and Classic's pane) doesn't jump.
  if (['game', 'home', 'library'].includes(state.view.name) && shownGame()
      && render.last === `${state.view.name}:${state.view.id || ''}`) {
    redrawHoldingPlace();
    return refocus();
  }
  render().then(() => {
    $('#main').scrollTop = y;
    refocus();
  });
}
window.junctionRefresh = async (what, info) => {
  if (what === 'library') {
    const fresh = await host.library(), before = sessionBefore(), counts = perfectBefore();
    lib = fresh;
    // Games installed or removed while the app was open.
    const say = (list, verb) => list && list.length && toast(`${list.length > 2 ? `${list.length} games` : list.join(' and ')} ${list.length > 1 ? 'are' : 'is'} ${verb}.`);
    say(info?.installed, 'installed and ready to play');
    say(info?.removed, 'no longer installed');
    // A game that closed was read again: its achievement list loads again too.
    for (const id of info?.played || []) { if (achData) delete achData.games[id]; delete achWaits[id]; }
    const y = $('#main').scrollTop;
    buildTitles(); stampScan();
    perfectNews(counts, info?.closed);
    sessionNews(before, info?.closed);
    // Don't pull the page out from under someone typing or reading a menu.
    redrawWhenFree(y);
  } else if (what === 'store') {
    const fresh = await host.store().catch(() => null);
    if (!fresh) return;
    store = withWishStubs(fresh); storePromise = null; pricesForGone().then(checkDeals);
    if (['store', 'browse', 'price', 'wishlist'].includes(state.view.name)) redrawWhenFree($('#main').scrollTop);
  }
};
// First start in the app: say what the scan is doing.
let firstScan = false, scanMessage = 'Starting…';  // while it runs, every page shows this (see render)
function scanPage() {
  $('#main').innerHTML = `<div class="page boot"><div class="empty-card">
    <span class="ei">${ICON.search}</span><b>Finding your games</b><p id="scan-progress" role="status">${esc(scanMessage)}</p>
    <p>The first scan takes a minute or two; after that Junction opens straight away.</p></div></div>`;
}
window.junctionProgress = msg => {
  scanMessage = msg;
  const el = document.getElementById('scan-progress');
  if (el) el.textContent = msg;
};

applyLook();
