// ---------- every achievement in a game: its platinum trophy, and the moment that celebrates it ----------
const isPerfect = t => { const n = achievementsOf(t, true)[0]?.[1]; return !!n && n[1] > 0 && n[0] >= n[1]; };
// The trophy itself is drawn in features.css (.plat): on a game's cover, in the lists and on its button.
const platBadge = t => (isPerfect(t) ? '<span class="plat-badge" title="Every achievement unlocked"><i class="plat"></i></span>' : '');
const platInline = t => (isPerfect(t) ? '<i class="plat" role="img" aria-label="Every achievement unlocked" title="Every achievement unlocked"></i>' : '');
const platButton = t => (isPerfect(t) ? '<button class="pill plat-btn" id="perfect" title="You unlocked everything. Watch it again" aria-label="Every achievement unlocked: watch it again"><i class="plat"></i>100%</button>' : '');

// ---------- noticing it ----------
// Each time the library comes in, its counts are compared with the ones before. Only a game that was on its way and
// now has them all counts: not one that was complete already, not one whose counts came in for the first time (a new
// sign-in; unless you'd never played it before and just did: all of it in one go), and not one that lost its last
// locked achievement. What's still to be shown is kept in the preferences,
// so it isn't lost when Junction closes first; and so is what was celebrated, so a game gets it once (and again only
// when it got new achievements and you unlocked those too).
function perfectBefore() {
  const m = new Map();
  for (const t of titles) for (const c of t.copies) if (c.achievements || !c.playtimeMinutes) m.set(c.id, c.achievements || {});  // {}: not played yet
  return m;
}
function perfectNews(before, closed) {
  const played = new Set((closed || []).map(id => findGame(id)?.id));
  let changed = false;
  for (const t of titles) {
    if (!isPerfect(t)) continue;
    const was = t.copies.flatMap(c => Object.values(before.get(c.id) || {}));
    const first = !was.length && played.has(t.id) && t.copies.every(c => before.has(c.id));
    if ((!was.length && !first) || was.some(([done, all]) => all > 0 && done >= all)) continue;
    const done = first || t.copies.some(c => Object.entries(c.achievements || {}).some(([who, n]) => {
      const old = before.get(c.id)?.[who];
      // From nothing to everything at once is a launcher that didn't answer before, unless you just played it.
      return old && n[0] >= n[1] && n[0] > old[0] && (old[0] > 0 || played.has(t.id));
    }));
    const total = achievementsOf(t, true)[0][1][1];
    if (!done || prefs.perfectSeen[t.key] >= total) continue;
    prefs.perfectSeen[t.key] = total;
    if (prefs.perfectMoment && !isHidden(t) && !prefs.perfectDue.includes(t.key)) prefs.perfectDue.push(t.key);
    changed = true;
  }
  if (changed) savePrefs();
  perfectSoon();
}
const perfectDue = t => prefs.perfectDue.includes(t.key);
// It waits until you're there to see it: no game running, Junction in front (or in use with the mouse or the
// controller), and nothing else open. Several at once come one after another.
let hereAt = 0;
addEventListener('pointermove', e => { if (e.isTrusted) hereAt = Date.now(); }, { passive: true });
const seesJunction = () => !document.hidden && (document.hasFocus() || Date.now() - hereAt < 3000);
function perfectSoon(wait = 1200) {
  clearTimeout(perfectSoon.timer);
  if (!prefs.perfectDue.length) return;
  perfectSoon.timer = setTimeout(async () => {
    const free = () => seesJunction() && !anyGamePlaying() && !firstScan && !state.pop
      && !document.querySelector('#layer > :not(.toast), #launch, #ctx, #vkb') && !document.activeElement?.matches('input, select, textarea');
    if (!prefs.perfectMoment || !prefs.perfectDue.length) return;
    if (!free()) return perfectSoon(1500);
    const key = prefs.perfectDue[0], t = titles.find(x => x.key === key);
    const drop = () => { prefs.perfectDue = prefs.perfectDue.filter(k => k !== key); savePrefs(); };
    if (!t || !isPerfect(t) || isHidden(t)) { drop(); return perfectSoon(200); }
    if (await perfectMoment(t, free)) drop();
    perfectSoon(1500);
  }, wait);
}

// ---------- the moment ----------
// A number counts up to 100%, cut out of the dark with the game's art behind it. Then you fly through the number, into
// that same picture: there's only the one, so nothing is swapped on the way.
const MOMENT = { count: 1.7, fly: 2.1, land: 2.65, rest: 5.5 };  // seconds from the start
const momentPart = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
// A picture that's ready to show, or null when it doesn't load. Asked for in the way that lets the page look into it
// (see middleLight), and when its site doesn't allow that, as any other picture.
async function readyPicture(src) {
  if (!src) return null;
  const img = await loadPicture(src, true);
  return img === undefined ? null : img || await loadPicture(src, false) || null;  // undefined: too slow, also a second time
}
const loadPicture = (src, looking) => new Promise(ok => {
  const img = new Image(), stop = setTimeout(() => ok(undefined), 5000);
  img.alt = '';
  if (looking) img.crossOrigin = 'anonymous';
  img.onload = () => img.decode().catch(() => {}).then(() => { clearTimeout(stop); ok(img); });
  img.onerror = () => { clearTimeout(stop); ok(null); };
  img.src = src;
});
// How light the middle of a picture is (0 to 1), or null when the page may not look into it.
function middleLight(img) {
  try {
    const c = new OffscreenCanvas(32, 12).getContext('2d');
    c.drawImage(img, img.naturalWidth * .15, img.naturalHeight * .2, img.naturalWidth * .7, img.naturalHeight * .6, 0, 0, 32, 12);
    const d = c.getImageData(0, 0, 32, 12).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
    return sum / (d.length / 4) / 255;
  } catch { return null; }
}
// Shows it for a game; says whether it did (`free`: still a good time once the pictures are in. With the button on its
// page: when you're still there, with nothing else open).
async function perfectMoment(t, free) {
  if (perfectMoment.busy) return false;
  perfectMoment.busy = true;
  const from = state.view;
  free ||= () => state.view === from && !document.querySelector('#layer > :not(.toast), #launch, #ctx');
  try {
    const a = t.art || {}, font = '850 100px "Hanken Grotesk"';
    const hero = await readyPicture(a.hero);
    const art = hero || await readyPicture(a.header) || await readyPicture(customCover(t) || a.cover);
    const [logo] = await Promise.all([hero && readyPicture(a.logo), document.fonts.load(font, '0123456789%').catch(() => {})]);
    if (!free()) return false;
    showMoment(t, art, !hero, logo);
    return true;
  } finally { perfectMoment.busy = false; }
}
function showMoment(t, art, soft, logo) {
  stopTrailer();
  document.getElementById('session')?.remove();
  const total = achievementsOf(t, true)[0]?.[1]?.[1] || 0, count = titles.filter(x => !isHidden(x) && isPerfect(x)).length;
  const fact = (n, label) => `<div><dt>${esc(label)}</dt><dd>${esc(n)}</dd></div>`;
  $('#layer').innerHTML = `
    <div class="scrim moment" id="scrim" style="${lineVar(t.launcher)}">
      <div class="m-art${soft ? ' soft' : ''}"></div>
      <canvas aria-hidden="true"></canvas>
      <div class="m-shade"></div>
      <div class="m-low" role="dialog" aria-modal="true" aria-labelledby="m-title" tabindex="-1">
        <div class="m-text">
          ${logo ? '' : `<p class="m-name">${esc(t.name)}</p>`}
          <h2 id="m-title">You did everything.</h2>
          <dl class="m-facts">${total ? fact(`${total} of ${total}`, 'achievements') : ''}${t.playtimeMinutes ? fact(hours(t.playtimeMinutes), 'played') : ''}${count ? fact(count, count === 1 ? 'game at 100%' : 'games at 100%') : ''}</dl>
        </div>
        <div class="m-btns" inert>
          <button class="pill primary" id="m-ach">See achievements</button>
          ${host.inApp ? `<button class="pill" id="m-save">${ICON.image}Save picture</button>` : ''}
          <button class="pill" id="m-close">Close</button>
        </div>
        <p class="m-brand" aria-hidden="true">${$('.brand svg')?.outerHTML || ''}<span>Junction</span></p>
      </div>
    </div>`;
  const mo = $('#layer .moment'), low = mo.querySelector('.m-low');
  if (art) mo.querySelector('.m-art').append(art);
  if (logo) { logo.className = 'm-logo'; logo.alt = t.name; mo.querySelector('.m-text').prepend(logo); }
  $('#m-ach').onclick = () => { closeLayer(); open(t.id, undefined, 'ach'); };
  $('#m-close').onclick = closeLayer;
  $('#m-save')?.addEventListener('click', () => saveMoment(mo, t));
  low.focus({ preventScroll: true });
  // The buttons can be used once they're on screen, so a press meant for the page before doesn't land on one.
  const ready = () => {
    if (!mo.isConnected) return;
    mo.querySelector('.m-btns').inert = false;
    if (!mo.contains(document.activeElement) || document.activeElement === low) $('#m-ach').focus({ preventScroll: true });
  };
  if (lessMotion()) { mo.querySelector('canvas').remove(); return ready(); }
  setTimeout(ready, 3300);
  flyThrough(mo, art ? middleLight(art) : null);
}
function flyThrough(mo, light) {
  const cv = mo.querySelector('canvas'), art = mo.querySelector('.m-art'), c = cv.getContext('2d');
  const W = innerWidth, H = innerHeight, mid = [W / 2, H / 2];
  const size = Math.min(W * .3056, H * .5432), font = `850 ${size}px "Hanken Grotesk", "Segoe UI", sans-serif`;
  const k = Math.min(devicePixelRatio, 2880 / W);  // sharp, without more pixels than it needs on a 4K screen
  cv.width = Math.round(W * k); cv.height = Math.round(H * k);
  // The digits all take the same room, so the number doesn't shake while it counts.
  const ruler = document.body.appendChild(document.createElement('span'));
  ruler.style.cssText = `position:absolute;visibility:hidden;font:${font};font-variant-numeric:tabular-nums`;
  const room = ch => { ruler.textContent = ch; return ruler.getBoundingClientRect().width - size * .055; };
  const cell = room('0'), pct = room('%');
  ruler.remove();
  c.font = font;
  const base = mid[1] + c.measureText('1').actualBoundingBoxAscent / 2;
  const write = (c, text) => {
    c.font = font; c.textAlign = 'center';
    let x = mid[0] - ((text.length - 1) * cell + pct) / 2;
    for (const ch of text) { const w = ch === '%' ? pct : cell; c.fillText(ch, x + w / 2, base); x += w; }
  };
  // Where you go through: the middle of the stroke nearest the middle of the screen, once it says 100%.
  const probe = new OffscreenCanvas(Math.ceil(W), 1).getContext('2d', { willReadFrequently: true });
  probe.translate(0, -Math.round(mid[1]));
  write(probe, '100%');
  const row = probe.getImageData(0, 0, Math.ceil(W), 1).data;
  let hole = mid[0], best = Infinity;
  for (let x = 0, from = -1; x <= W; x++) {
    const on = x < W && row[x * 4 + 3] > 128;
    if (on && from < 0) from = x;
    if (on || from < 0) continue;
    const m = (from + x) / 2;
    if (x - from > size * .07 && Math.abs(m - mid[0]) < best) { best = Math.abs(m - mid[0]); hole = m; }
    from = -1;
  }
  // Numbers cut out over dark art would hardly show: a little light in them, gone by the time you're through.
  const lift = light == null ? 0 : Math.min(.24, Math.max(0, (.2 - light) * 1.6));
  const draw = (text, p) => {
    const s = Math.exp(Math.log(34) * p ** 1.8), glow = lift * (1 - Math.min(1, p * 1.35));
    c.setTransform(k, 0, 0, k, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#040507';
    c.fillRect(0, 0, W, H);
    c.translate(hole, mid[1]); c.scale(s, s); c.translate(-hole, -mid[1]);
    c.globalCompositeOperation = 'destination-out';
    write(c, text);
    if (glow > .004) {
      c.globalCompositeOperation = 'destination-over';
      c.setTransform(k, 0, 0, k, 0, 0);
      c.fillStyle = `rgb(255 255 255 / ${glow})`;
      c.fillRect(0, 0, W, H);
    }
  };
  const t0 = performance.now();
  let shown = '';
  const step = () => {
    if (!mo.isConnected) return;
    const t = (performance.now() - t0) / 1000, p = momentPart(t, MOMENT.fly, MOMENT.land);
    const text = `${Math.round(100 * (1 - (1 - momentPart(t, 0, MOMENT.count)) ** 3))}%`;
    // The picture comes along with the numbers at first, then has a long, soft landing.
    const near = 1 - (1 - momentPart(t, MOMENT.fly, MOMENT.rest)) ** 4;
    art.style.transform = `scale(${1 + .09 * near * Math.min(1, p * 1.6)})`;
    if (p >= 1) cv.remove();
    else if (p > 0 || text !== shown) { shown = text; draw(text, p); }
    if (t < MOMENT.rest) requestAnimationFrame(step);
  };
  step();
}
// The whole screen as a picture, without the buttons.
async function saveMoment(mo, t) {
  if (mo.classList.contains('shooting')) return;
  $('#layer .toast')?.remove();
  document.documentElement.classList.add('shooting');
  mo.classList.add('shooting');
  await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const k = devicePixelRatio;
  const res = await host.savePicture({ x: 0, y: 0, w: innerWidth * k, h: innerHeight * k }, `${t.name} 100%`).catch(() => null);
  mo.classList.remove('shooting');
  document.documentElement.classList.remove('shooting');
  $('#m-save')?.focus({ preventScroll: true });
  toast(res?.ok ? 'Saved in your Pictures folder, under Junction.' : res?.error || 'Junction couldn’t save the picture.');
}
