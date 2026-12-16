// ---------- your year in games: a few pages to step through, ending on a card you can save as a picture ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let recapAsked = {};  // year -> the app's answer (a promise), asked once per run
function yearRecap(year = recapYear()) {
  closeMenu();
  const from = new Date(year, 0, 1) / 1000, to = new Date(year + 1, 0, 1) / 1000;
  const played = titles.filter(t => !isHidden(t) && t.lastPlayed >= from && t.lastPlayed < to);
  const r = { year, played, top: sorted(played.filter(t => t.playtimeMinutes), 'played').slice(0, 5), review: null, page: 0, pending: host.inApp };
  recapAsked[year] ||= host.inApp ? host.yearReview(year).catch(() => null) : Promise.resolve(null);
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
  recapAsked[year].then(review => {
    if (!$('.recap')) return;
    r.review = review;
    r.pending = false;
    show(r.page, 0);
    $('#recap-next').focus();
  });
}
const recapCovers = (list, n) => list.slice(0, n).map((t, i) => `<span class="rc-cover" style="--i:${i}">${coverArt(t)}</span>`).join('');
function recapPages(r) {
  const v = r.review, pages = [];
  const n = r.played.length;
  pages.push(() => `
    <div class="rp rp-intro">
      <div class="rc-wall">${recapCovers(r.played, 18)}</div>
      <p class="rp-kicker">Junction</p>
      <h2 id="recap-title"><b>${r.year}</b> in games</h2>
      <p class="rp-sub">${n ? 'What you played, what you unlocked, and what stood out.' : 'No games played this year yet.'}</p>
    </div>`);
  if (!n) return pages;
  pages.push(() => `
    <div class="rp">
      <p class="rp-kicker">This year</p>
      <h2>You played <b data-to="${n}" data-suffix="">0</b> ${n === 1 ? 'game' : 'games'}</h2>
      <div class="rc-row">${recapCovers(r.played, 10)}</div>
      <p class="rp-sub">Most recently ${esc(r.played.slice().sort((a, b) => b.lastPlayed - a.lastPlayed)[0].name)}.</p>
    </div>`);
  const h = recapHours(r);
  if (h) {
    const best = h.months.indexOf(Math.max(...h.months)), max = Math.max(...h.months, 1);
    pages.push(() => `
      <div class="rp">
        <p class="rp-kicker">Time played</p>
        <h2>You played <b data-to="${h.total}" data-suffix=" h">0 h</b></h2>
        <div class="rc-months">${h.months.map((m, i) => `<span style="--h:${(m / max * 100).toFixed(1)}%; --i:${i}"${i === best ? ' class="best"' : ''} title="${MONTHS[i]}: ${esc(hours(m))}"><i></i><small>${MONTHS[i].slice(0, 1)}</small></span>`).join('')}</div>
        <p class="rp-sub">You played most in <b>${MONTHS[best]}</b>: ${esc(hours(h.months[best]))}.</p>
      </div>`);
    pages.push(() => `
      <div class="rp">
        <p class="rp-kicker">The ones you kept coming back to</p>
        <h2>Your most played</h2>
        <ol class="rc-top">${h.top.map(([t, m], i) => `<li style="--i:${i}; ${lineVar(t.launcher)}"><span class="rc-n">${i + 1}</span><span class="rc-cover">${coverArt(t)}</span>
          <span class="rc-name"><b>${esc(t.name)}</b><small>${esc(hours(m))} this year</small></span></li>`).join('')}</ol>
        <p class="rp-note">${esc(h.note)}</p>
      </div>`);
  } else if (r.top.length && !r.pending) pages.push(() => `
    <div class="rp">
      <p class="rp-kicker">The ones you keep coming back to</p>
      <h2>Your most played</h2>
      <ol class="rc-top">${r.top.map((t, i) => `<li style="--i:${i}; ${lineVar(t.launcher)}"><span class="rc-n">${i + 1}</span><span class="rc-cover">${coverArt(t)}</span>
        <span class="rc-name"><b>${esc(t.name)}</b><small>${esc(hours(t.playtimeMinutes))} in all</small></span></li>`).join('')}</ol>
      <p class="rp-note">Launchers count hours over all years, not per year: these are the games you played this year with the most hours.</p>
    </div>`);
  if (r.pending) pages.push(() => `
    <div class="rp">
      <p class="rp-kicker">Achievements</p>
      <h2>Counting what you played and unlocked…</h2>
      <p class="rp-sub">Junction is asking the launchers. This takes a few seconds the first time.</p>
    </div>`);
  if (v?.unlocked) {
    const best = v.months.indexOf(Math.max(...v.months)), max = Math.max(...v.months, 1);
    pages.push(() => `
      <div class="rp">
        <p class="rp-kicker">Achievements</p>
        <h2>You unlocked <b data-to="${v.unlocked}" data-suffix="">0</b></h2>
        <div class="rc-months">${v.months.map((m, i) => `<span style="--h:${(m / max * 100).toFixed(1)}%; --i:${i}"${i === best ? ' class="best"' : ''}><i></i><small>${MONTHS[i].slice(0, 1)}</small></span>`).join('')}</div>
        <p class="rp-sub">Your busiest month was <b>${MONTHS[best]}</b>, with ${v.months[best]}.${v.first ? ` The first of the year: ${esc(v.first.name)} in ${esc(findGame(v.first.game)?.name || '')}.` : ''}</p>
      </div>`);
  }
  const rare = v?.rarest?.[0];
  if (rare) pages.push(() => `
    <div class="rp">
      <p class="rp-kicker">Your rarest unlock</p>
      <div class="rc-rare">${rare.icon ? `<img src="${esc(rare.icon)}" alt="">` : ''}<span><b>${esc(rare.name)}</b><small>${esc(findGame(rare.game)?.name || '')}</small></span></div>
      <h2>Only <b>${rare.pct}%</b> of players have it</h2>
      ${rare.desc ? `<p class="rp-sub">${esc(rare.desc)}</p>` : ''}
      ${v.rarest.length > 1 ? `<ul class="rc-also">${v.rarest.slice(1, 4).map(u => `<li>${esc(u.name)} <small>${esc(findGame(u.game)?.name || '')} · ${u.pct}%</small></li>`).join('')}</ul>` : ''}
    </div>`);
  const perfect = (v?.perfect || []).map(p => findGame(p.game)).filter(Boolean);
  if (perfect.length) pages.push(() => `
    <div class="rp">
      <p class="rp-kicker">Every achievement</p>
      <h2><b>${perfect.length}</b> ${perfect.length === 1 ? 'game' : 'games'} at 100%</h2>
      <div class="rc-row">${recapCovers(perfect, 8)}</div>
      <p class="rp-sub">${esc(perfect.map(t => t.name).slice(0, 3).join(', '))}${perfect.length > 3 ? ` and ${perfect.length - 3} more` : ''}.</p>
    </div>`);
  pages.push(() => recapCard(r));
  return pages;
}
// Hours played this year (from the app: Steam Replay, Steam's logs, Junction's own timing), per title.
function recapHours(r) {
  const v = r.review?.hours;
  if (!v?.minutes) return null;
  const per = new Map();
  for (const [id, m] of Object.entries(v.games)) {
    const t = findGame(id);
    if (t && !isHidden(t)) per.set(t, (per.get(t) || 0) + m);
  }
  const top = [...per].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const steam = { replay: 'Steam’s hours come from Steam Replay', log: 'Steam’s hours come from Steam’s logs on this PC',
    both: 'Steam’s hours come from Steam Replay and Steam’s logs on this PC' }[v.steam];
  const note = `${steam ? `${steam}; other` : 'Other'} launchers’ from Junction, which times them while it’s open or in the tray.`;
  return { total: Math.round(v.minutes / 60), months: v.months, top, note };
}
// The last page: everything on one card, the part that's saved as a picture.
function recapCard(r) {
  const v = r.review, perLauncher = {};
  for (const t of r.played) for (const l of new Set(t.copies.map(c => c.launcher))) perLauncher[l] = (perLauncher[l] || 0) + 1;
  const launchers = Object.entries(perLauncher).sort((a, b) => b[1] - a[1]);
  const h = recapHours(r), top = h?.top[0]?.[0] || r.top[0], a = top?.art || {};
  const topTime = h?.top[0] ? `${hours(h.top[0][1])} this year` : top ? hours(top.playtimeMinutes) : '';
  const stat = (n, label) => `<div class="rk"><b>${esc(String(n))}</b><span>${esc(label)}</span></div>`;
  return `
    <div class="rp rp-card">
      <div class="rc-card" id="recap-card">
        ${a.hero || a.header ? `<img class="rc-bg" src="${esc(a.hero || a.header)}" alt="">` : ''}
        <div class="rc-card-in">
          <p class="rc-brand">${$('.brand svg')?.outerHTML || ''}<span>Junction</span></p>
          <h2>My ${r.year} in games</h2>
          <div class="rc-stats">
            ${h ? stat(`${h.total.toLocaleString('en-GB')} h`, 'played') : ''}
            ${stat(r.played.length, r.played.length === 1 ? 'game played' : 'games played')}
            ${v?.unlocked ? stat(v.unlocked.toLocaleString('en-GB'), 'achievements') : ''}
            ${v?.perfect?.length && !h ? stat(v.perfect.length, 'at 100%') : ''}
            ${v?.rarest?.[0] ? stat(`${v.rarest[0].pct}%`, 'rarest unlock') : ''}
          </div>
          ${top ? `<div class="rc-fav"><span class="rc-cover">${coverArt(top)}</span><span><small>Most played</small><b>${esc(top.name)}</b><small>${esc(topTime)}</small></span></div>` : ''}
          <div class="rc-launchers">${launchers.map(([l, c]) => `<i style="${lineVar(l)}; flex: ${c} 1 0"></i>`).join('')}</div>
          <div class="rc-key">${launchers.map(([l, c]) => `<small style="${lineVar(l)}"><i></i>${esc(lib.launchers[l] || l)} · ${c}</small>`).join('')}</div>
        </div>
      </div>
      ${host.inApp ? `<button class="pill" id="recap-save">${ICON.image} Save as a picture</button>` : ''}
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
