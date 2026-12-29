// ---------- tiles: the covers on Home and in the Library ----------
const firstLetter = name => { const c = name.trim()[0]?.toUpperCase() || '#'; return c >= 'A' && c <= 'Z' ? c : '#'; };
function tile(g, big, opts = {}) {
  const on = isInstalled(g);
  return `
    <button class="tile${on ? '' : ' off'}${big ? ' big' : ''}" style="${lineVar(g.launcher)}" data-open="${esc(g.id)}" data-focus="${esc(g.id)}"${opts.tab ? ` data-tab="${opts.tab}"` : ''}
            aria-label="${esc(g.name)}${on ? '' : ', not installed'}${isPerfect(g) ? ', every achievement unlocked' : ''}${opts.chip ? `, ${esc(opts.chip.join(', '))}` : ''}">
      <span class="art">${coverArt(g)}${isFav(g) ? `<span class="fav-dot">${ICON.star}</span>` : ''}${platBadge(g)}${launcherBadge(g)}${opts.chip ? `<span class="upd"><b>${esc(opts.chip[0])}</b>${esc(opts.chip[1])}</span>` : ''}
        <span class="play-hint" data-quick="${esc(g.id)}" title="${on ? 'Play' : 'Install'}">${on ? ICON.play : ICON.download}</span></span>
      <span class="cap">${esc(g.name)}</span>
    </button>`;
}
const seeAll = (count, preset) => `
  <button class="tile all" data-see="${esc(preset)}" aria-label="See all ${count}"><span class="art"><b>${count}</b>See all</span></button>`;
function listRow(g) {
  const on = isInstalled(g);
  return `
    <button class="lrow${on ? '' : ' off'}" style="${lineVar(g.launcher)}" data-open="${esc(g.id)}" data-focus="${esc(g.id)}">
      <i class="stripe"></i>
      <span class="thumb">${coverArt(g)}</span>
      <span class="n">${isFav(g) ? `<span class="fav-inline">${ICON.star}</span>` : ''}${esc(g.name)}${platInline(g)}</span>
      <span class="l">${esc(launcherNames(g))}</span>
      <span class="num">${esc(hours(g.playtimeMinutes) || '–')}</span>
      <span class="num">${esc(on ? (when(g.lastPlayed) || 'Installed') : 'Not installed')}</span>
      <span class="lplay${on ? '' : ' install'}" data-quick="${esc(g.id)}" title="${on ? 'Play' : 'Install'}">${on ? ICON.play : ICON.download}</span>
    </button>`;
}

// "See all" on a Home row opens the Library with the same games.
const SPECIAL = {
  recent: ['Installed', isInstalled, 'recent'],
  installed: ['Installed', isInstalled, 'name'],
  favs: ['Favourites', t => isFav(t), 'name'],
  played: ['Most played', t => !!t.playtimeMinutes, 'played'],
};

// ---------- the sections you chose, in your order ----------
// `saved` is what you chose ([{id, on}], or nothing yet), `list` every section there is: yours first, plus any that are
// new since you changed them (where they are in the list).
function arranged(saved, list) {
  const out = (saved || []).filter(s => list.some(c => c.id === s.id)).map(s => ({ ...s }));
  list.forEach((c, i) => {
    if (out.some(s => s.id === c.id)) return;
    const after = list.slice(0, i).reverse().find(p => out.some(s => s.id === p.id));
    out.splice(after ? out.findIndex(s => s.id === after.id) + 1 : 0, 0, { id: c.id, on: !c.off });
  });
  return out;
}
// Home in Console and Big screen: rows of covers. (Big screen starts with its big row of games, always.)
const ROW_MAX = 14;
const shownTitles = () => titles.filter(t => !isHidden(t));
const friendsPlaying = () => shownTitles().filter(t => t.steamAppId && friendsIn(t.steamAppId).length)
  .sort((a, b) => friendsIn(b.steamAppId).length - friendsIn(a.steamAppId).length);
const updatedGames = () => shownTitles().filter(t => isInstalled(t) && latestNews(t, UPDATED_DAYS))
  .sort((a, b) => latestNews(b, UPDATED_DAYS).date - latestNews(a, UPDATED_DAYS).date);
const ROWS = [
  { id: 'recent', name: 'Continue playing', about: 'Your installed games, the last played first.', preset: 'recent', games: () => sorted(shownTitles().filter(SPECIAL.recent[1]), 'recent') },
  { id: 'friends', name: 'Friends are playing', about: 'Your games that Steam friends are in right now.', games: friendsPlaying,
    tile: t => { const on = friendsIn(t.steamAppId); return { chip: [on.length > 1 ? `${on[0].name} and ${on.length - 1} more` : on[0].name, 'Playing now'] }; } },
  { id: 'updated', name: 'Recently updated', about: 'Games with patch notes or news this week.', note: 'This week’s patch notes and news from the developers', games: updatedGames,
    tile: t => { const n = latestNews(t, UPDATED_DAYS); return { tab: 'news', chip: [newsKind(n), when(n.date)] }; } },
  { id: 'favs', name: 'Favourites', preset: 'favs', games: () => sorted(shownTitles().filter(isFav), 'recent') },
  { id: 'played', name: 'Most played', preset: 'played', games: () => sorted(shownTitles().filter(t => t.playtimeMinutes), 'played') },
];
const collectionRows = () => shownCollections().map(c => ({ id: `col:${c.name}`, name: c.name, about: c.rules ? 'Smart collection' : 'Collection', preset: `col:${c.name}`,
  note: c.rules ? `Smart collection · ${rulesSay(c.rules)}` : 'Collection', games: () => sorted(shownTitles().filter(t => inCollection(t, c)), 'name') }));
const homeSections = () => prefs.layout === 'classic' ? CLASSIC_SECTIONS : [...(prefs.layout === 'big' ? ROWS.slice(1) : ROWS), ...collectionRows()];
const homeLayout = () => arranged(prefs.homeSections?.[prefs.layout], homeSections());
function homeRows() {
  const all = homeSections();
  return homeLayout().filter(s => s.on).map(s => all.find(r => r.id === s.id)).map(r => ({ ...r, games: r.games() })).filter(r => r.games.length);
}
const rowHtml = (r, i, cls = '') => `
          <section class="hrow${cls}" style="--i:${i}" data-row="${esc(r.id)}" aria-label="${esc(r.name)}">
            <h2>${esc(r.name)}${r.note ? ` <i>${esc(r.note)}</i>` : ''}</h2>
            <div class="tiles" data-count="${r.games.length}">${r.games.slice(0, ROW_MAX).map(g => tile(g, !i && !cls, r.tile?.(g) || {})).join('')}${r.preset ? seeAll(r.games.length, r.preset) : ''}</div>
          </section>`;
// How far each of Home's rows was scrolled, so a refresh or Back doesn't put them at their start again.
const homeStrips = {};
const homeStripsNow = () => [...document.querySelectorAll('#main :is(.games-home, .bighome) .hrow[data-row] > .tiles')];
function keepHomeStrips() { for (const el of homeStripsNow()) homeStrips[`${prefs.layout}:${el.parentNode.dataset.row}`] = el.scrollLeft; }
function putHomeStrips() { for (const el of homeStripsNow()) el.scrollLeft = homeStrips[`${prefs.layout}:${el.parentNode.dataset.row}`] || 0; }
const chooseHomeBtn = '<button class="pill" data-edit-home>Choose sections</button>';
// Which sections Home shows; each layout's Home keeps its own.
function homeSectionsDialog(focusSel) {
  const save = list => {
    prefs.homeSections = { ...prefs.homeSections, [prefs.layout]: list };
    savePrefs();
    redrawHome();
  };
  arrangeDialog({
    title: 'Choose sections', hint: `Choose what Home shows in the ${layout().name} layout, in your order. A section without games stays hidden.`,
    layout: homeLayout, item: id => homeSections().find(s => s.id === id), save,
    reset: () => { save(null); toast('Home shows the sections it started with again.'); },
    again: homeSectionsDialog,
  }, focusSel);
}
function redrawHome() {
  if (state.view.name !== 'home') return;
  const y = scroller('home').scrollTop;
  layout().home();
  scroller('home').scrollTop = y;
}

// ---------- Home: the focused game's art behind a few rows ----------
function renderHome() {
  keepHomeStrips();
  const rows = homeRows();
  const total = shownTitles().length;
  const was = state.focus && findGame(state.focus), first = (was && !isHidden(was) && was) || rows[0]?.games[0] || shownTitles()[0];
  $('#main').innerHTML = `
    <div class="home games-home measuring${state.opened.home ? '' : ' intro'}">
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      <section class="focus" id="focus" aria-live="polite"></section>
      <div class="downloads" id="downloads" hidden></div>
      <div class="rows">
        ${rows.map((r, i) => rowHtml(r, i, i ? ' later' : '')).join('')}
        <section class="hrow later" style="--i:${rows.length}">
          <button class="all-games" data-see="all">
            <span class="covers">${sorted(shownTitles().filter(g => !isInstalled(g) && g.art && g.art.cover), 'score').slice(0, 6).map(g => `<img src="${esc(g.art.cover)}" alt="" loading="lazy">`).join('')}</span>
            <span class="txt"><b>Your whole library</b><span>${total} games on ${new Set(shownTitles().flatMap(t => t.copies.map(c => c.launcher))).size} launchers · filters, A–Z and search</span></span>
            ${ICON.chevron}
          </button>
          <div class="home-foot">${chooseHomeBtn}</div>
        </section>
      </div>
      <button class="scroll-hint" data-expand>${ICON.chevron} More rows</button>
    </div>`;
  renderDownloads();
  if (first) setFocus(first);
  sizeIntro();
  putHomeStrips();
}

// ---------- Home opens on its first row; scrolling down brings in the rest ----------
const introPage = () => $('#main > .home:not(.no-intro)');
// The focus panel fills the screen above the first row, so that row sits at the bottom.
function sizeIntro() {
  const h = introPage();
  if (!h) return;
  const rows = h.querySelector('.rows');
  // Measure the first row as it looks in the opening view, with its big covers.
  const was = h.classList.contains('intro');
  h.classList.add('measuring', 'intro');
  let first = 0;
  for (const el of rows.children) if (!el.classList.contains('later')) first += el.offsetHeight + 26;
  // Downloads in progress sit between the panel and the first row: they take their room from the panel.
  const dl = h.querySelector(':scope > .downloads');
  const downloadsH = dl && !dl.hidden ? dl.offsetHeight : 0;
  h.style.setProperty('--intro-h', `${Math.max(300, $('#main').clientHeight - first - 46 + 26 - 6 - downloadsH)}px`);
  // How tall the panel is with everything in it: a full-size logo, achievements and a news line.
  const f = h.classList.contains('games-home') && h.querySelector('#focus');
  if (f) {
    const probe = document.createElement('section');
    probe.className = 'focus';
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;min-height:0;width:100%';
    probe.innerHTML = `<div style="height:150px"></div><p class="meta">x ${titles[0] ? launcherBadge(titles[0]) : ''}</p>
      <div class="ach-strip"><span class="lbl count">0 / 0</span></div><span class="note-chip news">x</span>
      <div class="btns"><button class="pill primary" tabindex="-1">${ICON.play}Play</button></div>`;
    h.append(probe);
    h.style.setProperty('--focus-h', `${Math.ceil(probe.offsetHeight)}px`);
    probe.remove();
  }
  if (!was) h.classList.remove('intro');
  void h.offsetHeight;
  h.classList.remove('measuring');
}
let introLock = 0;
function expandIntro() {
  const h = introPage();
  if (!h || !h.classList.contains('intro') || Date.now() < introLock) return false;
  introLock = Date.now() + 700;
  state.opened[state.view.name] = true;
  h.classList.remove('intro');
  h.classList.add('reveal');
  setTimeout(() => h.classList.remove('reveal'), 1600);
  return true;
}
function collapseIntro() {
  const h = introPage();
  if (!h || h.classList.contains('intro') || Date.now() < introLock) return false;
  introLock = Date.now() + 700;
  state.opened[state.view.name] = false;
  $('#main').scrollTo({ top: 0, behavior: 'smooth' });
  h.classList.add('leaving');
  setTimeout(() => { h.classList.remove('leaving'); h.classList.add('intro'); }, 220);
  return true;
}

function setBackdrop(src, soft) {
  const bd = $('#backdrop');
  if (!bd || bd.dataset.src === src) return;
  bd.dataset.src = src;
  const old = [...bd.querySelectorAll('img')];
  if (!src) return old.forEach(o => o.remove());
  const img = new Image();
  img.alt = '';
  if (soft) img.className = 'soft';
  img.onload = () => {
    if (bd.dataset.src !== src) return;
    bd.prepend(img);
    requestAnimationFrame(() => { img.classList.add('in'); old.forEach(o => o.classList.remove('in')); });
    setTimeout(() => old.forEach(o => o.remove()), 600);
    if (!soft) sharpBackdrop(bd, src);
  };
  img.src = src;
}
// On a TV or a large screen, Steam's art at its normal size (1920 wide) looks soft: the same picture in double size
// takes its place, once you stay on the game for a moment. Not every game has one.
const noSharp = new Set();
function sharpBackdrop(bd, src) {
  clearTimeout(sharpBackdrop.timer);
  const big = src.replace(/\/library_hero\.jpg/, '/library_hero_2x.jpg');
  if (big === src || noSharp.has(src) || innerWidth * devicePixelRatio < 2100) return;
  sharpBackdrop.timer = setTimeout(() => {
    if (bd.dataset.src !== src || !bd.isConnected) return;
    const img = new Image();
    img.alt = '';
    img.onerror = () => noSharp.add(src);
    img.onload = () => {
      if (bd.dataset.src !== src || !bd.isConnected) return;
      const old = bd.querySelector('img');
      old ? old.after(img) : bd.prepend(img);
      requestAnimationFrame(() => img.classList.add('in'));
      setTimeout(() => old?.remove(), 600);
    };
    img.src = big;
  }, 350);
}
const artOf = t => { const a = t?.art || {}; return [a.hero || customCover(t) || a.header || a.cover || '', !a.hero]; };

// Pointing at a game (mouse, keyboard or controller) puts its art behind everything.
function setFocus(t) {
  if (!t) return;
  state.focus = t.id;
  const a = t.art || {};
  setBackdrop(...artOf(t));
  const f = $('#focus');
  if (!f) return;
  const ach = achievementsOf(t)[0], news = latestNews(t);
  const meta = [
    t.playtimeMinutes ? `${hours(t.playtimeMinutes)} played` : null,
    t.lastPlayed ? `last played ${/^(Today|Yesterday)$/.test(when(t.lastPlayed)) ? when(t.lastPlayed).toLowerCase() : when(t.lastPlayed)}` : isInstalled(t) ? 'installed' : 'not installed',
  ].filter(Boolean).join(' · ');
  f.innerHTML = `
    ${a.logo && a.hero ? `<img class="logo" src="${esc(a.logo)}" alt="${esc(t.name)}">` : `<h1>${esc(t.name)}</h1>`}
    <p class="meta">${esc(meta)} ${launcherBadge(t)}</p>
    ${ach ? `<div class="ach-strip" id="ach-strip"><span class="lbl count">${ach[1][0]} / ${ach[1][1]}</span></div>` : ''}
    ${news && isInstalled(t) ? `<button class="note-chip news" data-open="${esc(t.id)}" data-tab="news">${newsKind(news)} · ${esc(whenLower(news.date))}: ${esc(news.title)}</button>` : ''}
    <div class="btns">
      <button class="pill primary" data-quick="${esc(t.id)}">${isInstalled(t) ? `${ICON.play}Play` : `${ICON.download}Install`}</button>
      <button class="pill" data-open="${esc(t.id)}">Details</button>
      <button class="pill round" data-menu="${esc(t.id)}" aria-label="More for ${esc(t.name)}">···</button>
    </div>`;
  if (ach) fillAchStrip(t);
}

// ---------- logos on the page's own background: is this one mostly dark, or mostly white? ----------
// Measured once per picture, from a copy loaded for reading (Steam's art allows that); a picture that can't be read
// is left as it is.
const logoTones = new Map();
function toneLogo(img) {
  const src = img.currentSrc || img.src;
  if (!/^https?:/.test(src)) return;
  const set = t => { if (t) img.dataset.tone = t; else delete img.dataset.tone; };
  const had = logoTones.get(src);
  if (typeof had === 'string') return set(had);
  if (had) return had.then(set);
  const job = new Promise(done => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onerror = () => done('');
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 64; c.height = Math.max(1, Math.round(64 * im.height / im.width));
        const x = c.getContext('2d');
        x.drawImage(im, 0, 0, c.width, c.height);
        const d = x.getImageData(0, 0, c.width, c.height).data;
        let dark = 0, light = 0, all = 0;
        for (let i = 0; i < d.length; i += 4) {
          const a = d[i + 3] / 255;
          if (a < .5) continue;
          const l = (.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]) / 255;
          all += a; if (l < .3) dark += a; else if (l > .8) light += a;
        }
        done(!all ? '' : dark / all > .45 ? 'dark' : light / all > .6 ? 'light' : '');
      } catch { done(''); }
    };
    im.src = src;
  });
  logoTones.set(src, job);
  job.then(t => { logoTones.set(src, t); set(t); });
}
document.addEventListener('load', e => { if (e.target.matches?.('img.logo')) toneLogo(e.target); }, true);

// ---------- Big screen: one row of big covers, for a TV, with the game you're on underneath and its art behind it ----------
// The sections you chose are below that: scrolling or moving down brings them in.
const BIG_MAX = 30;
function bigGames() {
  const all = titles.filter(t => !isHidden(t));
  const played = all.filter(t => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed);
  return [...played, ...sorted(all.filter(t => !t.lastPlayed && isInstalled(t)), 'name')].slice(0, BIG_MAX);
}
function renderBigHome() {
  keepHomeStrips();
  const games = bigGames(), total = shownTitles().length, rows = homeRows();
  const first = games.find(g => g.id === state.focus) || games[0];
  $('#main').innerHTML = `
    <div class="bighome">
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      <div class="big-first">
        ${games.length ? `<div class="big-rail" id="big-rail" aria-label="Your games">${games.map(g => tile(g, true)).join('')}${seeAll(total, 'all')}</div>`
          : `<p class="empty">Junction hasn't found any games yet.</p>`}
        <div class="big-lower">
          <section class="focus big-info" id="focus" aria-live="polite"></section>
          <div class="downloads" id="downloads" hidden></div>
        </div>
      </div>
      <div class="rows big-rows">
        ${rows.map((r, i) => rowHtml(r, i, ' low')).join('')}
        <section class="hrow home-foot">${chooseHomeBtn}</section>
      </div>
    </div>`;
  renderDownloads();
  putHomeStrips();
  if (!first) return;
  setFocus(first);
  const rail = $('#big-rail');
  // The cover you're on stays at the left, like on a console.
  const toStart = (t, smooth) => rail.scrollTo({ left: t.offsetLeft - rail.firstElementChild.offsetLeft,
    behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  // After the move: a controller's move scrolls the cover into view itself, which would stop a smooth scroll.
  rail.addEventListener('focusin', e => { const t = e.target.closest('.tile'); if (t) setTimeout(() => toStart(t, true)); });
  // Back up in the first part of the page, all of it shows again.
  $('.big-first').addEventListener('focusin', () => setTimeout(() => { if ($('#main').scrollTop) $('#main').scrollTo({ top: 0, behavior: lessMotion() ? 'auto' : 'smooth' }); }));
  toStart(rail.querySelector(`[data-focus="${CSS.escape(first.id)}"]`) || rail.firstElementChild, false);
}

// ---------- tab markers: one pill per tab bar that slides to the chosen tab ----------
const markers = {};
function slideMarker(box, key) {
  if (!box) return;
  const on = box.querySelector(':scope > [aria-current="page"], :scope > [aria-selected="true"], :scope > [aria-pressed="true"]');
  let ind = box.querySelector(':scope > .ind');
  if (!ind) { ind = document.createElement('i'); ind.className = 'ind'; ind.setAttribute('aria-hidden', 'true'); box.prepend(ind); }
  box.classList.add('has-ind');
  if (!on || !on.offsetWidth) { ind.style.opacity = 0; return; }
  const to = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
  const put = q => { ind.style.translate = `${q.x}px ${q.y}px`; ind.style.width = `${q.w}px`; ind.style.height = `${q.h}px`; };
  // A tab bar that was just drawn again starts from where the marker was.
  if (!ind.dataset.placed && markers[key]) { ind.style.transition = 'none'; put(markers[key]); void ind.offsetWidth; ind.style.transition = ''; }
  ind.dataset.placed = '1';
  ind.style.opacity = 1;
  put(to);
  markers[key] = to;
}
function placeMarkers() {
  slideMarker($('.nav'), 'nav');
  slideMarker($('#main .gp-tabs'), `gp:${state.view.id}`);
  slideMarker($('#main .lhead .seg'), 'lib-scope');
}

