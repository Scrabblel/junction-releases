// ---------- stats ----------
// Play time per day (since January last year) and per month (this year and last), from the app: asked when Stats or a game's
// Overview opens, at most every five minutes; what shows it is drawn again when it's here.
let playStats = null, playStatsAt = 0, playStatsAsking = false;
function askPlayStats() {
  if (!host.inApp || playStatsAsking || Date.now() - playStatsAt < 5 * 60e3) return;
  playStatsAsking = true;
  host.playStats().then(v => {
    if (v) { playStats = v; playStatsAt = Date.now(); }
    if (v && state.view.name === 'stats') redrawWhenFree($('#main').scrollTop);
    else if (v) overviewNews('play');
  }).catch(() => {}).finally(() => { playStatsAsking = false; });
}
const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// The Lately card can go back month by month (to January last year): ltBack is how many months back it shows.
let ltBack = 0;
// Play per day and per game, from playStats (hidden games left out).
function playDays() {
  const perDay = {}, perGameDay = new Map();
  for (const [id, list] of Object.entries(playStats?.days || {})) {
    const t = findGame(id);
    if (!t || isHidden(t)) continue;
    const mine = perGameDay.get(t) || {};
    for (const [d, m] of Object.entries(list)) { perDay[d] = (perDay[d] || 0) + m; mine[d] = (mine[d] || 0) + m; }
    perGameDay.set(t, mine);
  }
  return { perDay, perGameDay };
}
// One month: its minutes, and the games played most. The months (recap.hours) know every PC and account; the days come
// from this PC (Steam's logs) and Junction, and only add what was played this month since the months were counted.
function monthPlay(y, m, play) {
  const from = `${y}-${String(m + 1).padStart(2, '0')}-01`, to = `${y}-${String(m + 1).padStart(2, '0')}-31`;
  const byDays = new Map(), byMonths = new Map();
  for (const [t, list] of play.perGameDay) for (const [d, v] of Object.entries(list)) if (d >= from && d <= to) byDays.set(t, (byDays.get(t) || 0) + v);
  for (const [id, list] of Object.entries(playStats?.years?.[y]?.byMonth || {})) {
    const t = findGame(id);
    if (t && !isHidden(t) && list[m]) byMonths.set(t, (byMonths.get(t) || 0) + list[m]);
  }
  const sum = map => [...map.values()].reduce((a, b) => a + b, 0);
  const now = new Date(), thisMonth = y === now.getFullYear() && m === now.getMonth();
  if (thisMonth) for (const [t, v] of byDays) byMonths.set(t, Math.max(v, byMonths.get(t) || 0));
  const games = byMonths.size ? byMonths : byDays;
  return { minutes: sum(games), days: sum(byDays), top: [...games].sort((a, b) => b[1] - a[1]).slice(0, 3), from, to };
}
// This week and this month (or a month before), each day of it, the twelve months around it, and its games.
function recentCard() {
  if (!playStats?.days) return '';
  const now = new Date(), today = dayKey(now), play = playDays(), { perDay } = play;
  const oldest = new Date(now.getFullYear() - 1, 0, 1);
  const back = Math.max(0, Math.min(ltBack, (now.getFullYear() - oldest.getFullYear()) * 12 + now.getMonth()));
  const shown = new Date(now.getFullYear(), now.getMonth() - back, 1), y = shown.getFullYear(), m = shown.getMonth();
  const isNow = back === 0, label = `${MONTHS[m]}${y !== now.getFullYear() ? ` ${y}` : ''}`;
  const mp = monthPlay(y, m, play), prev = new Date(y, m - 1, 1);
  const before = prev >= oldest ? monthPlay(prev.getFullYear(), prev.getMonth(), play) : null;
  let sums;
  if (isNow) {
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7), weekFrom = dayKey(monday);
    let week = 0;
    const weekGames = new Map();
    for (const [t, list] of play.perGameDay) for (const [d, v] of Object.entries(list)) if (d >= weekFrom && d <= today) { week += v; weekGames.set(t, (weekGames.get(t) || 0) + v); }
    // Last month up to the same day, to compare with (by days: Replay doesn't say which days).
    const sameDay = dayKey(new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), new Date(now.getFullYear(), now.getMonth(), 0).getDate())));
    const lastMonth = Object.entries(perDay).filter(([d]) => d >= dayKey(prev) && d <= sameDay).reduce((s, [, v]) => s + v, 0);
    const change = lastMonth >= 60 ? Math.round((mp.days - lastMonth) / lastMonth * 100) : null;
    sums = `<div><b>${esc(week ? hours(week) : '0 h')}</b><span>this week</span></div>
      <div><b>${esc(mp.minutes ? hours(mp.minutes) : '0 h')}</b><span>this month${change !== null ? ` · <em class="${change >= 0 ? 'up' : 'down'}">${change >= 0 ? '+' : ''}${change}%</em> on last month so far` : ''}</span></div>`;
    mp.top = [...weekGames].sort((a, b) => b[1] - a[1]).slice(0, 3);
    mp.weekFrom = weekFrom;
  } else {
    const change = before?.minutes >= 60 ? Math.round((mp.minutes - before.minutes) / before.minutes * 100) : null;
    const busiest = Object.entries(perDay).filter(([d]) => d >= mp.from && d <= mp.to).sort((a, b) => b[1] - a[1])[0];
    sums = `<div><b>${esc(mp.minutes ? hours(mp.minutes) : '0 h')}</b><span>in ${esc(label)}${change !== null ? ` · <em class="${change >= 0 ? 'up' : 'down'}">${change >= 0 ? '+' : ''}${change}%</em> on ${esc(MONTHS[prev.getMonth()])}` : ''}</span></div>
      ${busiest ? `<div><b>${esc(hours(busiest[1]))}</b><span>most in one day, ${esc(new Date(`${busiest[0]}T12:00`).getDate())} ${esc(MONTHS[m])}</span></div>` : ''}`;
  }
  // Day by day, when the days are known (from the first day anything was recorded).
  const n = new Date(y, m + 1, 0).getDate();
  const cols = Array.from({ length: n }, (_, i) => dayKey(new Date(y, m, i + 1)));
  const knownDays = isNow || (playStats.first && mp.to >= playStats.first);  // this month's are known, even with nothing played yet
  const max = Math.max(...cols.map(d => perDay[d] || 0), 60);
  // Twelve months to compare: the last twelve, or the whole year of the month shown when it's older than that.
  const end = back > 11 ? new Date(y, 11, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const strip = Array.from({ length: 12 }, (_, i) => new Date(end.getFullYear(), end.getMonth() - 11 + i, 1)).filter(d => d >= oldest);
  const stripMins = strip.map(d => monthPlay(d.getFullYear(), d.getMonth(), play).minutes), stripMax = Math.max(...stripMins, 60);
  // Over those months: all hours, and the average since the first one with any.
  const played = stripMins.slice(Math.max(0, stripMins.findIndex(v => v))), total = played.reduce((a, b) => a + b, 0);
  const span = end.getMonth() === 11 ? `in ${end.getFullYear()}` : 'in the last 12 months';
  const ago = d => (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
  return `<section class="card recent-card"><div class="lt-head"><h2>Lately${infoHtml(`${playStats.steam === 'log' ? 'Steam’s days from its logs on this PC; the rest' : 'What'} Junction timed while it was open or in the tray. Steam Replay adds Steam’s months from every PC.`)}</h2>
      <div class="lt-nav"><button class="icon-btn" data-lt-step="1" aria-label="The month before"${shown <= oldest ? ' disabled' : ''}>${ICON.back}</button>
        <b>${esc(isNow ? 'This month' : label)}</b>
        <button class="icon-btn" data-lt-step="-1" aria-label="The month after"${isNow ? ' disabled' : ''}>${ICON.chevron}</button></div></div>
    <div class="lt-body"><div class="lt-main"><div class="lt-sums">${sums}</div>
    ${knownDays ? `<div class="day-cols" aria-hidden="true">${cols.map((d, i) => `<span class="${d === today ? 'today' : d > today ? 'later' : isNow && d >= mp.weekFrom ? 'week' : ''}" style="--h:${((perDay[d] || 0) / max * 100).toFixed(1)}%" title="${esc(`${i + 1} ${MONTHS[m]}: ${hours(perDay[d] || 0) || '0 h'}`)}"><i></i>${(i + 1) % 5 === 0 || i === 0 ? `<small>${i + 1}</small>` : ''}</span>`).join('')}</div>`
      : `<p class="note lt-nodays">Day by day isn’t known this far back: Steam Replay only counts months.</p>`}</div>
    <div class="lt-side"><div class="lt-sums"><div><b>${esc(hours(total) || '0 h')}</b><span>${span}</span></div><div><b>${esc(hours(Math.round(total / played.length)) || '0 h')}</b><span>a month on average</span></div></div>
    <div class="lt-months" role="group" aria-label="Months">${strip.map((d, i) => `<button data-lt-to="${ago(d)}" class="${ago(d) === back ? 'on' : ''}" aria-label="${esc(`${MONTHS[d.getMonth()]} ${d.getFullYear()}: ${hours(stripMins[i]) || '0 h'}`)}" title="${esc(`${MONTHS[d.getMonth()]} ${d.getFullYear()}: ${hours(stripMins[i]) || '0 h'}`)}">
      <i style="--h:${(stripMins[i] / stripMax * 100).toFixed(1)}%"></i><small>${MONTHS[d.getMonth()].slice(0, 3)}</small></button>`).join('')}</div></div></div>
    ${mp.top.length ? `<div class="lt-top"><h3>Most played ${isNow ? 'this week' : `in ${esc(label)}`}</h3><div class="bars plain">${mp.top.map(([t, v]) => `<button data-open="${esc(t.id)}" class="bar-row" style="${lineVar(t.launcher)}"><span class="bl">${esc(t.name)}</span><span class="bv">${esc(hours(v))}</span></button>`).join('')}</div></div>` : ''}
  </section>`;
}
// The month arrows and the months: only this card is drawn again, and the selection stays on what you pressed.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-lt-step], [data-lt-to]');
  if (!b || b.disabled) return;
  ltBack = b.dataset.ltTo != null ? +b.dataset.ltTo : Math.max(0, ltBack + +b.dataset.ltStep);
  const card = $('.recent-card');
  if (!card) return;
  const keep = b.dataset.ltTo != null ? `[data-lt-to="${ltBack}"]` : `[data-lt-step="${b.dataset.ltStep}"]`;
  card.outerHTML = recentCard();
  packCards();
  const again = $(`.recent-card ${keep}`);
  (again && !again.disabled ? again : $('.recent-card [data-lt-step]:not(:disabled)'))?.focus({ preventScroll: true });
});
// What you played each month this year, by genre (genreOf): the five you played most, then the rest.
function genreMonthsCard() {
  const by = playStats?.year?.byMonth;
  if (!by) return '';
  const months = Array.from({ length: 12 }, () => ({})), total = {};
  for (const [id, list] of Object.entries(by)) {
    const t = findGame(id);
    if (!t || isHidden(t)) continue;
    const g = genreOf(t) || 'Other';
    list.forEach((m, i) => { if (m) { months[i][g] = (months[i][g] || 0) + m; total[g] = (total[g] || 0) + m; } });
  }
  const top = Object.entries(total).filter(([g]) => g !== 'Other').sort((a, b) => b[1] - a[1]).slice(0, 5).map(([g]) => g);
  if (!top.length) return '';
  const group = g => top.includes(g) ? g : 'Other';
  const stacks = months.map(m => { const s = {}; for (const [g, v] of Object.entries(m)) s[group(g)] = (s[group(g)] || 0) + v; return s; });
  const max = Math.max(...stacks.map(s => Object.values(s).reduce((a, b) => a + b, 0)), 60);
  const keys = [...top, ...(stacks.some(s => s.Other) ? ['Other'] : [])];
  const nowMonth = playStats.year.year === new Date().getFullYear() ? new Date().getMonth() : 11;
  return `<section class="card genre-months"><h2>Genres by month <i>${playStats.year.year}</i></h2>
    <div class="gm-cols">${stacks.map((s, i) => `<span class="${i > nowMonth ? 'later' : ''}" title="${esc(`${MONTHS[i]}: ${keys.filter(k => s[k]).map(k => `${k} ${hours(s[k])}`).join(', ') || 'nothing'}`)}">
      <span class="gm-stack" style="--h:${(Object.values(s).reduce((a, b) => a + b, 0) / max * 100).toFixed(1)}%">${keys.filter(k => s[k]).map(k => `<i class="gm-${keys.indexOf(k)}" style="flex: ${s[k]} 1 0"></i>`).join('')}</span><small>${MONTHS[i].slice(0, 1)}</small></span>`).join('')}</div>
    <div class="gm-key">${keys.map((k, i) => `<small><i class="gm-${i}"></i>${esc(k)}</small>`).join('')}</div>
  </section>`;
}
// Cards are as tall as what's in them, and the next one fits in right under it: no half-empty cards next to a long one.
// (Rows of 4 pixels; each card spans as many as it needs, also when it grows later.)
const cardSizes = new ResizeObserver(list => { for (const { target } of list) fitCard(target); });
const fitCard = c => { c.style.gridRowEnd = `span ${Math.ceil((c.offsetHeight + 16) / 4)}`; };
function packCards() {
  cardSizes.disconnect();
  for (const c of document.querySelectorAll('.statspage .stats-grid > .card')) { fitCard(c); cardSizes.observe(c); }
}
function renderStats() {
  askPlayStats();
  const all = titles.filter(t => !isHidden(t));
  const onSteam = all.filter(t => t.copies.some(c => c.launcher === 'steam'));
  const minutes = all.reduce((s, t) => s + (t.playtimeMinutes || 0), 0);
  const best = all.map(t => achievementsOf(t, true)[0]?.[1]).filter(Boolean);  // the games you played, not the ones you looked at
  const perfect = best.filter(([d, n]) => d === n).length;
  const counting = render.fresh !== false;
  const kpi = (v, label, suffix = '') => `<div class="kpi"><b data-to="${v}" data-suffix="${esc(suffix)}">${counting ? 0 : v.toLocaleString('en-GB')}${esc(suffix)}</b><span>${esc(label)}</span></div>`;
  const top = sorted(all.filter(t => t.playtimeMinutes), 'played')[0];
  // The cards you chose (Edit Stats): under their headings, or in your own order.
  const on = statLayout().filter(s => s.on), draw = list => list.map(s => cardById(s.id).draw(s)).join('');
  const grid = (cards, title = '') => (cards ? `<section class="st-group">${title ? `<h2 class="st-title">${title}</h2>` : ''}<div class="stats-grid">${cards}</div></section>` : '');
  const cards = ownOrder() ? grid(draw(on))
    : grid(draw(on.filter(s => !cardById(s.id).group))) + Object.entries(STAT_GROUPS).map(([g, title]) => grid(draw(on.filter(s => cardById(s.id).group === g)), title)).join('');
  $('#main').innerHTML = `
    <div class="statspage">
      <div class="backdrop" id="backdrop" aria-hidden="true"></div>
      <div class="st-inner">
        <div class="st-head">
          <h1>Stats${infoHtml(host.inApp ? 'Play time from Steam, GOG Galaxy, Ubisoft Connect and (when you sign in) Epic and EA, plus what Junction times itself. Sign in to Ubisoft to keep its numbers up to date.'
            : 'Steam and GOG Galaxy share play time. The desktop app also reads the other launchers.')}</h1>
          <div class="st-btns">
            <button class="pill recap-open" id="recap-open">${ICON.star} Your ${recapYear()} in games</button>
            <button class="pill" id="edit-stats">${PM.sliders} Edit Stats</button>
          </div>
        </div>
        <div class="kpis">${kpi(Math.round(minutes / 60), 'played', ' h')}${kpi(all.length, 'games')}${kpi(all.filter(isInstalled).length, 'installed')}${kpi(onSteam.filter(t => !t.playtimeMinutes).length, 'never played on Steam')}${kpi(best.reduce((s, [d]) => s + d, 0), 'achievements')}${kpi(perfect, perfect === 1 ? 'game at 100%' : 'games at 100%')}</div>
        ${cards || '<section class="card"><p class="note">No cards are switched on. Press Edit Stats to choose some.</p></section>'}
      </div>
    </div>`;
  $('#edit-stats').onclick = () => editStatsDialog();
  if (top) setBackdrop((top.art || {}).hero || (top.art || {}).header || (top.art || {}).cover || '', true);
  packCards();
  // Opening Stats: the cards come in one after another, their bars grow and the numbers count up. Drawn again (new
  // play time came in), it just shows the new numbers.
  if (render.fresh === false) return;
  const page = $('#main .statspage');
  page.querySelectorAll('.kpis, .card').forEach((c, n) => {
    c.style.setProperty('--n', n);
    c.querySelectorAll('.bar-row').forEach((r, i) => r.style.setProperty('--i', i));
  });
  page.classList.add('grow');
  countUp();
}
// Numbers count up from 0 when a page with [data-to] opens.
function countUp(root = '#main') {
  const els = [...document.querySelectorAll(`${root} [data-to]`)];
  const show = (el, v) => { el.textContent = Math.round(v).toLocaleString('en-GB') + el.dataset.suffix; };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return els.forEach(el => show(el, +el.dataset.to));
  const t0 = performance.now(), dur = 900;
  const step = now => {
    const p = Math.min(1, Math.max(0, (now - t0) / dur)), e = 1 - (1 - p) ** 3;
    for (const el of els) if (el.isConnected) show(el, +el.dataset.to * e);
    if (p < 1 && els.some(el => el.isConnected)) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- downloads (the desktop app reports what the launchers are downloading) ----------
let downloads = [];
const DL_SHOWN = 3;
let dlAll = false;  // Show all, until Junction closes
// Counted as Windows, Steam and the Xbox app count (a GB is 1024 MB), so the figures match theirs.
const size = b => b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : `${Math.round(b / 2 ** 20)} MB`;
function renderDownloads() {
  const box = $('#downloads');
  if (!box) return;
  const before = box.hidden ? 0 : box.offsetHeight;
  queueMicrotask(() => { if (box.isConnected && (box.hidden ? 0 : box.offsetHeight) !== before && box.parentElement.classList.contains('home')) sizeIntro(); });
  box.hidden = !downloads.length;
  // Drawn again every few seconds: a controller's selection on a download (or on Show all) stays on it.
  const on = document.activeElement;
  const had = box.contains(on) && (on.dataset.open ? `[data-open="${CSS.escape(on.dataset.open)}"]`
    : on.dataset.dlNew ? `[data-dl-new="${CSS.escape(on.dataset.dlNew)}"]` : '[data-dl-more]');
  // The first few, the ones downloading now before the ones waiting; Show all opens the rest.
  const list = downloads.map((d, i) => [d, i]).sort(([a, i], [b, j]) => a.paused - b.paused || i - j).map(([d]) => d);
  const extra = list.length - DL_SHOWN;
  box.innerHTML = !downloads.length ? '' : `<div class="list-label"><span>Downloads</span><span>${downloads.length}</span></div>` +
    list.slice(0, dlAll || extra <= 0 ? list.length : DL_SHOWN).map(d => {
      const pct = d.total ? d.done / d.total * 100 : 0;
      return `
      <button class="dl" ${findGame(d.id) ? `data-open="${esc(d.id)}"` : `data-dl-new="${esc(d.id)}"`} style="${lineVar(d.id.split(':')[0])}">
        <span class="dl-name">${esc(d.name)}</span>
        <span class="dl-meta">${!d.total ? 'Update waiting' : `${d.paused ? (d.update ? 'Update waiting' : 'Waiting') : `${pct.toFixed(0)}%`} · ${d.done ? `${size(d.done)} of ` : ''}${size(d.total)}`}</span>
        <span class="bar"><i style="width:${pct.toFixed(1)}%"></i></span>
      </button>`;
    }).join('') +
    (extra > 0 ? `<button class="dl-more" data-dl-more aria-expanded="${dlAll}">${dlAll ? 'Show fewer' : `Show all ${list.length}`}${ICON.chevron}</button>` : '');
  box.onclick = e => {
    // A game that's downloading for the first time, and that Junction can't know before it's installed (an Xbox game).
    const fresh = e.target.closest('[data-dl-new]');
    if (fresh) {
      const d = downloads.find(x => x.id === fresh.dataset.dlNew);
      return d && toast(`${d.name} shows up in your library as soon as it's installed.`);
    }
    if (!e.target.closest('[data-dl-more]')) return;
    dlAll = !dlAll;
    renderDownloads();
    box.querySelector('[data-dl-more]')?.focus({ preventScroll: true });
  };
  if (had) box.querySelector(had)?.focus({ preventScroll: true });
}
async function pollDownloads() {
  if (!host.inApp) return;
  try { downloads = (await host.downloads()) || []; } catch { downloads = []; }
  // A drawing error is reported, but never stops the looking: the next look draws again.
  try { renderDownloads(); paintUpdates(); } finally { setTimeout(pollDownloads, downloads.length ? 2000 : 8000); }
}

// ---------- updates: a launcher's update for an installed game, waiting or under way ----------
const updateOf = t => t.copies.map(c => downloads.find(d => d.update && d.id === c.id)).find(Boolean) || null;
// The game page's line about it, and an "Update" badge on Library covers; drawn again with every look at downloads.
function paintUpdates() {
  const box = $('#upd-note'), t = box && findGame(box.dataset.game);
  if (box && t) {
    const d = updateOf(t), html = updateNoteHtml(d);
    if (box.dataset.was !== html) {
      const had = box.contains(document.activeElement);
      box.innerHTML = html;
      box.dataset.was = html;
      if (had) box.querySelector('button')?.focus({ preventScroll: true });
    }
  }
  if (state.view.name !== 'library') return;
  for (const el of document.querySelectorAll('#main .lgrid .tile[data-focus], #main .lrow[data-focus]')) {
    const t = findGame(el.dataset.focus), d = t && updateOf(t), had = el.querySelector('.upd-flag');
    if (!d === !had) continue;
    if (had) { had.remove(); continue; }
    (el.querySelector('.art') || el.querySelector('.n')).insertAdjacentHTML('beforeend',
      `<span class="upd-flag" title="${esc(!d.paused ? 'Updating' : d.total ? `Update waiting · ${size(d.total - d.done)}` : 'Update waiting')}">${d.paused ? 'Update' : 'Updating'}</span>`);
  }
}
// Steam says how big an update is; Epic doesn't, and updates a game when it starts (so its button plays it too).
const updateNoteHtml = d => !d ? ''
  : d.paused ? `<button class="note-chip upd" data-update="${esc(d.id)}">${ICON.download}Update available · ${d.total ? esc(size(d.total - d.done)) : 'Update and play'}</button>`
  : `<button class="note-chip upd" data-update="${esc(d.id)}">Updating · ${(d.total ? d.done / d.total * 100 : 0).toFixed(0)}% of ${esc(size(d.total))}</button>`;
// Steam has no link that starts one game's update: Junction opens its Downloads page, on the account that owns the
// game, where the waiting update is one click. Xbox games update in the Microsoft Store's Downloads page. The Epic
// Games Launcher updates a game before it starts it.
async function updateGame(copyId) {
  const t = findGame(copyId), g = t?.copies.find(c => c.id === copyId);
  if (!g) return;
  if (g.launcher === 'xbox') {
    const res = await host.updateGame(g, null);
    if (res && res.prototype) return toast('Preview only: the app opens the Microsoft Store’s Downloads page.', g.launcher);
    if (res && res.error) return toast(res.error, g.launcher);
    return toast(updateOf(t)?.paused === false ? `The Microsoft Store’s Downloads page is open: ${g.name} is updating there.`
      : `The Microsoft Store’s Downloads page is open: update ${g.name} there.`, g.launcher);
  }
  if (g.launcher !== 'steam') return play(g, null);
  const opts = playOptions(t).filter(o => o.copy.id === copyId);
  const steamId = (opts.find(o => o.steamId && o.steamId === lib.steamSignedIn) || opts[0])?.steamId || null;
  const res = await host.updateGame(g, steamId);
  const switchTo = switchNeeded(steamId);
  if (res && res.prototype) toast(switchTo ? `Preview only: the app restarts Steam on ${accountName(switchTo)}, then opens its Downloads page.`
    : 'Preview only: the app opens Steam’s Downloads page.', g.launcher);
  else if (res && res.error) toast(res.error, g.launcher);
  else if (res && res.picker) toast(pickerSays(steamId, 'Update'), g.launcher);
  else toast(updateOf(t)?.paused === false ? `Steam’s Downloads page is open: ${g.name} is updating there.`
    : `Steam’s Downloads page is open: press Update next to ${g.name} there.`, g.launcher);
}

