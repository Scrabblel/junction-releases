// ---------- custom covers (in the app: covers.json, see keepSaved; outside it: this browser) ----------
const COVERS_KEY = 'junction.covers.v1';
let customCovers = {};
try { customCovers = JSON.parse(localStorage.getItem(COVERS_KEY)) || {}; } catch {}
function saveCovers() {
  let ok = true;
  try { localStorage.setItem(COVERS_KEY, JSON.stringify(customCovers)); } catch { ok = false; }
  keepSaved('covers', customCovers);
  return ok || savedSync.ready;  // a full browser storage doesn't matter when the file has it
}
// Kept under the game's key, which stays the same when a copy comes or goes (before 1.2.5: under its id then).
const customCover = t => t && (customCovers[t.id] || (t.key && customCovers[`title:${t.key}`]) || (t.copies || []).map(c => customCovers[c.id]).find(Boolean)) || null;

function coverDialog(t) {
  const own = customCover(t);
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog cover-dialog" role="dialog" aria-modal="true" aria-labelledby="cover-title">
        <h2 id="cover-title">Cover for ${esc(t.name)}</h2>
        <div class="cover-preview"><div class="cover">${coverArt(t)}</div></div>
        <p class="hint">Pick any picture; Junction crops it to a cover.${host.inApp ? ' Suggestions from SteamGridDB come next.' : ' It is saved in this browser.'}</p>
        <div class="row-btns">
          ${own ? `<button type="button" class="btn" id="cover-reset">Use the original</button>` : ''}
          <label class="btn primary">Choose a picture<input type="file" id="cover-file" accept="image/*" hidden></label>
        </div>
      </div>
    </div>`;
  closeOnScrim();
  $('#cover-reset')?.addEventListener('click', () => {
    for (const id of idsOf(t)) delete customCovers[id];
    saveCovers(); closeLayer(); redrawInPlace();
    toast(`${t.name} has its original cover again.`);
  });
  $('#cover-file').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 300; c.height = 450;
      const scale = Math.max(300 / img.width, 450 / img.height);
      const w = img.width * scale, h = img.height * scale;
      c.getContext('2d').drawImage(img, (300 - w) / 2, (450 - h) / 2, w, h);
      URL.revokeObjectURL(img.src);
      for (const id of idsOf(t)) delete customCovers[id];
      const key = `title:${t.key}`;
      customCovers[key] = c.toDataURL('image/jpeg', .85);
      if (!saveCovers()) { delete customCovers[key]; return toast('This browser has no room left for more covers.'); }
      closeLayer(); redrawInPlace();
      toast(`New cover for ${t.name}.`);
    };
    img.onerror = () => toast("That file isn't a picture Junction can read.");
    img.src = URL.createObjectURL(file);
  });
}

// ---------- each game page takes its colour from the game's art ----------
const colourCache = new Map();
function artColour(src) {
  if (colourCache.has(src)) return Promise.resolve(colourCache.get(src));
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const sat = mx ? (mx - mn) / mx : 0, wt = sat * sat * (mx / 255) + .002;  // favour vivid pixels
          r += d[i] * wt; g += d[i + 1] * wt; b += d[i + 2] * wt; w += wt;
        }
        const rgb = [r / w, g / w, b / w];
        colourCache.set(src, rgb);
        resolve(rgb);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round((h * 60 + 360) % 360), s * 100, l * 100];
}
function tintGame(t) {
  const a = t.art || {};
  return tintFrom(a.hero || customCover(t) || a.header || a.cover, `game:${t.id}`);
}
async function tintFrom(src, key) {
  const rgb = src && await artColour(src);
  if (!rgb || `${state.view.name}:${state.view.id}` !== key) return;
  const [h, s, l] = toHsl(rgb);
  // Vivid enough to read as the game's colour, never so dark or light that it disappears.
  $('#main').style.setProperty('--game', s < 12 ? 'var(--signal)' : `hsl(${h} ${Math.max(s, 55).toFixed(0)}% ${Math.min(Math.max(l, 48), 62).toFixed(0)}%)`);
}

// ---------- screenshots, trailer clip, achievements ----------
// What Steam gave for a game (by app id) stays here: the library itself is replaced at every refresh.
const mediaKept = new Map();
const mediaOf = t => [...t.copies.map(c => c.media), t.steamAppId && mediaKept.get(String(t.steamAppId))].find(m => m && (m.clip || m.screenshots?.length)) || null;
function mediaHtml(t) {
  const m = mediaOf(t);
  const still = lessMotion() || !prefs.trailers;  // the clip waits for you to press play
  const link = t.steamAppId ? `<a class="link-btn" href="https://store.steampowered.com/app/${esc(t.steamAppId)}" target="_blank" rel="noopener">Trailers on Steam ↗</a>` : '';
  if (!m) return emptyState(ICON.image, 'No screenshots here yet',
    host.inApp ? (mediaFailed.has(t.id) ? 'Steam isn’t answering right now. Open this tab again in a while.' : t.steamAppId && !mediaGot.has(t.id) ? 'Loading them from Steam…' : 'Steam has none for this game.') : 'Screenshots are saved for installed games. The app loads the rest.',
    t.steamAppId ? `<a class="pill" href="https://store.steampowered.com/app/${esc(t.steamAppId)}" target="_blank" rel="noopener">Screenshots on Steam ↗</a>` : '');
  return `
    <div class="media">
      ${m.clip ? `<video class="m clip" src="${esc(m.clip)}" ${still ? 'controls' : `data-auto ${trailersMayPlay() ? 'autoplay ' : ''}loop`} muted playsinline aria-label="${esc(m.trailerName || 'Trailer')} clip"></video>` : ''}
      ${m.screenshots.map((s, i) => `<button class="m shot" data-shot="${i}" aria-label="Screenshot ${i + 1}"><img src="${esc(s)}" alt="" loading="lazy"></button>`).join('')}
    </div>
    ${link ? `<div>${link}</div>` : ''}`;
}
function lightbox(t, i) { openShots((mediaOf(t) || {}).screenshots || [], i); }
function openShots(shots, i) {
  if (!shots.length) return;
  state.lb = { shots, i };
  showLightbox();
}
function showLightbox() {
  const { shots, i } = state.lb;
  $('#layer').innerHTML = `
    <div class="scrim lightbox" id="scrim" role="dialog" aria-modal="true" aria-label="Screenshot ${i + 1} of ${shots.length}">
      <img src="${esc(shots[i])}" alt="Screenshot ${i + 1} of ${shots.length}">
      ${shots.length > 1 ? `<button class="icon-btn lb-prev" id="lb-prev" aria-label="Previous screenshot">${ICON.back}</button>
      <button class="icon-btn lb-next" id="lb-next" aria-label="Next screenshot">${ICON.chevron}</button>` : ''}
      <span class="lb-count">${i + 1} / ${shots.length}</span>
    </div>`;
  $('#scrim').onclick = e => { if (e.target.id === 'scrim' || e.target.tagName === 'IMG') closeLayer(); };
}
function stepLightbox(d) {
  if (!state.lb || !$('#layer .lightbox')) return;
  state.lb.i = (state.lb.i + d + state.lb.shots.length) % state.lb.shots.length;
  showLightbox();
}
const ACH_FROM = ['steam', 'gog', 'epic', 'ea', 'ubisoft'];  // the launchers Junction shows achievements from
const achAsked = new Map();  // see askAchievements
// [whose, [unlocked, total], copy] for each Steam account and launcher with achievements in this game, furthest along
// first. Whose: a SteamID, or a launcher (ACH_LAUNCHERS). Counted: only the library's counts, not the ones a game's
// page asked for (askAchievements).
function achievementsOf(t, counted = false) {
  const out = [];
  for (const c of t.copies) for (const [who, n] of Object.entries(c.achievements || (!counted && achAsked.get(c.id)) || {})) if (!out.some(o => o[0] === who)) out.push([who, n, c]);
  return out.sort((a, b) => b[1][0] / b[1][1] - a[1][0] / a[1][1]);
}
// Where a copy's achievements load from: Steam's by app id, the other launchers' by the copy's own id.
const achSource = c => c.launcher === 'steam' ? c.steamAppId : c.id;
const achSources = t => [...new Set(achievementsOf(t).map(([, , c]) => achSource(c)).filter(Boolean))];
// Every achievement, loaded the first time a game shows them: names, rarity and who unlocked what.
let achData = null, achLoading = null;
const achWaits = {}, achFailed = new Set();  // failed: no answer just now, so it's asked again the next time
async function loadAchievements(t, ids = achSources(t)) {
  if (!achData) await (achLoading ||= host.achievements().then(d => (achData = d || { games: {} })).catch(() => (achData = { games: {} })));
  // The app hands out one game at a time; the artifact's file has them all.
  if (achData.perGame) await Promise.all(ids.filter(id => !(id in achData.games)).map(id =>
    achWaits[id] ||= host.achievements(id).then(g => {
      if (g?.noAnswer) throw new Error('no answer');
      achData.games[id] = g || null;
      achFailed.delete(id);
    }).catch(() => { achFailed.add(id); delete achWaits[id]; })));
  return achData;
}
// The library only counts the achievements of games you played (or it would ask the launchers about every game you
// own), so a game you haven't played yet asks for its own when its page opens: {copy id: {whose: [unlocked, total]}},
// null while asking or when it has none. Once they're in, the count and the Achievements tab show.
async function askAchievements(t) {
  const copies = t.copies.filter(c => ACH_FROM.includes(c.launcher) && achSource(c) && !achAsked.has(c.id));
  if (achievementsOf(t).length || !copies.length) return;
  for (const c of copies) achAsked.set(c.id, null);
  await loadAchievements(t, [...new Set(copies.map(achSource))]);
  for (const c of copies) {
    if (achFailed.has(achSource(c))) { achAsked.delete(c.id); continue; }
    const g = achData.games[achSource(c)], who = Object.entries(g?.who || {});
    if (g?.list?.length && who.length) achAsked.set(c.id, Object.fromEntries(who.map(([w, at]) => [w, [at.filter(Boolean).length, g.list.length]])));
  }
  if (achievementsOf(t).length && shownGame()?.id === t.id) redrawHoldingPlace();
}
// The achievements of one game for one Steam account or launcher (the one furthest along, unless you picked another).
function achFor(t, sid) {
  const whose = [];  // [whose, that list]
  for (const id of achSources(t)) for (const w of Object.keys(achData?.games[id]?.who || {})) if (!whose.some(o => o[0] === w)) whose.push([w, achData.games[id]]);
  if (!whose.length) return null;
  const best = achievementsOf(t).map(([w]) => w).find(w => whose.some(o => o[0] === w));
  const [who, g] = whose.find(o => o[0] === sid) || whose.find(o => o[0] === best) || whose[0];
  const items = g.list.map(([name, desc, hidden, pct, sheet, slot, icon, gray], i) => ({ name, desc, hidden, pct, sheet, slot, icon, gray, at: g.who[who][i] || 0 }));
  return { sid: who, sids: whose.map(o => o[0]), items, got: items.filter(a => a.at).sort((a, b) => b.at - a.at),
           locked: items.filter(a => !a.at).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)) };
}
// The choice above the list: Steam accounts by name, launchers by theirs.
const ACH_LAUNCHERS = { gog: 'GOG Galaxy', epic: 'Epic Games', ea: 'EA app', ubisoft: 'Ubisoft Connect' };
const achWhose = (w, all) => ACH_LAUNCHERS[w] || (all.some(o => ACH_LAUNCHERS[o]) ? `Steam: ${accountName(w)}` : accountName(w));
function achIcon(a, size) {
  const title = esc(a.hidden && !a.at ? 'Hidden achievement' : a.name);
  if (a.icon) return `<span class="aicon${a.at ? '' : ' locked'}" title="${title}" style="--s:${size}px;background-image:url('${esc(a.at ? a.icon : a.gray || a.icon)}');background-size:cover"></span>`;
  if (a.sheet < 0) return `<span class="aicon plain${a.at ? '' : ' locked'}" title="${title}" style="--s:${size}px">${ICON.star}</span>`;
  const n = achData.icon, cols = achData.cols, k = size / n;
  return `<span class="aicon${a.at ? '' : ' locked'}" title="${esc(a.hidden && !a.at ? 'Hidden achievement' : a.name)}" style="--s:${size}px;background-image:url(ach/sheet${a.sheet}.jpg);background-size:${cols * size}px auto;background-position:-${(a.slot % cols) * n * k}px -${Math.floor(a.slot / cols) * n * k}px"></span>`;
}
const achDate = at => at > 1 ? new Date(at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Unlocked';
const achPct = p => `${p < 1 ? p.toFixed(1) : Math.round(p)}% of players`;

// Home: your latest unlocks and the easiest ones still locked, next to the focused game.
async function fillAchStrip(t) {
  await loadAchievements(t);
  const box = $('#ach-strip');
  if (!box || state.focus !== t.id) return;
  const a = achFor(t);
  if (!a) return box.remove();
  const done = !a.locked.length;
  box.innerHTML = `
    <span class="lbl count" title="Achievements">${a.got.length} / ${a.items.length}</span>
    ${a.got.length ? `<span class="lbl">${done ? 'All unlocked' : 'Latest'}</span>${a.got.slice(0, done ? 8 : 5).map(x => achIcon(x, 34)).join('')}` : ''}
    ${a.locked.length ? `${a.got.length ? '<span class="gap"></span>' : ''}<span class="lbl">Up next</span>${a.locked.slice(0, 4).map(x => achIcon(x, 34)).join('')}` : ''}`;
}

// Game page: every achievement, unlocked ones newest first, locked ones easiest first.
function achievementsHtml(t) {
  return achievementsOf(t).length ? `<section class="ach-full" id="ach-full" aria-label="Achievements"></section>` : '';
}
async function fillAchievements(t) {
  const box = $('#ach-full');
  if (!box) return;
  const list = achievementsOf(t);
  const [sid0, [done0, total0]] = list[0];
  box.innerHTML = `<div class="ach-head"><h2>Achievements</h2><b>${done0} / ${total0}</b></div>
    <div class="bar"><i style="width:${(done0 / total0 * 100).toFixed(1)}%"></i></div>`;
  await loadAchievements(t);
  if (!$('#ach-full') || shownGame()?.id !== t.id) return;
  const a = achFor(t, state.achSid[t.id]);
  if (!a) {
    if (achSources(t).some(id => achFailed.has(id))) box.insertAdjacentHTML('beforeend', '<p class="note">The list isn’t coming in right now. Open this tab again in a while.</p>');
    return;
  }
  const f = state.achFilter;
  const shown = f === 'got' ? a.got : f === 'locked' ? a.locked : [...a.got, ...a.locked];
  const limit = state.achAll ? shown.length : 12;
  const item = x => {
    const secret = x.hidden && !x.at;
    return `
    <div class="ach-item${x.at ? '' : ' locked'}">
      ${secret ? `<span class="aicon locked secret" style="--s:48px">?</span>` : achIcon(x, 48)}
      <span class="txt">${secret ? `<b>Hidden achievement</b><span><button class="reveal" data-reveal-name="${esc(x.name)}" data-reveal="${esc(x.desc)}">Show</button></span>`
        : `<b>${esc(x.name)}</b>${x.desc ? `<span>${esc(x.desc)}</span>` : ''}`}</span>
      <span class="when">${x.at ? esc(achDate(x.at)) + (x.pct == null ? '' : '<br>') : ''}${x.pct == null ? '' : `<span class="${x.pct < 10 ? 'rare' : ''}">${esc(achPct(x.pct))}</span>`}</span>
    </div>`;
  };
  box.innerHTML = `
    <div class="ach-head">
      <h2>Achievements</h2><b>${a.got.length} / ${a.items.length}</b>
      ${a.sids.length > 1 ? popPick('ach', esc(achWhose(a.sid, a.sids)), a.sids.map(s => [s, esc(achWhose(s, a.sids))]), a.sid) : ''}
      <div class="seg" role="group" aria-label="Which achievements">
        <button data-ach-filter="all" aria-pressed="${f === 'all'}">All</button>
        <button data-ach-filter="got" aria-pressed="${f === 'got'}">Unlocked <b>${a.got.length}</b></button>
        <button data-ach-filter="locked" aria-pressed="${f === 'locked'}">Locked <b>${a.locked.length}</b></button>
      </div>
    </div>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${a.items.length}" aria-valuenow="${a.got.length}" aria-label="Achievements"><i style="width:${(a.got.length / a.items.length * 100).toFixed(1)}%"></i></div>
    ${shown.length ? `<div class="ach-list">${shown.slice(0, limit).map(item).join('')}</div>`
      : f === 'got' ? emptyState(ICON.starLine, 'Nothing unlocked yet', 'Your first achievement shows up here.')
      : emptyState(ICON.star, 'All done', 'You have every achievement in this game.')}
    ${shown.length > limit ? `<button class="btn" data-ach-more>Show all ${shown.length}</button>` : ''}`;
}

