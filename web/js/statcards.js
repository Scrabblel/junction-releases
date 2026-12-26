// ---------- Stats' cards: which ones show, in what order, and their choices (Edit Stats) ----------
// Every card Stats can show. `on` is whether it shows before you change anything; `opts` are its choices (the first
// value of each is the default). The order here is the order before you change it.
const PERIODS = { all: 'All time', year: 'This year', d30: 'Last 30 days' };
const OPT_LABELS = {
  period: v => PERIODS[v],
  top: v => `Top ${v}`,
  metric: v => (v === 'hours' ? 'By hours' : 'By games'),
  year: v => (v === 'this' ? 'This year' : 'Last year'),
};
const STAT_CARDS = [
  { id: 'lately', name: 'Lately', about: 'This week and this month, day by day; go back month by month.', on: true, draw: () => recentCard() },
  { id: 'most', group: 'games', name: 'Most played', on: true, opts: { period: ['all', 'year', 'd30'], top: [8, 5, 10, 20] }, draw: mostCard },
  { id: 'played', group: 'games', name: 'Played this year', about: 'The games you played this year, most recent first.', on: true, opts: { top: [8, 5, 10, 20] }, draw: playedCard },
  { id: 'almost', group: 'games', name: 'Almost there', about: 'Games where you have most of the achievements, not all yet.', on: true, opts: { top: [5, 8, 10] }, draw: almostCard },
  { id: 'achMonths', group: 'games', name: 'Achievements over time', about: 'What you unlocked each month, and your rarest of the year.', on: false, opts: { year: ['this', 'last'] }, draw: achMonthsCard },
  { id: 'release', group: 'games', name: 'Games by release year', about: 'Whether you play new releases or older games.', on: false, opts: { metric: ['hours', 'games'] }, draw: releaseCard },
  { id: 'when', group: 'how', name: 'When you play', about: 'Your days of the week and times of day.', on: true, opts: { period: ['year', 'd30', 'all'] }, draw: whenCard },
  { id: 'streaks', group: 'how', name: 'Streaks', about: 'Days in a row you played: now, and your longest this year.', on: true, draw: streaksCard },
  { id: 'sessions', group: 'how', name: 'Sessions', about: 'How often and how long you play in one go.', on: true, opts: { period: ['year', 'd30', 'all'] }, draw: sessionsCard },
  { id: 'yoy', group: 'how', name: 'This year vs last year', about: 'Hours per month, both years side by side.', on: true, draw: yoyCard },
  { id: 'controller', group: 'how', name: 'Controller or keyboard', about: 'How much of your Steam play is with a controller (Steam Replay).', on: false, opts: { year: ['this', 'last'] }, draw: controllerCard },
  { id: 'genres', group: 'what', name: 'Hours by genre', on: true, opts: { period: ['all', 'year', 'd30'], top: [8, 5, 10] }, draw: genresCard },
  { id: 'genreMonths', group: 'what', name: 'Genres by month', about: 'What you played each month this year, by genre.', on: true, draw: () => genreMonthsCard() },
  { id: 'launcherHours', group: 'what', name: 'Hours per launcher', on: true, opts: { period: ['all', 'year', 'd30'] }, draw: launcherHoursCard },
  { id: 'launchers', group: 'what', name: 'Games per launcher', on: true, draw: launchersCard },
  { id: 'space', group: 'space', name: 'Free up space', about: 'Installed games you haven’t played in two months.', on: true, draw: spaceCard },
  { id: 'drives', group: 'space', name: 'Disk space per drive', about: 'How full each drive is, and its biggest games, with a button to uninstall them.', on: false, opts: { top: [5, 10, 20] }, draw: drivesCard },
  { id: 'disk', group: 'space', name: 'Disk space per launcher', about: 'How much space each launcher’s installed games take.', on: false, draw: diskCard },
  { id: 'wishlist', group: 'space', name: 'Wishlist', about: 'How many games, how many on sale, and what they cost together.', on: false, draw: wishlistCard },
];
const STAT_GROUPS = { games: 'Your games', how: 'How you play', what: 'What you play', space: 'Space and wishlist' };
const cardById = id => STAT_CARDS.find(c => c.id === id);
const OLD_ORDER = ['lately', 'most', 'played', 'space', 'genres', 'genreMonths', 'launchers', 'launcherHours', 'when', 'streaks', 'sessions', 'almost', 'yoy', 'achMonths', 'release', 'disk', 'wishlist', 'controller'];
// In the order they start in, the cards stand under headings; in an order of your own they don't.
const ownOrder = () => statLayout().some((s, i) => s.id !== STAT_CARDS[i].id);
// Your cards, in your order, with your choices: what's saved, plus any card that's new since (where it is in the list).
function statLayout() {
  const out = (prefs.statsCards || []).filter(s => cardById(s.id)).map(s => ({ ...s }));
  // Still in the order Stats had before 1.2 (you only switched cards on or off): the order it has now.
  const before = OLD_ORDER.filter(id => out.some(s => s.id === id));
  if (out.length && before.length === out.length && before.every((id, i) => id === out[i].id)) out.sort((a, b) => STAT_CARDS.findIndex(c => c.id === a.id) - STAT_CARDS.findIndex(c => c.id === b.id));
  STAT_CARDS.forEach((c, i) => {
    if (out.some(s => s.id === c.id)) return;
    const after = STAT_CARDS.slice(0, i).reverse().find(p => out.some(s => s.id === p.id));
    out.splice(after ? out.findIndex(s => s.id === after.id) + 1 : 0, 0, { id: c.id, on: c.on });
  });
  return out;
}
const cardOpt = (s, key) => { const c = cardById(s.id); return s[key] ?? c.opts?.[key]?.[0]; };
function saveLayout(layout) { prefs.statsCards = layout; savePrefs(); }

// ---------- what the cards count ----------
const statBars = (rows, fmt) => {
  const max = Math.max(...rows.map(r => r.v), 1);
  return `<div class="bars">${rows.map(r => `
    <${r.id ? `button data-open="${esc(r.id)}"` : 'div'} class="bar-row" style="${r.c || ''}">
      <span class="bl">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span><span class="bt"><i style="width:${(r.v / max * 100).toFixed(1)}%"></i></span><span class="bv">${esc(fmt(r.v))}</span>
    </${r.id ? 'button' : 'div'}>`).join('')}</div>`;
};
// Where the numbers come from is behind an (i): shown while you point at it or have it selected.
const infoHtml = text => (text ? `<button class="card-info" type="button" aria-label="${esc(text)}">${PM.info}<span class="ci-tip" aria-hidden="true">${esc(text)}</span></button>` : '');
const cardHtml = (s, title, body, sub = '', info = '') => `<section class="card" data-card="${s.id}"><h2>${esc(title)}${sub ? ` <i>${esc(sub)}</i>` : ''}${infoHtml(info)}</h2>${body}</section>`;
const notYet = () => `<p class="note">${host.inApp ? 'Counting…' : 'The desktop app counts this.'}</p>`;
const launcherOfId = id => { const p = String(id).split(':')[0]; return p in lib.launchers ? p : findGame(id)?.launcher; };
// Minutes per game over a period: all time (the launchers' totals), this year (Steam Replay, Steam's logs and
// Junction) or the last 30 days (Steam's logs and Junction). Null while the app is still counting.
function playIn(period) {
  const out = new Map();
  const add = (id, m) => { const t = findGame(id); if (t && !isHidden(t) && m > 0) out.set(t, (out.get(t) || 0) + m); };
  if (period === 'all') { for (const t of titles) if (!isHidden(t) && t.playtimeMinutes) out.set(t, t.playtimeMinutes); return out; }
  if (!playStats) return null;
  if (period === 'year') { for (const [id, l] of Object.entries(playStats.year?.byMonth || {})) add(id, l.reduce((a, b) => a + b, 0)); return out; }
  const from = dayKey(new Date(Date.now() - 29 * 864e5));
  for (const [id, l] of Object.entries(playStats.days || {})) for (const [d, m] of Object.entries(l)) if (d >= from) add(id, m);
  return out;
}
function launcherPlayIn(period) {
  const out = {};
  if (period === 'all') {
    for (const t of titles) if (!isHidden(t)) for (const c of t.copies) if (c.playtimeMinutes) out[c.launcher] = (out[c.launcher] || 0) + c.playtimeMinutes;
    return out;
  }
  if (!playStats) return null;
  const add = (id, m) => { const t = findGame(id), l = launcherOfId(id); if (t && !isHidden(t) && l && m > 0) out[l] = (out[l] || 0) + m; };
  if (period === 'year') for (const [id, l] of Object.entries(playStats.year?.byMonth || {})) add(id, l.reduce((a, b) => a + b, 0));
  else {
    const from = dayKey(new Date(Date.now() - 29 * 864e5));
    for (const [id, l] of Object.entries(playStats.days || {})) for (const [d, m] of Object.entries(l)) if (d >= from) add(id, m);
  }
  return out;
}
// Sessions in a period, as [title, start, end] (seconds): Steam's from its logs on this PC, the rest as Junction saw them.
function runsIn(period) {
  if (!playStats?.runs) return null;
  const from = period === 'all' ? 0 : period === 'year' ? new Date(new Date().getFullYear(), 0, 1) / 1000 : Date.now() / 1000 - 30 * 864e2;
  return playStats.runs.filter(r => r[2] > from).map(([id, a, b]) => [findGame(id), Math.max(a, from), b]).filter(([t]) => t && !isHidden(t));
}
// Days with play (this PC's Steam logs and Junction), as a set of "YYYY-MM-DD".
const playedDays = () => new Set(Object.entries(playStats?.days || {}).filter(([id]) => { const t = findGame(id); return t && !isHidden(t); })
  .flatMap(([, l]) => Object.keys(l).filter(d => l[d] >= 1)));
const fmtDay = d => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

// ---------- the cards you had before ----------
function mostCard(s) {
  const period = cardOpt(s, 'period'), list = playIn(period);
  const body = !list ? notYet() : !list.size ? '<p class="note">Nothing played in this time.</p>'
    : statBars([...list].sort((a, b) => b[1] - a[1]).slice(0, cardOpt(s, 'top')).map(([t, m]) => ({ label: t.name, v: m, id: t.id, c: lineVar(t.launcher) })), hours);
  return cardHtml(s, 'Most played', body, period === 'all' ? '' : PERIODS[period]);
}
function playedCard(s) {
  const year = new Date().getFullYear();
  // Launchers don't share hours per year, so this card lists what you played this year, most recent first.
  const list = titles.filter(t => !isHidden(t) && t.lastPlayed && new Date(t.lastPlayed * 1000).getFullYear() === year).sort((a, b) => b.lastPlayed - a.lastPlayed);
  return `<section class="card" data-card="${s.id}"><h2>Played in ${year} ${list.length ? `<i>${list.length} ${list.length === 1 ? 'game' : 'games'}</i>` : ''}</h2>
    ${list.length ? `<div class="bars plain">${list.slice(0, cardOpt(s, 'top')).map(t => `
      <button data-open="${esc(t.id)}" class="bar-row" style="${lineVar(t.launcher)}"><span class="bl">${esc(t.name)}</span><span class="bv">${esc(when(t.lastPlayed))}</span></button>`).join('')}</div>`
      : '<p class="note">Nothing yet this year.</p>'}</section>`;
}
function spaceCard(s) {
  // Installed games you haven't played for two months (or ever), biggest first.
  const idle = titles.filter(t => !isHidden(t) && isInstalled(t) && sizeOf(t) >= 1e9 && (!t.lastPlayed || Date.now() / 1000 - t.lastPlayed > 60 * 864e2))
    .sort((a, b) => sizeOf(b) - sizeOf(a));
  const bytes = idle.reduce((n, t) => n + sizeOf(t), 0);
  return `<section class="card" data-card="${s.id}"><h2>Free up space ${idle.length ? `<i>${esc(size(bytes))}</i>` : ''}${infoHtml(idle.length && 'Installed games you haven’t played in two months. Open one and choose ··· → Uninstall.')}</h2>
    ${idle.length ? statBars(idle.map(t => ({ label: t.name, sub: t.lastPlayed ? `Last played ${whenLower(t.lastPlayed)}` : 'Never played', v: sizeOf(t), id: t.id, c: lineVar(t.launcher) })), size)
      : emptyState(null, 'Nothing to clean up', 'You played every installed game in the last two months.')}</section>`;
}
function genresCard(s) {
  const period = cardOpt(s, 'period'), list = playIn(period), per = {};
  if (list) for (const [t, m] of list) { const g = genreOf(t); if (g) per[g] = (per[g] || 0) + m; }
  const body = !list ? notYet() : !Object.keys(per).length ? '<p class="note">Nothing played in this time.</p>'
    : statBars(Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, cardOpt(s, 'top')).map(([g, v]) => ({ label: g, v, c: '--c: var(--signal)' })), hours);
  return cardHtml(s, 'Hours by genre', body, period === 'all' ? '' : PERIODS[period]);
}
function launchersCard(s) {
  const per = {};
  for (const t of titles) if (!isHidden(t)) for (const l of new Set(t.copies.map(c => c.launcher))) per[l] = (per[l] || 0) + 1;
  return cardHtml(s, 'Games per launcher', statBars(Object.entries(per).sort((a, b) => b[1] - a[1]).map(([l, v]) => ({ label: lib.launchers[l] || l, v, c: lineVar(l) })), v => String(v)));
}

// ---------- the new ones ----------
function launcherHoursCard(s) {
  const period = cardOpt(s, 'period'), per = launcherPlayIn(period);
  const rows = per && Object.entries(per).filter(([, v]) => v >= 1).sort((a, b) => b[1] - a[1]);
  const total = rows?.reduce((n, [, v]) => n + v, 0) || 0;
  const body = !rows ? notYet() : !rows.length ? '<p class="note">Nothing played in this time.</p>'
    : statBars(rows.map(([l, v]) => ({ label: lib.launchers[l] || l, sub: v / total < .005 ? '<1%' : `${Math.round(v / total * 100)}%`, v, c: lineVar(l) })), hours);
  return cardHtml(s, 'Hours per launcher', body, period === 'all' ? '' : PERIODS[period], period === 'all' ? '' : 'Steam’s hours count from Steam Replay and its logs; the other launchers’ from when Junction began timing them.');
}
const PARTS_OF_DAY = [['the night', 0, 6], ['the morning', 6, 12], ['the afternoon', 12, 18], ['the evening', 18, 24]];
function whenCard(s) {
  const period = cardOpt(s, 'period');
  if (!playStats) return cardHtml(s, 'When you play', notYet());
  // Days of the week from the days played; hours of the day from the sessions (each minute in the hour it was in).
  const from = period === 'all' ? '' : period === 'year' ? `${new Date().getFullYear()}-01-01` : dayKey(new Date(Date.now() - 29 * 864e5));
  const week = Array(7).fill(0), hour = Array(24).fill(0);
  for (const [id, l] of Object.entries(playStats.days || {})) {
    const t = findGame(id);
    if (!t || isHidden(t)) continue;
    for (const [d, m] of Object.entries(l)) if (d >= from) week[(new Date(`${d}T12:00`).getDay() + 6) % 7] += m;
  }
  for (const [, a, b] of runsIn(period) || []) {
    for (let x = a; x < b;) {
      const d = new Date(x * 1000), next = Math.min(b, new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1) / 1000);
      hour[d.getHours()] += (next - x) / 60;
      x = next;
    }
  }
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], long = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
  if (!week.some(Boolean)) return cardHtml(s, 'When you play', '<p class="note">Nothing played in this time.</p>', PERIODS[period]);
  const bestDay = week.indexOf(Math.max(...week)), wMax = Math.max(...week);
  const parts = PARTS_OF_DAY.map(([n, a, b]) => [n, hour.slice(a, b).reduce((x, y) => x + y, 0)]), bestPart = parts.sort((a, b) => b[1] - a[1])[0];
  const hMax = Math.max(...hour, 1);
  return cardHtml(s, 'When you play', `
    <p class="st-say">Mostly on <b>${long[bestDay]}</b>${bestPart[1] ? `, in <b>${bestPart[0]}</b>` : ''}.</p>
    <div class="wk-cols">${week.map((m, i) => `<span class="${i === bestDay ? 'best' : ''}" title="${esc(`${long[i]}: ${hours(m) || '0 h'}`)}"><i style="--h:${(m / wMax * 100).toFixed(1)}%"></i><small>${days[i]}</small></span>`).join('')}</div>
    ${hour.some(Boolean) ? `<div class="hr-cols" aria-hidden="true">${hour.map((m, i) => `<i style="--h:${(m / hMax * 100).toFixed(1)}%" title="${String(i).padStart(2, '0')}:00–${String(i + 1).padStart(2, '0')}:00: ${esc(hours(m) || '0 h')}"></i>`).join('')}</div>
      <div class="hr-axis"><small>0:00</small><small>6:00</small><small>12:00</small><small>18:00</small><small>24:00</small></div>` : ''}`, PERIODS[period], 'Steam from its logs on this PC; the rest as Junction saw it.');
}
function streaksCard(s) {
  if (!playStats) return cardHtml(s, 'Streaks', notYet());
  const days = playedDays(), today = new Date();
  // Now: the days in a row up to today, or up to yesterday when you haven't played yet today.
  let now = 0;
  const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days.has(dayKey(today)) ? 0 : 1));
  while (days.has(dayKey(at))) { now++; at.setDate(at.getDate() - 1); }
  const best = playStats.year?.streak, y = today.getFullYear();
  const end = best && new Date(`${best.start}T12:00`); if (end) end.setDate(end.getDate() + best.days - 1);
  const thisYear = [...days].filter(d => d.startsWith(`${y}-`)).length, games = (best?.games || []).map(findGame).filter(t => t && !isHidden(t));
  return cardHtml(s, 'Streaks', `
    <div class="lt-sums"><div><b>${now} ${now === 1 ? 'day' : 'days'}</b><span>${now ? 'in a row now' : 'no streak right now'}</span></div>
      ${best ? `<div><b>${best.days} ${best.days === 1 ? 'day' : 'days'}</b><span>longest in ${y}: ${esc(fmtDay(best.start))} to ${esc(fmtDay(dayKey(end)))}</span></div>` : ''}</div>
    ${games.length ? `<p class="st-say">That streak was ${esc(games.slice(0, 2).map(t => t.name).join(' and '))}${games.length > 2 ? ` and ${games.length - 2} more` : ''}.</p>` : ''}
    <p class="st-say">You played on <b>${thisYear}</b> ${thisYear === 1 ? 'day' : 'days'} this year.</p>`, '', 'Counted on this PC, from Steam’s logs and what Junction saw.');
}
function sessionsCard(s) {
  const period = cardOpt(s, 'period'), runs = runsIn(period);
  if (!runs) return cardHtml(s, 'Sessions', notYet());
  if (!runs.length) return cardHtml(s, 'Sessions', '<p class="note">No sessions in this time.</p>', PERIODS[period]);
  const lens = runs.map(([t, a, b]) => [t, (b - a) / 60, a]), total = lens.reduce((n, [, m]) => n + m, 0);
  const longest = lens.reduce((x, y) => (y[1] > x[1] ? y : x)), perGame = new Map();
  for (const [t] of lens) perGame.set(t, (perGame.get(t) || 0) + 1);
  const most = [...perGame].sort((a, b) => b[1] - a[1]).slice(0, 3);
  return cardHtml(s, 'Sessions', `
    <div class="lt-sums"><div><b>${runs.length.toLocaleString('en-GB')}</b><span>sessions</span></div><div><b>${esc(hours(total / runs.length) || '0 min')}</b><span>on average</span></div></div>
    <p class="st-say">Longest: <b>${esc(hours(longest[1]))}</b> of ${esc(longest[0].name)}, on ${esc(fmtDay(dayKey(new Date(longest[2] * 1000))))}.</p>
    <div class="bars plain">${most.map(([t, n]) => `<button data-open="${esc(t.id)}" class="bar-row" style="${lineVar(t.launcher)}"><span class="bl">${esc(t.name)}</span><span class="bv">${n} ${n === 1 ? 'session' : 'sessions'}</span></button>`).join('')}</div>`, PERIODS[period], 'Steam from its logs on this PC; the rest as Junction saw them start and stop.');
}
function almostCard(s) {
  const list = titles.filter(t => !isHidden(t)).map(t => [t, achievementsOf(t, true)[0]?.[1]])
    .filter(([, a]) => a && a[1] >= 5 && a[0] < a[1] && a[0] / a[1] >= .5)
    .sort((x, y) => y[1][0] / y[1][1] - x[1][0] / x[1][1] || (x[1][1] - x[1][0]) - (y[1][1] - y[1][0]));
  const body = !list.length ? '<p class="note">No game is past halfway without being done. Nice.</p>'
    : statBars(list.slice(0, cardOpt(s, 'top')).map(([t, [d, n]]) => ({ label: t.name, sub: `${n - d} to go`, v: d / n * 100, id: t.id, c: lineVar(t.launcher) })), v => `${Math.floor(v)}%`);
  return cardHtml(s, 'Almost there', body);
}
function yoyCard(s) {
  const y = new Date().getFullYear(), play = playDays(), sums = year => Array.from({ length: 12 }, (_, i) => monthPlay(year, i, play).minutes);
  if (!playStats?.years) return cardHtml(s, 'This year vs last year', notYet());
  const a = sums(y), b = sums(y - 1), max = Math.max(...a, ...b, 60), upTo = new Date().getMonth();
  // This month has only just so many days yet: last year's counts for the same part of it. Not in the year's first two weeks.
  const now = new Date(), part = now.getDate() / new Date(y, upTo + 1, 0).getDate();
  const sum = arr => arr.slice(0, upTo + 1).reduce((n, v) => n + v, 0), soFar = sum(a), then = sum(b) - b[upTo] * (1 - part);
  const change = then >= 60 && dayOfYear() > 14 ? Math.round((soFar - then) / then * 100) : null;
  return cardHtml(s, 'This year vs last year', `
    <p class="st-say"><b>${esc(hours(soFar) || '0 h')}</b> so far in ${y}${change !== null ? `, <em class="${change >= 0 ? 'up' : 'down'}">${change >= 0 ? '+' : ''}${change}%</em> on the same part of ${y - 1} (about ${esc(hours(then))})` : ''}.</p>
    <div class="yoy-cols">${a.map((v, i) => `<span class="${i > upTo ? 'later' : ''}" title="${esc(`${MONTHS[i]}: ${hours(v) || '0 h'} in ${y}, ${hours(b[i]) || '0 h'} in ${y - 1}`)}"><span><i class="ly" style="--h:${(b[i] / max * 100).toFixed(1)}%"></i><i style="--h:${(v / max * 100).toFixed(1)}%"></i></span><small>${MONTHS[i].slice(0, 1)}</small></span>`).join('')}</div>
    <div class="gm-key"><small><i class="yoy-now"></i>${y}</small><small><i class="yoy-last"></i>${y - 1}</small></div>`, '', 'From Steam Replay, Steam’s logs and what Junction timed.');
}
function achMonthsCard(s) {
  const y = new Date().getFullYear() - (cardOpt(s, 'year') === 'last' ? 1 : 0);
  if (!host.inApp) return cardHtml(s, 'Achievements over time', notYet(), String(y));
  // The year recap's count (asked again after ten minutes): the card fills in when it's here, and keeps the last
  // count while a newer one is on its way.
  const asked = askYearReview(y);
  if (achSeen[y]?.asked !== asked) {
    achSeen[y] = { asked, v: achSeen[y]?.v };
    asked.then(r => {
      if (achSeen[y]?.asked !== asked) return;
      achSeen[y].v = (r?.noAnswer ? null : r) || achSeen[y].v || null;
      if (r && state.view.name === 'stats') redrawWhenFree($('#main').scrollTop);  // (not after a failed count: drawing again would ask again)
    });
  }
  const v = shownReview(achSeen[y].v);
  if (v === undefined) return cardHtml(s, 'Achievements over time', notYet(), String(y));
  if (v === null) return cardHtml(s, 'Achievements over time', '<p class="note">Junction couldn’t count your achievements just now.</p>', String(y));
  if (!v.unlocked) return cardHtml(s, 'Achievements over time', '<p class="note">Nothing unlocked that year.</p>', String(y));
  const max = Math.max(...v.months, 1), best = v.months.indexOf(Math.max(...v.months));
  return cardHtml(s, 'Achievements over time', `
    <p class="st-say"><b>${v.unlocked.toLocaleString('en-GB')}</b> unlocked, most in <b>${MONTHS[best]}</b> (${v.months[best]}).</p>
    <div class="wk-cols months">${v.months.map((m, i) => `<span class="${i === best ? 'best' : ''}" title="${esc(`${MONTHS[i]}: ${m}`)}"><i style="--h:${(m / max * 100).toFixed(1)}%"></i><small>${MONTHS[i].slice(0, 1)}</small></span>`).join('')}</div>
    ${v.rarest?.length ? `<div class="bars plain">${v.rarest.slice(0, 3).map(u => `<div class="bar-row"><span class="bl">${esc(u.name)}<small>${esc(findGame(u.game)?.name || '')}</small></span><span class="bv">${u.pct < 10 ? (+u.pct).toFixed(1) : Math.round(u.pct)}% have it</span></div>`).join('')}</div>` : ''}`, String(y));
}
const achSeen = {};
function releaseCard(s) {
  const metric = cardOpt(s, 'metric'), y = new Date().getFullYear(), per = {};
  const bucket = yr => (yr > y - 10 ? String(yr) : yr >= 2010 ? '2010s' : yr >= 2000 ? '2000s' : 'Older');
  for (const t of titles) {
    if (isHidden(t) || !t.released || (metric === 'hours' && !t.playtimeMinutes)) continue;
    const yr = new Date(t.released).getFullYear();
    if (yr > 1970) per[bucket(yr)] = (per[bucket(yr)] || 0) + (metric === 'hours' ? t.playtimeMinutes : 1);
  }
  const order = ['Older', '2000s', '2010s', ...Array.from({ length: 10 }, (_, i) => String(y - 9 + i))].filter(k => per[k]);
  if (!order.length) return cardHtml(s, 'Games by release year', '<p class="note">No release dates known yet.</p>');
  const top = order.reduce((a, b) => (per[b] > per[a] ? b : a)), max = Math.max(...order.map(k => per[k]));
  return cardHtml(s, 'Games by release year', `
    <p class="st-say">${metric === 'hours' ? 'Most of your hours went to games from' : 'Most of your games came out in'} <b>${esc(top)}</b>.</p>
    <div class="wk-cols rel">${order.map(k => `<span class="${k === top ? 'best' : ''}" title="${esc(`${k}: ${metric === 'hours' ? hours(per[k]) : `${per[k]} games`}`)}"><i style="--h:${(per[k] / max * 100).toFixed(1)}%"></i><small>${k.length === 4 ? `’${k.slice(2)}` : k}</small></span>`).join('')}</div>`,
    metric === 'hours' ? 'By hours' : 'By games');
}
function diskCard(s) {
  const per = {};
  for (const t of titles) if (!isHidden(t)) for (const c of t.copies) if (isInstalled(c) && c.sizeBytes) per[c.launcher] = (per[c.launcher] || 0) + c.sizeBytes;
  const rows = Object.entries(per).sort((a, b) => b[1] - a[1]), total = rows.reduce((n, [, v]) => n + v, 0);
  return cardHtml(s, 'Disk space per launcher', rows.length ? statBars(rows.map(([l, v]) => ({ label: lib.launchers[l] || l, v, c: lineVar(l) })), size)
    : '<p class="note">No sizes known for your installed games.</p>', total ? size(total) : '');
}
// How full the drives are, from Windows: asked when the card shows, again after a minute or when the library changed.
const drives = { at: 0, scan: 0, v: null };
function askDrives() {
  if (!host.inApp || (Date.now() - drives.at < 60e3 && drives.scan === lib.scannedAt)) return;
  Object.assign(drives, { at: Date.now(), scan: lib.scannedAt });
  host.drives().then(v => {
    if (!v || JSON.stringify(v) === JSON.stringify(drives.v)) return;
    drives.v = v;
    if (state.view.name === 'stats') redrawWhenFree($('#main').scrollTop);
  }).catch(() => {});
}
const space = b => (b >= 1000 * 2 ** 30 ? `${(b / 2 ** 40).toFixed(1)} TB` : b >= 2 ** 30 ? `${Math.round(b / 2 ** 30)} GB` : size(b));
function drivesCard(s) {
  askDrives();
  const per = {}, seen = new Set();
  for (const t of titles) for (const c of t.copies) {
    const dir = (c.installDir || '').toLowerCase(), d = dir.slice(0, 1).toUpperCase();
    if (!isInstalled(c) || !c.sizeBytes || !/^[a-z]:/.test(dir) || seen.has(dir)) continue;
    seen.add(dir);  // two launchers can list the same folder
    const p = per[d] ??= { bytes: 0, games: new Map() };
    p.bytes += c.sizeBytes;
    if (!isHidden(t)) p.games.set(t, (p.games.get(t) || 0) + c.sizeBytes);
  }
  const letters = Object.keys(per).sort();
  if (!letters.length) return cardHtml(s, 'Disk space per drive', '<p class="note">No sizes known for your installed games.</p>');
  const body = letters.map(d => {
    const p = per[d], v = drives.v?.[d], list = [...p.games].sort((a, b) => b[1] - a[1]), top = list.slice(0, cardOpt(s, 'top')), max = top[0]?.[1] || 1;
    // Windows' own numbers and the games' folders are measured apart, so keep the parts within the whole.
    const other = v ? Math.max(0, v.total - v.free - p.bytes) : 0, low = v && v.free < v.total * .1;
    return `<div class="drive">
      <h3>${esc(v?.name ? `${v.name} (${d}:)` : `Drive ${d}:`)}${v ? `<span class="${low ? 'low' : ''}">${space(v.free)} free of ${space(v.total)}</span>` : ''}</h3>
      ${v ? `<div class="dv-split" role="img" aria-label="${esc(`Games ${space(p.bytes)}, everything else ${space(other)}, free ${space(v.free)}`)}">
        <i class="dv-games" style="flex-grow:${p.bytes}"></i><i class="dv-other" style="flex-grow:${other}"></i><i class="dv-free" style="flex-grow:${v.free}"></i></div>` : ''}
      <div class="gm-key dv-key"><small><i class="dv-games"></i>Games ${space(p.bytes)}</small>${v ? `<small><i class="dv-other"></i>Everything else ${space(other)}</small><small><i class="dv-free"></i>Free ${space(v.free)}</small>` : ''}</div>
      <div class="bars">${top.map(([t, b]) => `<div class="dv-row">
        <button data-open="${esc(t.id)}" class="bar-row" style="${lineVar(t.launcher)}"><span class="bl">${esc(t.name)}</span><span class="bt"><i style="width:${(b / max * 100).toFixed(1)}%"></i></span><span class="bv">${esc(size(b))}</span></button>
        ${uninstallable(t).length ? `<button class="icon-btn" data-uninstall="${esc(t.id)}" aria-label="Uninstall ${esc(t.name)}" title="Uninstall">${ICON.trash}</button>` : '<span></span>'}</div>`).join('')}</div>
      ${list.length > top.length ? `<p class="note">And ${list.length - top.length} smaller ${list.length - top.length === 1 ? 'game' : 'games'}.</p>` : ''}
    </div>`;
  }).join('');
  return cardHtml(s, 'Disk space per drive', body, '', 'Junction measures your games’ folders once a day. The launcher uninstalls a game; Junction asks you first.');
}
function wishlistCard(s) {
  if (!store) return cardHtml(s, 'Wishlist', `<p class="note">Open the Store once and your wishlist’s prices show here.</p>`);
  const items = wishlistIds().map(id => store.games[id]), deals = items.map(sg => [sg, bestDeal(sg)]);
  if (!items.length) return cardHtml(s, 'Wishlist', '<p class="note">Your wishlist is empty. Star games in the Store and they show up here.</p>');
  const sale = deals.filter(([, d]) => d?.cut > 0), low = sale.filter(([sg, d]) => isLow(sg, d)).length;
  const now = deals.reduce((n, [, d]) => n + (d?.price || 0), 0), full = deals.reduce((n, [, d]) => n + (d?.regular ?? d?.price ?? 0), 0);
  const best = sale.sort((a, b) => b[1].cut - a[1].cut).slice(0, 3);
  return cardHtml(s, 'Wishlist', `
    <div class="lt-sums"><div><b>${items.length}</b><span>${items.length === 1 ? 'game' : 'games'}, ${sale.length} on sale${low ? `, ${low} at their lowest` : ''}</span></div>
      <div><b>${esc(money(now, store.currency, true))}</b><span>for all of them now${full > now + 1 ? `, ${esc(money(full, store.currency, true))} usually` : ''}</span></div></div>
    ${best.length ? `<div class="bars plain">${best.map(([sg, d]) => `<button data-price="${esc(sg.id)}" class="bar-row"><span class="bl">${esc(sg.title)}</span><span class="bv">-${d.cut}% · ${esc(money(d.price, store.currency))}</span></button>`).join('')}</div>` : ''}`);
}
function controllerCard(s) {
  const y = new Date().getFullYear() - (cardOpt(s, 'year') === 'last' ? 1 : 0), r = playStats?.years?.[y]?.replay;
  if (!playStats) return cardHtml(s, 'Controller or keyboard', notYet(), String(y));
  if (!r) return cardHtml(s, 'Controller or keyboard', '<p class="note">Steam Replay has nothing for this year, or no Steam account has a key.</p>', String(y));
  const games = (r.controllerGames || []).map(findGame).filter(t => t && !isHidden(t));
  return cardHtml(s, 'Controller or keyboard', `
    <div class="ctl-split"><i style="flex: ${r.controller || .01} 1 0"></i><i style="flex: ${Math.max(.01, 100 - r.controller)} 1 0"></i></div>
    <div class="lt-sums"><div><b>${Math.round(r.controller)}%</b><span>with a controller</span></div><div><b>${Math.round(100 - r.controller)}%</b><span>with mouse and keyboard</span></div></div>
    ${r.deck ? `<p class="st-say">${Math.round(r.deck)}% on a Steam Deck.</p>` : ''}
    ${games.length ? `<p class="st-say">With a controller, mostly ${esc(games.slice(0, 3).map(t => t.name).join(', '))}.</p>` : ''}`, String(y), `Steam games only, from Steam Replay: ${r.sessions.toLocaleString('en-GB')} sessions in ${y}.`);
}

// ---------- Edit Stats: switch cards on and off, move them, and change their choices ----------
function editStatsDialog(focusSel) {
  arrangeDialog({
    title: 'Edit Stats', hint: 'Choose the cards Stats shows. Some have a choice, such as the time they cover. Once you move a card, the page follows your order, without the headings.',
    layout: statLayout, item: cardById, save: l => { saveLayout(l); render(); },
    reset: () => { prefs.statsCards = null; savePrefs(); render(); toast('Stats shows the cards it started with again.'); },
    again: editStatsDialog,
  }, focusSel);
}
// A list to switch on and off and put in order: Stats' cards, and the Store's and Home's sections. `o.item(id)` is {name, about,
// opts, pinned (always first, so it has no arrows)}; `o.again` opens the dialog again with the selection on focusSel.
function arrangeDialog(o, focusSel) {
  const layout = o.layout(), first = layout.findIndex(s => !o.item(s.id).pinned);
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog edit-stats" role="dialog" aria-modal="true" aria-labelledby="es-title">
        <h2 id="es-title">${esc(o.title)}</h2>
        <p class="hint">${esc(o.hint)}</p>
        <ol class="es-list">${layout.map((s, i) => {
          const c = o.item(s.id);
          return `<li class="${s.on ? '' : 'off'}">
            <button class="es-switch" role="switch" aria-checked="${!!s.on}" data-es-on="${esc(s.id)}"><span class="pm-switch" aria-hidden="true"></span><span><b>${esc(c.name)}</b>${c.about ? `<small>${esc(c.about)}</small>` : ''}</span></button>
            <span class="es-opts">${Object.keys(c.opts || {}).map(k => `<button class="pill small" data-es-opt="${s.id}:${k}" aria-label="${esc(`${c.name}: ${OPT_LABELS[k](cardOpt(s, k))}. Press to change.`)}">${esc(OPT_LABELS[k](cardOpt(s, k)))}</button>`).join('')}</span>
            <span class="es-move">${c.pinned ? '' : `<button class="icon-btn" data-es-up="${esc(s.id)}" aria-label="Move ${esc(c.name)} up"${i === first ? ' disabled' : ''}>${ICON.back}</button><button class="icon-btn" data-es-down="${esc(s.id)}" aria-label="Move ${esc(c.name)} down"${i === layout.length - 1 ? ' disabled' : ''}>${ICON.chevron}</button>`}</span>
          </li>`;
        }).join('')}</ol>
        <div class="row-btns">
          ${o.extra ? `<button class="btn" id="es-extra">${esc(o.extra.label)}</button>` : ''}
          <button class="btn" id="es-reset">Back to how it was</button>
          <button class="btn primary" id="es-done">Done</button>
        </div>
      </div>
    </div>`;
  closeOnScrim();
  $('#es-done').onclick = () => closeLayer();
  // The dialog is drawn again in the same layer as the toast, so the toast is put back on top of it.
  $('#es-reset').onclick = () => { o.reset(); const said = $('#layer .toast'); o.again('#es-reset'); if (said) $('#layer').append(said); };
  if (o.extra) $('#es-extra').onclick = () => o.extra.run();
  // Arrow keys move over the switches, choices and arrows, as a controller does.
  $('.edit-stats').onkeydown = e => {
    const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
    if (dir) { e.preventDefault(); moveWithin($('.edit-stats'), dir); }
  };
  $('.edit-stats').onclick = e => {
    const b = e.target.closest('[data-es-on], [data-es-opt], [data-es-up], [data-es-down]');
    if (!b || b.disabled) return;
    const list = o.layout();
    let sel;
    if (b.dataset.esOn) {
      const s = list.find(x => x.id === b.dataset.esOn);
      s.on = !s.on;
      sel = `[data-es-on="${CSS.escape(s.id)}"]`;
    } else if (b.dataset.esOpt) {
      const [id, key] = b.dataset.esOpt.split(':'), s = list.find(x => x.id === id), vals = o.item(id).opts[key];
      s[key] = vals[(vals.indexOf(cardOpt(s, key)) + 1) % vals.length];
      sel = `[data-es-opt="${id}:${key}"]`;
    } else {
      const id = b.dataset.esUp || b.dataset.esDown, i = list.findIndex(x => x.id === id), j = i + (b.dataset.esUp ? -1 : 1);
      [list[i], list[j]] = [list[j], list[i]];
      sel = `[data-es-${b.dataset.esUp ? 'up' : 'down'}="${CSS.escape(id)}"]`;
      // At the top or the bottom, the other arrow keeps the selection.
      if ((b.dataset.esUp && j === first) || (b.dataset.esDown && j === list.length - 1)) sel = `[data-es-${b.dataset.esUp ? 'down' : 'up'}="${CSS.escape(id)}"]`;
    }
    o.save(list);
    const scroll = $('.es-list')?.scrollTop;
    o.again(sel);
    if (scroll != null) $('.es-list').scrollTop = scroll;
  };
  ((focusSel && $(focusSel)) || $('.es-list button'))?.focus({ preventScroll: !!focusSel });
}
