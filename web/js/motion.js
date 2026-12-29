// ---------- opening a game: its cover grows into the page's art, and Back shrinks it home again ----------
const lessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const CARD = '[data-open], [data-focus], [data-price]';
let pressedCard = null, pressedAt = 0;
document.addEventListener('pointerdown', e => { pressedCard = e.target.closest?.(CARD); pressedAt = Date.now(); }, true);
const boxOf = r => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
// The cover that was clicked or pressed (Enter, A): where the game page grows from.
function zoomSource() {
  if (lessMotion()) return null;
  const card = (Date.now() - pressedAt < 1500 && pressedCard?.isConnected && pressedCard) || document.activeElement?.closest?.(CARD);
  const img = card && [...card.querySelectorAll('img')].find(i => !i.matches('.icon, .logo, .avatar') && i.complete && i.naturalWidth);
  if (!img) return null;
  const r = img.getBoundingClientRect();
  if (r.width < 40 || r.height < 30 || r.bottom < 0 || r.top > innerHeight) return null;
  const round = getComputedStyle(img.closest('.art, .thumb') || img).borderRadius;
  return { src: img.currentSrc || img.src, rect: r, round };
}
// Where the game page shows its art: Classic's banner, or the art behind the page.
function zoomTarget() {
  const el = document.querySelector('#main .cl-banner') || (state.view.name === 'price' && document.querySelector('#main section.hero'))
    || document.querySelector('#main #backdrop');
  const r = el?.getBoundingClientRect();
  return r && r.width > 80 && r.height > 80 ? { rect: r, round: getComputedStyle(el).borderRadius } : null;
}
function zoomGhost(src) {
  const g = document.createElement('img');
  g.className = 'zoom-ghost';
  g.alt = '';
  g.src = src;
  document.body.append(g);
  return g;
}
const ZOOM_EASE = 'cubic-bezier(.3, .7, .15, 1)';
function zoomInto(z) {
  const to = z && zoomTarget();
  if (!to) return;
  const g = zoomGhost(z.src);
  g.animate([
    { ...boxOf(z.rect), borderRadius: z.round, opacity: 1 },
    { opacity: 1, offset: .45 },
    { ...boxOf(to.rect), borderRadius: to.round, opacity: 0 },
  ], { duration: 560, easing: ZOOM_EASE, fill: 'forwards' }).finished.finally(() => g.remove());
}
// Back: the page's art shrinks into the cover you opened it from (which goBack has focused again).
function zoomHome(from) {
  if (!from || lessMotion()) return;
  const card = document.activeElement?.closest?.(CARD);
  const img = card && [...card.querySelectorAll('img')].find(i => !i.matches('.icon, .logo, .avatar') && i.complete && i.naturalWidth);
  const r = img?.getBoundingClientRect();
  if (!r || r.width < 40 || r.bottom < 0 || r.top > innerHeight) return;
  const g = zoomGhost(img.currentSrc || img.src);
  img.style.visibility = 'hidden';
  g.animate([
    { ...boxOf(from.rect), borderRadius: from.round, opacity: 0 },
    { opacity: 1, offset: .5 },
    { ...boxOf(r), borderRadius: getComputedStyle(img.closest('.art, .thumb') || img).borderRadius, opacity: 1 },
  ], { duration: 480, easing: ZOOM_EASE, fill: 'forwards' }).finished.finally(() => { img.style.visibility = ''; g.remove(); });
}

// ---------- starting a game: its art fills the screen until the game is up (Console and Big screen) ----------
let launching = null;
function showLaunch(g, steamId) {
  hideLaunch(true);
  if (prefs.layout === 'classic') return;
  const t = titleOf.get(g.id) || g, a = t.art || {};
  const switchTo = switchNeeded(steamId);
  const art = a.hero || customCover(t) || a.header || a.cover || '';
  const el = document.createElement('div');
  el.className = 'launch';
  el.id = 'launch';
  el.setAttribute('role', 'status');
  el.style.cssText = lineVar(g.launcher);
  el.innerHTML = `
    ${art ? `<img class="launch-art${a.hero ? '' : ' soft'}" src="${esc(art)}" alt="">` : ''}
    <div class="launch-body">
      ${a.logo && a.hero ? `<img class="logo" src="${esc(a.logo)}" alt="${esc(t.name)}">` : `<h1>${esc(t.name)}</h1>`}
      <p class="launch-says"><span class="launch-dot" aria-hidden="true"></span><span id="launch-text">${switchTo
        ? `Switching Steam to ${esc(accountName(switchTo))}…` : `Starting through ${esc(LAUNCH_VIA[g.launcher] || 'its launcher')}…`}</span></p>
      <div class="launch-bar" aria-hidden="true"><i></i></div>
      <p class="launch-hint">${padUsed() ? 'B' : 'Esc'} hides this</p>
    </div>`;
  el.addEventListener('click', () => hideLaunch());
  document.body.append(el);
  launching = { id: g.id, el, timer: setTimeout(() => hideLaunch(), STARTING_FOR * 1000) };
}
// The controller was the last thing used (its button names, not the keyboard's, go in hints).
const padUsed = () => document.documentElement.classList.contains('pad-input');
function hideLaunch(now) {
  if (!launching) return false;
  const { el, timer } = launching;
  launching = null;
  clearTimeout(timer);
  if (now || lessMotion()) el.remove();
  else { el.classList.add('out'); setTimeout(() => el.remove(), 420); }
  return true;
}
// The app saw the game's window: say so for a moment, then step aside.
function launchSeesGame() {
  if (!launching || state.running[launching.id]?.state !== 'playing') return;
  const l = launching;
  l.el.querySelector('#launch-text').textContent = 'Playing';
  l.el.classList.add('up');
  clearTimeout(l.timer);
  l.timer = setTimeout(() => { if (launching === l) hideLaunch(); }, 1100);
}

// ---------- trailers: a moment on a game plays its trailer, behind Home or in the game's own picture in the Store ----------
const trailerMedia = new Map();
const mediaFor = appid => {
  if (!trailerMedia.has(appid)) {
    const ask = host.media(appid).catch(() => null);
    trailerMedia.set(appid, ask);
    ask.then(m => { if (!m) trailerMedia.delete(appid); });  // no answer: asked again the next time
  }
  return trailerMedia.get(appid);
};
const anyGamePlaying = () => Object.values(state.running).some(r => r?.state === 'playing');
// Trailers play while the window can be seen, and (unless you turn it off) only while Junction is the window you're
// using: with Junction on a second monitor they stop moving while you work in something else.
const trailersMayPlay = () => !document.hidden && (!prefs.trailersFocus || document.hasFocus());
// `stage`: the picture it plays in; without one, behind the page.
function queueTrailer(appid, stage = null) {
  clearTimeout(queueTrailer.timer);
  queueTrailer.appid = appid;
  const want = appid ? `${render.last}:${appid}` : '';
  if (want === queueTrailer.want && stage === queueTrailer.stage && $('video.trailer')) return;
  queueTrailer.want = want;
  queueTrailer.stage = stage;
  stopTrailer();
  if (!appid || !host.inApp || !prefs.trailers || lessMotion() || (prefs.layout === 'classic' && !stage)) return;
  queueTrailer.timer = setTimeout(async () => {
    const m = await mediaFor(String(appid));
    const bd = stage || $('#backdrop');
    // Not while a game is being played (it needs the computer more), or the window is out of sight.
    if (!m?.clip || !bd?.isConnected || queueTrailer.want !== want || queueTrailer.stage !== stage || anyGamePlaying() || !trailersMayPlay() || $('#layer .moment')) return;
    const v = document.createElement('video');
    v.className = 'trailer';
    v.muted = true; v.loop = true; v.playsInline = true;
    v.setAttribute('aria-hidden', 'true');
    v.src = m.clip;
    v.addEventListener('playing', () => v.classList.add('in'), { once: true });
    v.addEventListener('error', () => v.remove(), { once: true });
    const shade = bd.querySelector('.shade');
    shade ? shade.before(v) : bd.append(v);
    v.play().catch(() => v.remove());
  }, 1600);
}
function stopTrailer() {
  for (const v of document.querySelectorAll('video.trailer')) {
    v.classList.remove('in');
    setTimeout(() => { v.pause(); v.remove(); }, 450);
  }
}
// Pause or carry on as the window is hidden, shown, left or come back to. A trailer that was waiting starts on return.
function syncTrailers() {
  const ok = trailersMayPlay(), videos = document.querySelectorAll('video.trailer, video.clip[data-auto]');
  for (const v of videos) ok ? v.play().catch(() => {}) : v.pause();
  if (ok && !$('video.trailer') && queueTrailer.appid && queueTrailer.want?.startsWith(`${render.last}:`)) {
    queueTrailer.want = '';
    queueTrailer(queueTrailer.appid, queueTrailer.stage);
  }
}
document.addEventListener('visibilitychange', syncTrailers);
addEventListener('focus', syncTrailers);
addEventListener('blur', syncTrailers);
// (see looks.css: what doesn't move while another window is in front)
for (const [ev, away] of [['focus', false], ['blur', true]]) addEventListener(ev, () => document.documentElement.classList.toggle('away', away));
