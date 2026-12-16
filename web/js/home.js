// ---------- tiles: the covers on Home and in the Library ----------
const firstLetter = name => { const c = name.trim()[0]?.toUpperCase() || '#'; return c >= 'A' && c <= 'Z' ? c : '#'; };
function tile(g, big, opts = {}) {
  const on = isInstalled(g);
  return `
    <button class="tile${on ? '' : ' off'}${big ? ' big' : ''}" style="${lineVar(g.launcher)}" data-open="${esc(g.id)}" data-focus="${esc(g.id)}"${opts.tab ? ` data-tab="${opts.tab}"` : ''}
            aria-label="${esc(g.name)}${on ? '' : ', not installed'}${opts.chip ? `, ${esc(opts.chip.join(', '))}` : ''}">
      <span class="art">${coverArt(g)}${isFav(g) ? `<span class="fav-dot">${ICON.star}</span>` : ''}${launcherBadge(g)}${opts.chip ? `<span class="upd"><b>${esc(opts.chip[0])}</b>${esc(opts.chip[1])}</span>` : ''}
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
      <span class="n">${isFav(g) ? `<span class="fav-inline">${ICON.star}</span>` : ''}${esc(g.name)}</span>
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

// ---------- Home: the focused game's art behind a few rows ----------
const ROW_MAX = 14;
function homeRows() {
  const all = titles.filter(t => !isHidden(t));
  const rows = [];
  const add = (title, games, preset, extra = {}) => { if (games.length) rows.push({ title, games, preset, count: games.length, ...extra }); };
  add('Continue playing', sorted(all.filter(SPECIAL.recent[1]), 'recent'), 'recent', { big: true });
  const updated = all.filter(t => isInstalled(t) && latestNews(t, UPDATED_DAYS)).sort((a, b) => latestNews(b, UPDATED_DAYS).date - latestNews(a, UPDATED_DAYS).date);
  add('Recently updated', updated, '', { news: true, note: 'This week’s patch notes and news from the developers' });
  add('Favourites', sorted(all.filter(isFav), 'recent'), 'favs');
  for (const c of shownCollections()) add(c.name, sorted(all.filter(t => inCollection(t, c)), 'name'), `col:${c.name}`, { note: c.rules ? `Smart collection · ${rulesSay(c.rules)}` : 'Collection' });
  add('Most played', sorted(all.filter(t => t.playtimeMinutes), 'played'), 'played');
  return rows;
}
function renderHome() {
  const rows = homeRows();
  const total = titles.filter(t => !isHidden(t)).length;
  const first = (state.focus && findGame(state.focus)) || rows[0]?.games[0];
  $('#main').innerHTML = `
    <div class="home games-home measuring${state.opened.home ? '' : ' intro'}">
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      <section class="focus" id="focus" aria-live="polite"></section>
      <div class="downloads" id="downloads" hidden></div>
      <div class="rows">
        ${rows.map((r, i) => `
          <section class="hrow${i ? ' later' : ''}" style="--i:${i}" aria-label="${esc(r.title)}">
            <h2>${esc(r.title)}${r.note ? ` <i>${esc(r.note)}</i>` : ''}</h2>
            <div class="tiles" data-count="${r.count}">${r.games.slice(0, ROW_MAX).map(g => tile(g, r.big, r.news ? { tab: 'news', chip: [newsKind(latestNews(g, UPDATED_DAYS)), when(latestNews(g, UPDATED_DAYS).date)] } : {})).join('')}${r.preset ? seeAll(r.count, r.preset) : ''}</div>
          </section>`).join('')}
        <section class="hrow later" style="--i:${rows.length}">
          <button class="all-games" data-see="all">
            <span class="covers">${sorted(titles.filter(g => !isInstalled(g) && g.art && g.art.cover), 'score').slice(0, 6).map(g => `<img src="${esc(g.art.cover)}" alt="" loading="lazy">`).join('')}</span>
            <span class="txt"><b>Your whole library</b><span>${total} games on ${new Set(titles.flatMap(t => t.copies.map(c => c.launcher))).size} launchers · filters, A–Z and search</span></span>
            ${ICON.chevron}
          </button>
        </section>
      </div>
      <button class="scroll-hint" data-expand>${ICON.chevron} More rows</button>
    </div>`;
  renderDownloads();
  if (first) setFocus(first);
  sizeIntro();
}

// ---------- Home and Store open on their first row; scrolling down brings in the rest ----------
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
  };
  img.src = src;
}

// Pointing at a game (mouse, keyboard or controller) puts its art behind everything.
function setFocus(t) {
  if (!t) return;
  state.focus = t.id;
  const a = t.art || {};
  setBackdrop(a.hero || customCover(t) || a.header || a.cover || '', !a.hero);
  queueTrailer(t.steamAppId);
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

// ---------- Big screen: one row of big covers, for a TV; the game you're on is shown underneath ----------
const BIG_MAX = 30;
function bigGames() {
  const all = titles.filter(t => !isHidden(t));
  const played = all.filter(t => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed);
  return [...played, ...sorted(all.filter(t => !t.lastPlayed && isInstalled(t)), 'name')].slice(0, BIG_MAX);
}
function renderBigHome() {
  const games = bigGames(), total = titles.filter(t => !isHidden(t)).length;
  const first = games.find(g => g.id === state.focus) || games[0];
  $('#main').innerHTML = `
    <div class="bighome">
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      ${games.length ? `<div class="big-rail" id="big-rail" aria-label="Your games">${games.map(g => tile(g, true)).join('')}${seeAll(total, 'all')}</div>`
        : `<p class="empty">Junction hasn't found any games yet.</p>`}
      <div class="big-lower">
        <section class="focus big-info" id="focus" aria-live="polite"></section>
        <div class="downloads" id="downloads" hidden></div>
      </div>
    </div>`;
  renderDownloads();
  if (!first) return;
  setFocus(first);
  const rail = $('#big-rail');
  // The cover you're on stays at the left, like on a console.
  const toStart = (t, smooth) => rail.scrollTo({ left: t.offsetLeft - rail.firstElementChild.offsetLeft,
    behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  // After the move: a controller's move scrolls the cover into view itself, which would stop a smooth scroll.
  rail.addEventListener('focusin', e => { const t = e.target.closest('.tile'); if (t) setTimeout(() => toStart(t, true)); });
  // The mouse wheel moves the row sideways (there's nothing above or below it to scroll to).
  rail.addEventListener('wheel', e => {
    if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    rail.scrollBy({ left: e.deltaY * (e.deltaMode === 1 ? 40 : 1.6) });
  }, { passive: false });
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

