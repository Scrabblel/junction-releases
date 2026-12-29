// ---------- your year in games: a few pages to step through, ending on a card you can save as a picture ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// The app's count of a year (a promise), kept for ten minutes so what you unlock meanwhile shows up too. An answer
// that didn't come isn't kept: the next look asks again.
const yearReviews = {};
function askYearReview(year) {
  const kept = yearReviews[year];
  if (kept && Date.now() - kept.at < 10 * 60e3) return kept.promise;
  // No launcher answered: that's no answer, not "nothing unlocked".
  const promise = host.inApp ? host.yearReview(year).then(v => (v ? { ...v, noAnswer: v.looked > 0 && !v.answered } : null)).catch(() => null) : Promise.resolve(null);
  yearReviews[year] = { at: Date.now(), promise };
  promise.then(v => { if (v && v.answered < v.looked && yearReviews[year]) yearReviews[year].at -= 9 * 60e3; });  // some didn't: again in a minute
  promise.then(v => { if (!v && yearReviews[year]?.promise === promise) delete yearReviews[year]; });
  return promise;
}
// The year's achievements without the games you hide (or that have left the library).
function shownReview(v) {
  if (!v) return v;
  const shown = id => { const t = findGame(id); return !!t && !isHidden(t); };
  const only = o => Object.fromEntries(Object.entries(o || {}).filter(([id]) => shown(id))), games = only(v.games), months = Array(12).fill(0);
  for (const m of Object.values(only(v.byMonth))) m.forEach((n, i) => { months[i] += n; });
  return { ...v, games, months, unlocked: months.reduce((a, b) => a + b, 0), rarest: (v.rarest || []).filter(u => shown(u.game)).slice(0, 5),
    perfect: (v.perfect || []).filter(p => shown(p.game)), first: (v.firsts || []).find(u => shown(u.game)) || null };
}
// The games played in a year: the ones last played in it, and (once the app has counted) the ones with hours or
// unlocks in it. In January last year's recap needs both: a game played then may have been played again since.
function recapPlayed(year, review) {
  const from = new Date(year, 0, 1) / 1000, to = new Date(year + 1, 0, 1) / 1000;
  const counted = new Set([...Object.keys(review?.hours?.games || {}), ...Object.keys(review?.games || {})].map(id => findGame(id)?.id));
  return titles.filter(t => !isHidden(t) && ((t.lastPlayed >= from && t.lastPlayed < to) || counted.has(t.id)));
}
const recapTop = played => sorted(played.filter(t => t.playtimeMinutes), 'played').slice(0, 5);
function yearRecap(year = recapYear()) {
  closeMenu();
  const played = recapPlayed(year);
  const r = { year, played, top: recapTop(played), review: null, page: 0, pending: host.inApp };
  const asked = askYearReview(year);
  $('#layer').innerHTML = `
    <div class="scrim recap-scrim" id="scrim">
      <div class="recap" role="dialog" aria-modal="true" aria-labelledby="recap-title">
        <div class="recap-page" id="recap-page"></div>
        <div class="recap-nav">
          <button class="pill" id="recap-prev">${ICON.back} Back</button>
          <span class="recap-dots" id="recap-dots" aria-hidden="true"></span>
          <button class="pill primary" id="recap-next">Next</button>
        </div>
      </div>
    </div>`;
  closeOnScrim();
  const pages = () => recapPages(r);
  const show = (n, dir = 1) => {
    const list = pages();
    r.page = Math.max(0, Math.min(list.length - 1, n));
    const el = $('#recap-page');
    el.innerHTML = list[r.page]();
    el.dataset.page = r.page;
    if (!lessMotion()) el.animate([{ opacity: 0, translate: `${dir * 40}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 420, easing: 'cubic-bezier(.2, .7, .2, 1)' });
    $('#recap-dots').innerHTML = list.map((_, i) => `<i${i === r.page ? ' class="on"' : ''}></i>`).join('');
    $('#recap-prev').disabled = r.page === 0;
    const last = r.page === list.length - 1;
    $('#recap-next').innerHTML = last ? 'Done' : 'Next';
    countUp('#recap-page');
    $('#recap-save')?.addEventListener('click', () => saveRecap(r));
  };
  $('#recap-prev').onclick = () => show(r.page - 1, -1);
  $('#recap-next').onclick = () => r.page === pages().length - 1 ? closeLayer() : show(r.page + 1);
  $('.recap').addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' && !e.target.matches('input')) { e.preventDefault(); $('#recap-next').click(); $('#recap-next')?.focus(); }
    if (e.key === 'ArrowLeft' && !e.target.matches('input')) { e.preventDefault(); if (r.page) show(r.page - 1, -1); ($('#recap-prev:not(:disabled)') || $('#recap-next')).focus(); }
  });
  show(0);
  $('#recap-next').focus();
  // The achievements come from the launchers, which takes a moment: their pages join in when they're here.
  asked.then(review => {
    if (!$('.recap')) return;
    r.review = shownReview(review);
    r.played = recapPlayed(year, r.review);
    r.top = recapTop(r.played);
    r.pending = false;
    show(r.page, 0);
    $('#recap-next').focus();
  });
}
const recapCovers = (list, n) => list.slice(0, n).map((t, i) => `<span class="rc-cover" style="--i:${i}">${coverArt(t)}</span>`).join('');
// A page's backdrop: a game's wide art, faded into the page.
const recapArt = t => { const a = t?.art || {}; return a.hero || a.header ? `<img class="rp-art" src="${esc(a.hero || a.header)}" alt="">` : ''; };
const recapDate = d => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const andMore = (names, n = 3) => names.length <= n ? names.join(names.length === 2 ? ' and ' : ', ').replace(/, ([^,]*)$/, ' and $1')
  : `${names.slice(0, n).join(', ')} and ${names.length - n} more`;
function recapPages(r) {
  const v = r.review, pages = [], n = r.played.length;
  const h = recapHours(r);
  // Most played first (this year's hours when known), so the covers that show are the ones that mattered.
  const ranked = h ? [...h.all.map(([t]) => t), ...r.played.filter(t => !h.per.has(t))] : sorted(r.played, 'played');
  pages.push(() => `
    <div class="rp rp-intro">
      <div class="rc-wall">${recapCovers(ranked, 18)}</div>
      <p class="rp-kicker">Junction</p>
      <h2 id="recap-title"><b>${r.year}</b> in games</h2>
      <p class="rp-sub">${n ? 'What you played, what you unlocked, and what stood out.' : `No games played in ${r.year}${r.year === new Date().getFullYear() ? ' yet' : ''}.`}</p>
    </div>`);
  if (!n) return pages;
  const lines = recapLaunchers(r, h), byGames = [...lines].sort((a, b) => b.games - a.games);
  const fresh = h?.fresh || [];
  pages.push(() => `
    <div class="rp rp-split">
      <div class="rp-text">
        <p class="rp-kicker">Your ${r.year}</p>
        <h2>You played <b data-to="${n}" data-suffix="">0</b> ${n === 1 ? 'game' : 'games'}</h2>
        <p class="rp-sub">${fresh.length ? `<b>${fresh.length}</b> of them ${fresh.length === 1 ? 'was' : 'were'} new to you. ` : ''}${byGames.length > 1 ? `On ${esc(andMore(byGames.map(l => l.name)))}.` : byGames.length ? `All on ${esc(byGames[0].name)}.` : ''}</p>
      </div>
      <div class="rc-mosaic">${recapCovers(ranked, 15)}</div>
    </div>`);
  if (h) {
    const best = h.months.indexOf(Math.max(...h.months)), max = Math.max(...h.months, 1);
    const days = h.total / 24, perDay = h.minutes / (r.year === new Date().getFullYear() ? Math.max(1, dayOfYear()) : 365);
    const monthTop = h.monthTop(best);
    pages.push(() => `
      <div class="rp">
        ${recapArt(monthTop && monthTop !== h.top[0][0] ? monthTop : h.top[1]?.[0])}
        <p class="rp-kicker">Time played</p>
        <h2>You played <b data-to="${h.total}" data-suffix=" h">0 h</b></h2>
        <p class="rp-sub">${days >= 1.5 ? `That’s ${Math.round(days)} full days, or ${esc(hours(perDay) || 'a few minutes')} a day on average.` : `That’s ${esc(hours(perDay) || 'a few minutes')} a day on average.`}</p>
        <div class="rc-months">${h.months.map((m, i) => `<span style="--h:${(m / max * 100).toFixed(1)}%; --i:${i}"${i === best ? ' class="best"' : ''} title="${MONTHS[i]}: ${esc(hours(m) || 'nothing')}">${i === best ? `<em>${esc(hours(m))}</em>` : ''}<i></i><small>${MONTHS[i].slice(0, 3)}</small></span>`).join('')}</div>
        <p class="rp-sub"><b>${MONTHS[best]}</b> was your biggest month${monthTop ? `, mostly ${esc(monthTop.name)}` : ''}.</p>
      </div>`);
    const [first, ...rest] = h.top, topMax = h.top[0]?.[1] || 1;
    pages.push(() => `
      <div class="rp rp-split rp-top">
        ${recapArt(first[0])}
        <div class="rp-text">
          <p class="rp-kicker">Your most played</p>
          <div class="rc-first" style="${lineVar(first[0].launcher)}"><span class="rc-cover">${coverArt(first[0])}</span>
            <span><span class="rc-n">1</span><b>${esc(first[0].name)}</b><small><b data-to="${Math.round(first[1] / 60)}" data-suffix=" h">0 h</b> · ${Math.round(first[1] / h.minutes * 100)}% of your year</small></span></div>
        </div>
        <div>
          <ol class="rc-top" start="2">${rest.map(([t, m], i) => `<li style="--i:${i}; ${lineVar(t.launcher)}; --w:${(m / topMax * 100).toFixed(1)}%"><span class="rc-n">${i + 2}</span><span class="rc-cover">${coverArt(t)}</span>
            <span class="rc-name"><b>${esc(t.name)}</b><small>${esc(hours(m))}</small><i class="rc-bar"></i></span></li>`).join('')}</ol>
          <p class="rp-note">${esc(h.note)}</p>
        </div>
      </div>`);
    const genres = h.genres;
    if (genres.length > 1) {
      const gMax = genres[0][1];
      pages.push(() => `
        <div class="rp rp-split">
          <div class="rp-text">
            <p class="rp-kicker">Your genre</p>
            <h2><b>${esc(genres[0][0])}</b></h2>
            <p class="rp-sub">${Math.round(genres[0][1] / h.minutes * 100)}% of your hours went to ${esc(genres[0][0])} games${h.genreTop(genres[0][0]) ? `, most of all ${esc(h.genreTop(genres[0][0]).name)}` : ''}. After that: ${esc(andMore(genres.slice(1, 3).map(g => g[0]), 2))}.</p>
          </div>
          <ul class="rc-bars">${genres.slice(0, 6).map(([g, m], i) => `<li style="--i:${i}; --w:${(m / gMax * 100).toFixed(1)}%"><span>${esc(g)}</span><i></i><small>${esc(hours(m))}</small></li>`).join('')}</ul>
        </div>`);
    }
    const found = fresh.map(id => [findGame(id), h.games[id] || 0]).filter(([t]) => t && !isHidden(t)).sort((a, b) => b[1] - a[1]);
    if (found.length) pages.push(() => `
      <div class="rp rp-split">
        ${recapArt(found[0][0])}
        <div class="rp-text">
          <p class="rp-kicker">New to you</p>
          <h2><b data-to="${found.length}" data-suffix="">0</b> new ${found.length === 1 ? 'game' : 'games'}</h2>
          <p class="rp-sub">Your best find: <b>${esc(found[0][0].name)}</b>, with ${esc(hours(found[0][1]))} in ${r.year}.</p>
        </div>
        <div class="rc-mosaic${found.length < 5 ? ' few' : ''}">${recapCovers(found.map(f => f[0]), 10)}</div>
      </div>`);
    const s = h.streak;
    if (s) {
      const games = s.games.map(findGame).filter(t => t && !isHidden(t));
      const end = new Date(`${s.start}T12:00`); end.setDate(end.getDate() + s.days - 1);
      pages.push(() => `
        <div class="rp">
          ${recapArt(games[0])}
          <p class="rp-kicker">Your longest streak</p>
          <h2><b data-to="${s.days}" data-suffix=" days">0 days</b> in a row</h2>
          <div class="rc-streak">${Array.from({ length: Math.min(s.days, 42) }, (_, i) => `<i style="--i:${i}"></i>`).join('')}${s.days > 42 ? '<small>…</small>' : ''}</div>
          <p class="rp-sub">From ${esc(recapDate(s.start))} to ${esc(recapDate(dayKey(end)))}${games.length ? `, playing ${esc(andMore(games.map(t => t.name), 2))}` : ''}.</p>
          ${games.length ? `<div class="rc-row small">${recapCovers(games, 6)}</div>` : ''}
        </div>`);
    }
  } else if (r.top.length && !r.pending) pages.push(() => `
    <div class="rp">
      <p class="rp-kicker">The ones you keep coming back to</p>
      <h2>Your most played</h2>
      <ol class="rc-top">${r.top.map((t, i) => `<li style="--i:${i}; ${lineVar(t.launcher)}"><span class="rc-n">${i + 1}</span><span class="rc-cover">${coverArt(t)}</span>
        <span class="rc-name"><b>${esc(t.name)}</b><small>${esc(hours(t.playtimeMinutes))} in all</small></span></li>`).join('')}</ol>
      <p class="rp-note">Launchers count hours over all years, not per year: these are the games you played in ${r.year} with the most hours.</p>
    </div>`);
  if (lines.length > 1) {
    const lMax = lines[0].value, l0 = lines[0];
    pages.push(() => `
      <div class="rp rp-split">
        <div class="rp-text">
          <p class="rp-kicker">Where you played</p>
          <h2><b>${esc(l0.name)}</b> ${lines.byHours ? `had ${Math.round(l0.minutes / h.minutes * 100)}% of your hours` : `had ${l0.games} of your ${n} games`}</h2>
          <p class="rp-sub">${lines.length} launchers, one library.</p>
        </div>
        <ul class="rc-bars">${lines.map((l, i) => `<li style="--i:${i}; --w:${(l.value / lMax * 100).toFixed(1)}%; ${lineVar(l.id)}"><span>${esc(l.name)}</span><i></i><small>${l.games} ${l.games === 1 ? 'game' : 'games'}${l.minutes >= 1 ? ` · ${esc(hours(l.minutes))}` : ''}</small></li>`).join('')}</ul>
      </div>`);
  }
  if (r.pending) pages.push(() => `
    <div class="rp">
      <p class="rp-kicker">Achievements</p>
      <h2>Counting what you played and unlocked…</h2>
      <p class="rp-sub">Junction is asking the launchers. This takes a few seconds the first time.</p>
    </div>`);
  if (v?.noAnswer) pages.push(() => `
    <div class="rp">
      <p class="rp-kicker">Achievements</p>
      <h2>Your achievements aren’t coming in right now</h2>
      <p class="rp-sub">The launchers didn’t answer. Open your year again in a while to see them.</p>
    </div>`);
  if (v?.unlocked) {
    const best = v.months.indexOf(Math.max(...v.months)), max = Math.max(...v.months, 1);
    const most = Object.entries(v.games || {}).map(([id, c]) => [findGame(id), c]).filter(([t]) => t && !isHidden(t)).sort((a, b) => b[1] - a[1])[0];
    const inGames = Object.keys(v.games || {}).length;
    pages.push(() => `
      <div class="rp">
        ${recapArt(most?.[0])}
        <p class="rp-kicker">Achievements</p>
        <h2>You unlocked <b data-to="${v.unlocked}" data-suffix="">0</b></h2>
        <p class="rp-sub">In ${inGames} ${inGames === 1 ? 'game' : 'games'}${most ? `, most of all ${esc(most[0].name)} (${most[1]})` : ''}.</p>
        <div class="rc-months">${v.months.map((m, i) => `<span style="--h:${(m / max * 100).toFixed(1)}%; --i:${i}"${i === best ? ' class="best"' : ''} title="${MONTHS[i]}: ${m}">${i === best ? `<em>${m}</em>` : ''}<i></i><small>${MONTHS[i].slice(0, 3)}</small></span>`).join('')}</div>
        <p class="rp-sub"><b>${MONTHS[best]}</b> was your busiest month.${v.first ? ` The first of the year: ${esc(v.first.name)} in ${esc(findGame(v.first.game)?.name || '')}.` : ''}</p>
      </div>`);
  }
  const rare = v?.rarest?.[0];
  if (rare) pages.push(() => `
    <div class="rp rp-split">
      ${recapArt(findGame(rare.game))}
      <div class="rp-text">
        <p class="rp-kicker">Your rarest unlock</p>
        <h2>Only <b>${rare.pct}%</b> of players have it</h2>
        ${v.rarest.length > 1 ? `<ul class="rc-also">${v.rarest.slice(1, 4).map(u => `<li><b>${esc(u.name)}</b> <small>${esc(findGame(u.game)?.name || '')} · ${u.pct}%</small></li>`).join('')}</ul>` : ''}
      </div>
      <div class="rc-rare">${rare.icon ? `<img src="${esc(rare.icon)}" alt="">` : ''}<b>${esc(rare.name)}</b><small>${esc(findGame(rare.game)?.name || '')}</small>${rare.desc ? `<p>${esc(rare.desc)}</p>` : ''}</div>
    </div>`);
  const perfect = (v?.perfect || []).map(p => findGame(p.game)).filter(t => t && !isHidden(t));
  if (perfect.length) pages.push(() => `
    <div class="rp rp-split">
      <div class="rp-text">
        <p class="rp-kicker">Every achievement</p>
        <h2><b>${perfect.length}</b> ${perfect.length === 1 ? 'game' : 'games'} at 100%</h2>
        <p class="rp-sub">${esc(andMore(perfect.map(t => t.name)))}.</p>
      </div>
      <div class="rc-mosaic few">${recapCovers(perfect, 6)}</div>
    </div>`);
  pages.push(() => recapCard(r));
  return pages;
}
const dayOfYear = () => { const d = new Date(); return Math.round((new Date(d.toDateString()) - new Date(d.getFullYear(), 0, 1)) / 864e5) + 1; };
// Hours played this year (from the app: Steam Replay, Steam's logs, Junction's own timing), per title.
function recapHours(r) {
  const v = r.review?.hours;
  if (!v?.minutes) return null;
  const per = new Map(), perMonth = new Map(), ids = {};
  for (const [id, m] of Object.entries(v.games)) {
    const t = findGame(id);
    if (!t || isHidden(t)) continue;
    per.set(t, (per.get(t) || 0) + m);
    ids[t.id] = (ids[t.id] || 0) + m;
    const months = perMonth.get(t) || Array(12).fill(0);
    (v.byMonth?.[id] || []).forEach((x, i) => { months[i] += x; });
    perMonth.set(t, months);
  }
  const all = [...per].sort((a, b) => b[1] - a[1]);
  if (!all.length) return null;  // only hidden games (or ones no longer in the library) had hours
  const minutes = all.reduce((a, [, m]) => a + m, 0) || v.minutes;
  const perGenre = {};
  for (const [t, m] of all) { const g = genreOf(t); if (g) perGenre[g] = (perGenre[g] || 0) + m; }
  const steam = { replay: 'Steam’s hours come from Steam Replay', log: 'Steam’s hours come from Steam’s logs on this PC',
    both: 'Steam’s hours come from Steam Replay and Steam’s logs on this PC' }[v.steam];
  const note = `${steam ? `${steam}; other` : 'Other'} launchers’ from Junction, which times them while it’s open or in the tray.`;
  return {
    total: Math.round(minutes / 60), minutes, months: Array.from({ length: 12 }, (_, i) => [...perMonth.values()].reduce((s, m) => s + m[i], 0)), all, per, top: all.slice(0, 5), note, games: ids,
    fresh: [...new Set((v.fresh || []).map(findGame).filter(t => t && !isHidden(t)).map(t => t.id))], streak: v.streak,
    genres: Object.entries(perGenre).sort((a, b) => b[1] - a[1]),
    since: v.since, genreTop: g => all.find(([t]) => genreOf(t) === g)?.[0],
    monthTop: i => [...perMonth].sort((a, b) => b[1][i] - a[1][i]).find(([, m]) => m[i] > 0)?.[0],
  };
}
// Per launcher: games played this year and hours. Ranked by hours when Junction timed the whole year (it times the
// launchers that don't keep hours themselves), otherwise by games: Steam's year is known, the others' only since then.
function recapLaunchers(r, h) {
  const per = {};
  const line = id => per[id] ||= { id, name: lib.launchers[id] || LAUNCHER_SHORT[id] || id, games: 0, minutes: 0 };
  for (const t of r.played) for (const l of new Set(t.copies.map(c => c.launcher))) line(l).games++;
  if (h) for (const [id, m] of Object.entries(r.review.hours.games)) {
    const t = findGame(id), l = id.split(':')[0] in lib.launchers ? id.split(':')[0] : t?.launcher;
    if (t && !isHidden(t) && l) line(l).minutes += m;
  }
  const byHours = !!h?.since && h.since <= `${r.year}-01-31`;
  const out = Object.values(per).filter(l => l.games || l.minutes >= 1).map(l => ({ ...l, value: byHours ? l.minutes : l.games }))
    .sort((a, b) => b.value - a.value || b.games - a.games);
  out.byHours = byHours;
  return out;
}
// The last page: everything on one card, the part that's saved as a picture.
function recapCard(r) {
  const v = r.review, h = recapHours(r), lines = recapLaunchers(r, h);
  const top = h?.top[0]?.[0] || r.top[0], a = top?.art || {};
  const topTime = h?.top[0] ? `${hours(h.top[0][1])} in ${r.year}` : top ? `${hours(top.playtimeMinutes)} in all` : '';
  const stat = (n, label) => `<div class="rk"><b>${esc(String(n))}</b><span>${esc(label)}</span></div>`;
  const stats = [
    h && stat(`${h.total.toLocaleString('en-GB')} h`, 'played'),
    stat(r.played.length, r.played.length === 1 ? 'game' : 'games'),
    h?.fresh.length && stat(h.fresh.length, 'new to me'),
    h?.streak && stat(`${h.streak.days} days`, 'longest streak'),
    v?.unlocked && stat(v.unlocked.toLocaleString('en-GB'), 'achievements'),
    v?.rarest?.[0] && stat(`${v.rarest[0].pct}%`, 'rarest unlock'),
    !h && v?.perfect?.length && stat(v.perfect.length, 'at 100%'),
  ].filter(Boolean).slice(0, 6);
  const genre = h?.genres[0]?.[0];
  const total = lines.reduce((s, l) => s + l.value, 0) || 1;
  return `
    <div class="rp rp-split rp-card">
      <div class="rp-text">
        <p class="rp-kicker">That’s a wrap</p>
        <h2>Your ${r.year} on one card</h2>
        <p class="rp-sub">${host.inApp ? 'Save it as a picture to share it, or just to keep.' : 'Your year, in one picture.'}</p>
        ${host.inApp ? `<button class="pill" id="recap-save">${ICON.image} Save as a picture</button>` : ''}
      </div>
      <div class="rc-card" id="recap-card">
        ${a.hero || a.header ? `<img class="rc-bg" src="${esc(a.hero || a.header)}" alt="">` : ''}
        <div class="rc-card-in">
          <p class="rc-brand">${$('.brand svg')?.outerHTML || ''}<span>Junction</span></p>
          <h2>My ${r.year}<br>in games</h2>
          ${top ? `<div class="rc-fav"><span class="rc-cover">${coverArt(top)}</span><span><small>Most played</small><b>${esc(top.name)}</b><small>${esc(topTime)}</small></span></div>` : ''}
          <div class="rc-stats${stats.length > 4 ? ' three' : ''}">${stats.join('')}</div>
          ${genre ? `<p class="rc-genre"><small>Top genre</small><b>${esc(genre)}</b></p>` : ''}
          <div class="rc-launchers">${lines.map(l => `<i style="${lineVar(l.id)}; flex: ${l.value} 1 0"></i>`).join('')}</div>
          <div class="rc-key">${lines.map(l => `<small style="${lineVar(l.id)}"><i></i>${esc(LAUNCHER_SHORT[l.id] || l.name)} ${lines.byHours ? (l.value / total < .005 ? '<1%' : `${Math.round(l.value / total * 100)}%`) : l.games}</small>`).join('')}</div>
        </div>
      </div>
    </div>`;
}
async function saveRecap(r) {
  const card = $('#recap-card');
  if (!card) return;
  // Wait for the card's pictures, so the saved one has them.
  await Promise.all([...card.querySelectorAll('img')].map(i => i.complete ? null : new Promise(ok => { i.onload = i.onerror = ok; })));
  card.classList.add('shooting');  // square corners for the picture, so it has no black edges
  await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
  const b = card.getBoundingClientRect(), k = devicePixelRatio;
  const res = await host.savePicture({ x: b.left * k, y: b.top * k, w: b.width * k, h: b.height * k }, `My ${r.year} in games`).catch(() => null);
  card.classList.remove('shooting');
  toast(res?.ok ? 'Saved in your Pictures folder, under Junction.' : res?.error || 'Junction couldn’t save the picture.');
}
// Once a year, in December and January: a pop-up that the recap is ready. It waits for anything else on screen (the
// setup, What's new, a dialog), for a game to stop, and for the window to be shown (Junction may start in the tray).
function recapInvite() {
  const year = recapYear(), month = new Date().getMonth();
  if (!host.inApp || prefs.recapInvited === year || !(month === 11 || month === 0)) return;
  // Played since that year began (in January, a game from last year may have been played again since).
  const played = titles.filter(t => !isHidden(t) && t.lastPlayed >= new Date(year, 0, 1) / 1000);
  if (!played.length) return;
  if (document.hidden || $('#layer > :not(.toast)') || $('#launch') || anyGamePlaying()) return setTimeout(recapInvite, 3000);
  prefs.recapInvited = year;
  savePrefs();
  askYearReview(year);  // counted while you read this, so the recap opens ready
  $('#layer').innerHTML = `
    <div class="scrim recap-scrim" id="scrim">
      <div class="recap recap-invite" role="dialog" aria-modal="true" aria-labelledby="ri-title">
        <div class="rp rp-intro">
          <div class="rc-wall">${recapCovers(sorted(played, 'played'), 18)}</div>
          <p class="rp-kicker">Junction</p>
          <h2 id="ri-title">Your <b>${year}</b> in games</h2>
          <p class="rp-sub">It’s ready: your hours and most played, your genre, your longest streak, what you unlocked, and a card to save.</p>
        </div>
        <div class="recap-nav">
          <button class="pill" id="ri-later">Not now</button>
          <button class="pill primary" id="ri-open">Show me</button>
        </div>
      </div>
    </div>`;
  const later = () => { closeLayer(); toast(`Your ${year} recap is on the Stats page whenever you want it.`); };
  $('#ri-later').onclick = later;
  $('#ri-open').onclick = () => yearRecap(year);
  $('#scrim').onclick = e => { if (e.target.id === 'scrim') later(); };
  $('#ri-open').focus();
}
