// ---------- after playing: a card that says how long you played and what you unlocked ----------
// A game you start in Junction is watched from the moment it runs. When it closes, its launcher counts the session a
// little later (the app reads its hours and achievements again after a minute, and after five): the card shows once
// that comes in, or after a while with the time Junction saw it run. A game closed that Junction didn't start (Steam
// tells Junction about those too) gets the card when its launcher's new numbers come in.
const sessions = new Map();  // title id -> { minutes, unlocked, since, stopped, timer }
const SESSION_WAIT = 75;     // seconds after a game closes before the card shows with Junction's own count
const unlockedOf = t => achievementsOf(t, true).reduce((s, [, n]) => s + (n?.[0] || 0), 0);
function watchSessions() {
  const now = Date.now() / 1000;
  for (const [id, r] of Object.entries(state.running)) {
    if (r?.state !== 'playing') continue;
    const t = titleOf.get(id) || findGame(id);
    // Back in it before the card came: one session, and one card when it's over.
    const was = t && sessions.get(t.id);
    if (was?.stopped) { clearTimeout(was.timer); was.stopped = was.timer = null; was.since ||= r.since || now; }
    if (t && !was) sessions.set(t.id, { minutes: t.playtimeMinutes || 0, unlocked: unlockedOf(t), since: r.since || now });
  }
  for (const [id, s] of sessions) {
    const t = findGame(id);
    if (s.stopped || (t && runningCopy(t)?.[1] === 'playing')) continue;
    s.stopped = now;
    s.timer = setTimeout(() => sessionCard(id), SESSION_WAIT * 1000);
  }
}
// The library came in again: a closed game whose numbers moved gets its card now.
function sessionNews(before, closed) {
  for (const id of closed || []) {
    const was = before.get(id), t = findGame(id);
    if (!was || !t || sessions.has(t.id)) continue;
    sessions.set(t.id, { ...was, since: 0, stopped: Date.now() / 1000 });
  }
  for (const [id, s] of sessions) {
    const t = findGame(id);
    if (!s.stopped || !t) continue;
    if ((t.playtimeMinutes || 0) > s.minutes || unlockedOf(t) > s.unlocked) sessionCard(id);
    else if (!s.since && !s.timer) sessions.delete(id);  // not one of ours and nothing changed: nothing to say
  }
}
// What each game had before the library is replaced (by title id, also under its copies' ids).
function sessionBefore() {
  const m = new Map();
  for (const t of titles) {
    const v = { minutes: t.playtimeMinutes || 0, unlocked: unlockedOf(t) };
    m.set(t.id, v);
    for (const c of t.copies) m.set(c.id, v);
  }
  return m;
}
function sessionCard(id) {
  const s = sessions.get(id), t = findGame(id);
  sessions.delete(id);
  if (!s || !t) return;
  clearTimeout(s.timer);
  const counted = (t.playtimeMinutes || 0) - s.minutes;
  const seen = s.since && s.stopped ? Math.round((s.stopped - s.since) / 60) : 0;
  const minutes = counted > 0 ? counted : seen;
  const unlocked = Math.max(0, unlockedOf(t) - s.unlocked);
  if (minutes < 1 && !unlocked) return;
  if (perfectDue(t)) return;  // it was the last achievement: that gets its own moment (perfect.js)
  // Out of sight (in the tray, say): it waits until Junction is on screen again.
  if (document.hidden) return document.addEventListener('visibilitychange', () => showSessionCard(t, minutes, unlocked), { once: true });
  showSessionCard(t, minutes, unlocked);
}
function showSessionCard(t, minutes, unlocked) {
  document.getElementById('session')?.remove();
  const a = t.art || {}, total = achievementsOf(t, true)[0]?.[1];
  const el = document.createElement('div');
  el.className = 'session';
  el.id = 'session';
  el.setAttribute('role', 'status');
  el.style.cssText = lineVar(t.launcher);
  const parts = [minutes >= 1 ? `${sessionLength(minutes)} this time` : null,
    unlocked ? `${unlocked} ${unlocked === 1 ? 'achievement' : 'achievements'} unlocked` : null].filter(Boolean);
  el.innerHTML = `
    <span class="s-art">${coverArt(t)}</span>
    <span class="s-text"><small>You played</small><b>${esc(t.name)}</b><span>${esc(parts.join(' · '))}</span>
      ${total ? `<span class="s-bar" aria-hidden="true"><i style="width:${(total[0] / total[1] * 100).toFixed(1)}%"></i></span>` : ''}</span>
    <span class="s-btns">
      ${unlocked ? `<button class="pill" data-s-open>See achievements</button>` : ''}
      <button class="pill s-close" aria-label="Close" title="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></button>
    </span>`;
  document.body.append(el);
  let timer = setTimeout(() => close(), 14000);
  const close = () => { clearTimeout(timer); el.classList.add('out'); setTimeout(() => el.remove(), 350); };
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  el.addEventListener('pointerleave', () => { timer = setTimeout(() => close(), 6000); });
  // (the same with the controller or Tab in it)
  el.addEventListener('focusin', () => clearTimeout(timer));
  el.addEventListener('focusout', () => { clearTimeout(timer); timer = setTimeout(() => close(), 6000); });
  el.querySelector('.s-close').onclick = close;
  el.querySelector('[data-s-open]')?.addEventListener('click', () => { close(); open(t.id, undefined, 'ach'); });
}
const sessionLength = min => min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
