// ---------- a game's Overview: the first tab of its page, with a bit of everything ----------
// Left: the latest news, achievements and screenshots. Right: your play time, friends, your note (the same one the
// overlay shows while you play) and facts about the game. What isn't known yet comes in without drawing the page again,
// so a note you're typing stays as it is.

// Notes per game, kept in a file of their own: {copy id: {text, at}}. Null until they've been read.
let gameNotes = null, notesAsking = null;
// Saved for every copy of the game, so the overlay has it whichever one you start; the one written last counts.
const noteOf = t => t.copies.map(c => gameNotes?.[c.id]).filter(n => n?.text).sort((a, b) => (b.at || 0) - (a.at || 0))[0]?.text || '';
let noteSave = null;  // {ids, text, timer}: typed, not saved yet
let noteTyped = 0;    // goes up with every change here, so notes read before it can't undo it
function saveGameNote() {
  if (!noteSave) return;
  const { ids, text, timer } = noteSave;
  clearTimeout(timer);
  noteSave = null;
  host.saveNote(ids, text).then(r => {
    const says = !noteSave && $('#game-note')?.dataset.copies === ids.join('|') && $('#note-saved');  // still on this game
    if (says) says.textContent = r?.ok ? 'Saved' : (r?.error || '');
  }).catch(() => {});
}
document.addEventListener('input', e => {
  if (e.target.id !== 'game-note') return;
  const ids = e.target.dataset.copies.split('|'), text = e.target.value;
  noteTyped++;
  gameNotes ||= {};
  for (const id of ids) gameNotes[id] = { text, at: Date.now() / 1000 };
  if (noteSave && noteSave.ids.join() !== ids.join()) saveGameNote();
  clearTimeout(noteSave?.timer);
  noteSave = { ids, text, timer: setTimeout(saveGameNote, 700) };
  const says = $('#note-saved');
  if (says) says.textContent = '';
});
document.addEventListener('focusout', e => { if (e.target.id === 'game-note') saveGameNote(); });
// Arrow keys move through the text, and on past its start or end; Esc stops writing instead of leaving the page.
document.addEventListener('keydown', e => {
  const box = e.target;
  if (box.id !== 'game-note' || e.shiftKey || e.ctrlKey || e.altKey || box.selectionStart !== box.selectionEnd) return;
  const out = { ArrowUp: !box.selectionStart && 'up', ArrowLeft: !box.selectionStart && 'left', ArrowDown: box.selectionEnd === box.value.length && 'down', ArrowRight: box.selectionEnd === box.value.length && 'right' }[e.key];
  if (!out && e.key !== 'Escape') return;
  e.preventDefault();
  e.stopPropagation();
  if (out) return moveFocus(out);
  const tab = $('.gp-tabs [aria-selected="true"]');
  if (tab) tab.focus({ preventScroll: true }); else box.blur();
}, true);
addEventListener('pagehide', saveGameNote);

// ---------- what's in it ----------
const overNews = t => {
  const [first, ...rest] = newsOf(t);
  if (!first) return '';
  return `<section class="card"><div class="card-head"><h2>Latest news</h2><button class="link-btn" data-game-tab="news">All news</button></div>
    <a class="over-news" href="${esc(first.url)}" target="_blank" rel="noopener">
      <span class="when"><i class="${first.patch ? 'patch' : ''}">${newsKind(first)}</i>${esc(when(first.date))}</span><b>${esc(first.title)}</b>
      ${first.text ? `<span class="txt">${esc(first.text)}</span>` : ''}</a>
    ${rest.slice(0, 2).map(x => `<a class="over-more" href="${esc(x.url)}" target="_blank" rel="noopener"><b>${esc(x.title)}</b><span>${newsKind(x)} · ${esc(when(x.date))}</span></a>`).join('')}
  </section>`;
};
function overAch(t) {
  const n = achievementsOf(t)[0]?.[1];
  if (!n?.[1]) return '';
  const a = achData && achFor(t, state.achSid[t.id]), got = a ? a.got.length : n[0], all = a ? a.items.length || n[1] : n[1];
  const row = x => {
    const secret = x.hidden && !x.at;
    return `<div class="over-ach">${secret ? '<span class="aicon locked secret" style="--s:40px">?</span>' : achIcon(x, 40)}
      <span><b>${secret ? 'Hidden achievement' : esc(x.name)}</b>${!secret && x.desc ? `<small>${esc(x.desc)}</small>` : ''}</span>
      <small class="when">${x.at ? esc(achDate(x.at)) : x.pct == null ? '' : esc(achPct(x.pct))}</small></div>`;
  };
  const part = (title, list) => (list.length ? `<div><h3>${title}</h3>${list.map(row).join('')}</div>` : '');
  return `<section class="card"><div class="card-head"><h2>Achievements <i>${got} of ${all}</i></h2><button class="link-btn" data-game-tab="ach">All achievements</button></div>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${all}" aria-valuenow="${got}" aria-label="Achievements"><i style="width:${(got / all * 100).toFixed(1)}%"></i></div>
    ${a ? `<div class="over-achs">${part(a.locked.length ? 'Unlocked last' : 'You have them all', a.got.slice(0, 3))}${part('Up next', a.locked.slice(0, 3))}</div>` : ''}</section>`;
}
const overShots = t => {
  const shots = mediaOf(t)?.screenshots || [];
  return shots.length ? `<section class="card"><div class="card-head"><h2>Screenshots</h2><button class="link-btn" data-game-tab="media">All screenshots</button></div>
    <div class="over-shots">${shots.slice(0, 3).map((s, i) => `<button class="shot" data-shot="${i}" aria-label="Screenshot ${i + 1}"><img src="${esc(s)}" alt="" loading="lazy"></button>`).join('')}</div></section>` : '';
};
// Minutes in each of the last twelve months: Steam Replay's months or the days on this PC, whichever saw more.
function gameMonths(t) {
  const ids = t.copies.map(c => c.id), now = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1), key = dayKey(d).slice(0, 7);
    let days = 0, month = 0;
    for (const id of ids) {
      for (const [k, m] of Object.entries(playStats?.days?.[id] || {})) if (k.startsWith(key)) days += m;
      month += playStats?.years?.[d.getFullYear()]?.byMonth?.[id]?.[d.getMonth()] || 0;
    }
    return { d, m: Math.max(days, month) };
  });
}
function overPlay(t) {
  const months = playStats ? gameMonths(t) : [], max = Math.max(...months.map(x => x.m), 0);
  if (!t.playtimeMinutes && !max) return '';
  const since = n => { const d = new Date(); d.setDate(d.getDate() - n + 1); return dayKey(d); };
  const inLast = n => t.copies.reduce((s, c) => s + Object.entries(playStats?.days?.[c.id] || {}).reduce((q, [k, m]) => q + (k >= since(n) ? m : 0), 0), 0);
  const week = inLast(7), month = inLast(30);
  return `<section class="card"><h2>Your play time</h2>
    <div class="over-sums"><div><b>${esc(hours(t.playtimeMinutes || months.reduce((s, x) => s + x.m, 0)))}</b><span>in total</span></div>
      ${week >= 1 ? `<div><b>${esc(hours(week))}</b><span>last 7 days</span></div>` : ''}${month >= 1 && month > week + 1 ? `<div><b>${esc(hours(month))}</b><span>last 30 days</span></div>` : ''}</div>
    ${max ? `<div class="over-months" role="img" aria-label="Hours in each of the last twelve months">${months.map(({ d, m }, i) => `<span class="${i === 11 ? 'now' : ''}" title="${esc(`${MONTHS[d.getMonth()]} ${d.getFullYear()}: ${m >= 1 ? hours(m) : 'not played'}`)}"><i style="--h:${(m / max * 100).toFixed(1)}%"></i><small>${MONTHS[d.getMonth()][0]}</small></span>`).join('')}</div>` : ''}
    ${t.lastPlayed ? `<p class="note">Last played ${esc(whenLower(t.lastPlayed))}</p>` : ''}</section>`;
}
function overFriends(t) {
  const rank = f => (String(f.playing?.appid) === String(t.steamAppId) ? 0 : f.playing ? 1 : f.state ? 2 : 3);
  const all = [...new Set([...friendsIn(t.steamAppId), ...friendsOwning(t.steamAppId)])].sort((a, b) => rank(a) - rank(b) || (b.lastOnline || 0) - (a.lastOnline || 0));
  if (!all.length) return '';
  return `<section class="card"><h2>Friends with this game <i>${all.length}</i></h2>
    <div class="over-friends">${all.slice(0, 5).map(f => `<span class="r${rank(f)}">${avatar(f)}<span><b>${esc(f.name)}</b><small>${esc(rank(f) ? friendStatus(f) : 'Playing this now')}</small></span></span>`).join('')}</div>
    ${all.length > 5 ? '<button class="link-btn" data-game-tab="details">Everyone who has it</button>' : ''}</section>`;
}
const overNote = t => `<section class="card"><h2><label for="game-note">Your note</label> <i id="note-saved"></i></h2>
    <textarea id="game-note" data-copies="${esc(t.copies.map(c => c.id).join('|'))}" spellcheck="false" maxlength="4000" aria-label="Note for ${esc(t.name)}" placeholder="Where you left off, a code, what to do next…"${host.inApp && !gameNotes ? ' disabled' : ''}>${esc(noteOf(t))}</textarea>
    <p class="note">Also in the overlay while you play.</p></section>`;
const overAbout = (t, b) => `<section class="card"><div class="card-head"><h2>About</h2><button class="link-btn" data-game-tab="details">Details</button></div>
    <dl class="over-facts">${[['Released', t.released && releasedLabel(t.released)], ['On Steam', t.score != null && t.scoreCount > 0 && `${t.score}% positive`],
      ['Yours on', launcherNames(t)], ['On disk', isInstalled(t) && b.space && size(b.space)]].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${t.tags.length ? `<div class="filters">${t.tags.slice(0, 6).map(tag => `<button class="line-chip genre" data-lib-genre="${esc(tag)}" title="Show your ${esc(tag)} games"><i></i>${esc(tag)}</button>`).join('')}</div>` : ''}</section>`;

// Each part has a box of its own, so one can be filled in later.
function overviewHtml(t, b) {
  const box = (id, html) => `<div class="over-part" id="over-${id}">${html}</div>`;
  return `<div class="over" data-over="${esc(t.id)}">
    <div class="over-main">${box('news', overNews(t))}${box('ach', overAch(t))}${box('shots', overShots(t))}</div>
    <div class="over-side">${box('play', overPlay(t))}${box('friends', overFriends(t))}${box('note', overNote(t))}${box('about', overAbout(t, b))}</div></div>`;
}
function fillOverview(t) {
  const put = (id, html) => {
    const el = document.querySelector('#main .over')?.dataset.over === t.id && $(`#over-${id}`);
    if (!el) return;
    const keep = el.contains(document.activeElement) && focusKey(document.activeElement);
    el.innerHTML = html;
    if (keep) findByKey(keep)?.focus({ preventScroll: true });
  };
  if (achievementsOf(t).length) loadAchievements(t).then(() => put('ach', overAch(t)));
  fillMedia(t);
  askPlayStats();
  // Read again each time: you may have written in the overlay since. Not while you're typing here.
  const typed = noteTyped;
  if (host.inApp) (notesAsking ||= host.notes()).then(n => {
    if (!n || noteSave || typed !== noteTyped || document.activeElement?.id === 'game-note') return;
    gameNotes = n;
    const ta = $('#game-note');
    if (ta && (ta.disabled || ta.value !== noteOf(t))) put('note', overNote(t));
  }).catch(() => {}).finally(() => { notesAsking = null; });
  fillOverview.put = put;
}
// The play time or the screenshots are here: only their part is drawn again.
function overviewNews(part) {
  const t = state.gameTab === 'over' && shownGame();
  if (t) fillOverview.put?.(part, { play: overPlay, shots: overShots }[part](t));
}
