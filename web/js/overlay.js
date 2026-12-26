'use strict';
// The overlay's panel (web/overlay.html), over a game. junction/overlay.py opens it with overlayOpen(state), then
// overlayShown() once the window is up; the rest (today's time, achievements, friends) is asked for after that.

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = () => window.pywebview?.api;
const panel = $('#panel'), toast = $('#toast');

const LAUNCHERS = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', ubisoft: 'Ubisoft', ea: 'EA', battlenet: 'Battle.net',
                    rockstar: 'Rockstar', xbox: 'Xbox', manual: 'Added by you' };
const REMIND_STEPS = [15, 30, 60, 120];
const ICON = {
  home: '<svg viewBox="0 0 22 34" fill="none" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M3 32 C 3 22, 11 20, 11 14" stroke="#4ea3e8"/><path d="M11 32 V 14" stroke="#a874f5"/><path d="M19 32 C 19 22, 11 20, 11 14" stroke="#ff5d55"/><path d="M11 14 V 2" stroke="#ffb21d"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/></svg>',
  plug: '<svg viewBox="0 0 26 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 7h8M14 4v6M14 7h3a3 3 0 0 0 3-3V3M17 7a3 3 0 0 1 3 3v1M20 3v8"/></svg>',
};
const battery = (level, low) => `<svg class="${low ? 'low' : ''}" viewBox="0 0 26 14" fill="none" aria-hidden="true"><rect x="1" y="1" width="21" height="12" rx="2.5" stroke="currentColor" stroke-width="1.5"/><rect x="23" y="4.5" width="2" height="5" rx="1" fill="currentColor"/>${
  [0, 1, 2].map(i => i < level ? `<rect x="${3.5 + i * 6.2}" y="3.5" width="4.8" height="7" rx="1" fill="currentColor"/>` : '').join('')}</svg>`;

let st = null;          // what overlay.py sent: game, since, note, remind, battery, hotkey
let today = null;       // minutes played today before this session
let tick = null, noteTimer = null, armTimer = null, shownAt = 0;

function fmtMin(m) {
  m = Math.max(0, Math.round(m));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
function fmtTotal(m) {
  const h = m / 60;
  if (h < 1) return fmtMin(m);
  return h < 10 ? `${h.toFixed(1)} h` : `${Math.round(h).toLocaleString()} h`;
}
const sessionMin = () => st ? Math.max(0, (Date.now() / 1000 - st.since) / 60) : 0;
function todayMin() {
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const start = Math.max(st.since, midnight.getTime() / 1000);
  return (today || 0) + Math.max(0, (Date.now() / 1000 - start) / 60);
}

// ---------- drawing ----------

function render() {
  const g = st.game, art = g.art || {};
  const pic = art.hero || art.header || art.cover || '';
  panel.innerHTML = `
    <header class="ov-head">
      <div class="ov-art" style="${pic ? `background-image:url('${esc(pic)}')` : ''}"></div>
      <div class="ov-top">
        <span class="ov-brand">${ICON.home} Junction</span>
        <span class="ov-status"><span class="ov-bat" id="ov-bat"></span><span class="ov-clock" id="ov-clock"></span></span>
      </div>
      <div class="ov-title">
        <span class="ov-launcher">${esc(LAUNCHERS[g.launcher] || g.launcher || '')}</span>
        <h1>${esc(g.name)}</h1>
      </div>
    </header>
    <section class="ov-time" aria-label="Play time">
      <div><b id="ov-session"></b><span>This session</span></div>
      <div><b id="ov-today">…</b><span>Today</span></div>
      <div><b>${g.minutes ? fmtTotal(g.minutes) : '–'}</b><span>In total</span></div>
    </section>
    <div id="ov-banner-slot"></div>
    <div class="ov-actions">
      <button type="button" data-act="junction">${ICON.home}<span>Open Junction</span></button>
      <button type="button" data-act="remind" id="ov-remind"></button>
      <button type="button" data-act="stop" class="stop" id="ov-stop">${ICON.power}<span>Close game</span></button>
    </div>
    <section class="ov-sec" id="ov-ach"><h2>Achievements</h2><div class="ov-empty">Loading…</div></section>
    <section class="ov-sec" id="ov-friends"><h2>Friends</h2><div class="ov-empty">${st.hasFriends ? 'Loading…'
      : 'Add your Steam account (with its API key) in Junction to see your friends here.'}</div></section>
    <section class="ov-sec ov-note"><h2>Note for this game <small id="ov-saved"></small></h2>
      <textarea id="ov-note" spellcheck="false" maxlength="4000"${st.note == null ? ' disabled' : ''} placeholder="${st.note == null ? 'Your notes can’t be read just now. Open this again in a moment.' : 'Where you left off, a code, what to do next…'}">${esc(st.note || '')}</textarea>
    </section>
    <footer class="ov-foot"><span><kbd>B</kbd> or <kbd>Esc</kbd> back to the game</span><span>${st.hotkey ? `<kbd>${esc(st.hotkey)}</kbd> or the` : 'The'} Xbox button opens and closes this</span></footer>`;
  drawBattery(st.battery);
  drawRemind();
  update();
}

function drawBattery(list) {
  const el = $('#ov-bat');
  if (!el) return;
  el.innerHTML = (list || []).map(b => b.wired ? `<span title="Controller: plugged in">${ICON.plug}</span>`
    : b.level == null ? '' : `<span title="Controller battery: ${['empty', 'low', 'half full', 'full'][b.level]}">${battery(b.level, b.level <= 1)}</span>`).join('');
}

function drawRemind() {
  const b = $('#ov-remind');
  if (!b) return;
  const r = st.remind, left = r ? Math.max(0, Math.ceil((r.at - Date.now() / 1000) / 60)) : 0;
  b.classList.toggle('on', !!r);
  b.innerHTML = `${ICON.bell}<span>${r ? `Reminder<small>in ${fmtMin(left || 1)}</small>` : 'Remind me<small>off</small>'}</span>`;
  b.setAttribute('aria-label', r ? `Reminder in ${fmtMin(left || 1)}. Press to change it.` : 'Remind me after a while');
}

function update() {
  if (!st) return;
  const c = $('#ov-clock');
  if (c) c.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const s = $('#ov-session');
  if (s) s.textContent = fmtMin(sessionMin());
  const t = $('#ov-today');
  if (t && today != null) t.textContent = fmtMin(todayMin());
  if (st.remind) drawRemind();
}

const achRow = (a, cls = '') => `<div class="ov-row ${cls}" tabindex="0">
  ${(cls.includes('locked') ? a.gray || a.icon : a.icon) ? `<img src="${esc(cls.includes('locked') ? a.gray || a.icon : a.icon)}" alt="">` : '<span class="ph"></span>'}
  <div class="tx"><div class="nm">${esc(a.name)}</div>${a.desc ? `<div class="ds">${esc(a.desc)}</div>` : ''}</div>
  ${a.pct != null && !a.hidden ? `<span class="pc">${a.pct < 10 ? (+a.pct).toFixed(1) : Math.round(a.pct)}%</span>` : ''}</div>`;

function drawAchievements(d) {
  const sec = $('#ov-ach');
  if (!sec) return;
  if (!d || d.none) {
    sec.innerHTML = `<h2>Achievements</h2><div class="ov-empty">${d ? 'Junction can’t see achievements for this game.'
      : 'Couldn’t load the achievements just now.'}</div>`;
    return;
  }
  const pct = d.total ? Math.round(d.got / d.total * 100) : 0;
  let html = `<h2>Achievements <small>${pct}%</small></h2>
    <div class="ov-count"><span><b>${d.got}</b> of ${d.total} unlocked</span></div>
    <div class="ov-bar"><i style="width:0"></i></div>`;
  if (d.session.length) html += `<div class="ov-sub">This session</div>${d.session.map(a => achRow(a, 'new')).join('')}`;
  else if (d.recent.length) html += `<div class="ov-sub">Last unlocked</div>${d.recent.slice(0, 2).map(a => achRow(a)).join('')}`;
  // EA and Ubisoft don't say how many players have each one: then these are just the next few, not the easiest.
  const rated = d.next.some(a => a.pct != null);
  if (d.next.length) html += `<div class="ov-sub">${d.got ? (rated ? 'Up next' : 'Still to unlock') : 'To start with'}${rated ? ' <span style="font-weight:500">· most players have these</span>' : ''}</div>${d.next.map(a => achRow(a, 'locked')).join('')}`;
  else if (d.total && d.got === d.total) html += '<div class="ov-empty">Every achievement unlocked. Well played.</div>';
  sec.innerHTML = html;
  requestAnimationFrame(() => { const i = $('.ov-bar i', sec); if (i) i.style.width = pct + '%'; });
}

const friendRow = (f, cls) => `<div class="ov-row friend ${cls}" tabindex="0">
  ${f.avatar ? `<img src="${esc(f.avatar)}" alt="">` : '<span class="ph"></span>'}
  <div class="tx"><div class="nm">${esc(f.name)}</div>${cls === 'playing' && f.playing?.name ? `<div class="ds">${esc(f.playing.name)}</div>` : ''}</div>
  <span class="st" aria-hidden="true"></span></div>`;

function drawFriends(d) {
  const sec = $('#ov-friends');
  if (!sec || !st.hasFriends) return;
  if (!d || d.none) {
    sec.innerHTML = `<h2>Friends</h2><div class="ov-empty">${d ? 'No Steam friends to show.' : 'Couldn’t reach Steam just now.'}</div>`;
    return;
  }
  const on = d.here.length + d.playing.length + d.online.length;
  let html = `<h2>Friends <small>${on} online</small></h2>`;
  if (!on) html += '<div class="ov-empty">None of your Steam friends are online right now.</div>';
  if (d.here.length) html += `<div class="ov-sub">Playing ${esc(st.game.name)}</div>${d.here.map(f => friendRow(f, 'here')).join('')}`;
  const rest = [...d.playing.map(f => [f, 'playing']), ...d.online.map(f => [f, 'online'])];
  if (rest.length) {
    html += `<div class="ov-sub">${d.here.length ? 'Also online' : 'Online'}</div>${rest.slice(0, 8).map(([f, c]) => friendRow(f, c)).join('')}`;
    if (rest.length > 8) html += `<div class="ov-more">and ${rest.length - 8} more</div>`;
  }
  sec.innerHTML = html;
}

// ---------- what overlay.py calls ----------

window.overlayOpen = state => {
  st = state;
  today = null;
  clearTimeout(armTimer);
  document.body.classList.remove('toast-mode');
  document.body.classList.add('open');
  render();
};

window.overlayShown = () => {
  shownAt = Date.now();
  panel.scrollTop = 0;
  panel.classList.remove('in');
  void panel.offsetWidth;  // start the slide-in again
  panel.classList.add('in');
  $('[data-act="junction"]')?.focus();
  clearInterval(tick);
  tick = setInterval(update, 1000);
  const me = st;
  api()?.today().then(m => { if (st === me) { today = m || 0; update(); } }).catch(() => {});
  api()?.achievements().then(d => { if (st === me) drawAchievements(d); }).catch(() => drawAchievements(null));
  if (st.hasFriends) api()?.friends().then(d => { if (st === me) drawFriends(d); }).catch(() => drawFriends(null));
  return true;
};

window.overlayClosing = () => {
  saveNote();
  clearInterval(tick);
  document.body.classList.remove('open');
  return true;
};

window.overlayToast = (title, text) => {
  const body = `${ICON.clock}<div><b>${esc(title)}</b><span>${esc(text)}</span></div>`;
  if (document.body.classList.contains('open')) {  // the panel is open: a banner at the top of it
    st.remind = null;
    drawRemind();
    const slot = $('#ov-banner-slot');
    if (slot) slot.innerHTML = `<div class="ov-banner" role="status"><b>${esc(title)}</b>${esc(text)}</div>`;
  } else {
    toast.innerHTML = body;
    document.body.classList.add('toast-mode');
  }
  return true;
};

// ---------- what you press ----------

async function act(what, btn) {
  const a = api();
  if (!a) return;
  if (what === 'junction') a.open_junction();
  else if (what === 'remind') {
    const now = st.remind?.minutes || 0;
    const next = now ? (REMIND_STEPS[REMIND_STEPS.indexOf(now) + 1] || 0) : REMIND_STEPS[0];
    st.remind = await a.remind(next);
    drawRemind();
  } else if (what === 'stop') {
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed');
      btn.innerHTML = `${ICON.power}<span>Press again<small>to close the game</small></span>`;
      clearTimeout(armTimer);
      armTimer = setTimeout(() => { btn.classList.remove('armed'); btn.innerHTML = `${ICON.power}<span>Close game</span>`; }, 4000);
      return;
    }
    clearTimeout(armTimer);
    saveNote();
    a.stop_game();
  }
}

function saveNote() {
  clearTimeout(noteTimer);
  const ta = $('#ov-note');
  if (!st || !ta || ta.disabled || ta.value === (st.note || '')) return;
  const me = st, was = st.note, text = ta.value;
  st.note = text;
  const saved = $('#ov-saved');
  api()?.save_note(st.game.id, text).then(r => {
    if (!r?.ok && me.note === text) me.note = was;  // not saved: closing the overlay tries again
    if (saved) saved.textContent = r?.ok ? 'Saved' : (r?.error || '');
  }).catch(() => { if (me.note === text) me.note = was; });
}

function back() {
  saveNote();
  api()?.close();
}

function focusables() {
  return [...panel.querySelectorAll('button:not([disabled]), textarea, [tabindex="0"]')].filter(e => e.offsetParent);
}

// Move with the D-pad or arrow keys: to the nearest thing that way. Nothing further down: scroll instead.
function move(dir) {
  const list = focusables(), cur = document.activeElement;
  if (!list.includes(cur)) { list[0]?.focus(); return; }
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, score = Infinity;
  for (const e of list) {
    if (e === cur) continue;
    const q = e.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2;
    let main, side;
    if (dir === 'down') { if (q.top < r.bottom - 2) continue; main = q.top - r.bottom; side = Math.abs(x - cx); }
    else if (dir === 'up') { if (q.bottom > r.top + 2) continue; main = r.top - q.bottom; side = Math.abs(x - cx); }
    else if (dir === 'right') { if (q.left < r.right - 2 || q.bottom < r.top || q.top > r.bottom) continue; main = q.left - r.right; side = Math.abs(y - cy); }
    else { if (q.right > r.left + 2 || q.bottom < r.top || q.top > r.bottom) continue; main = r.left - q.right; side = Math.abs(y - cy); }
    const s = main + side * 0.6;
    if (s < score) { score = s; best = e; }
  }
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (best === list[0]) panel.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (dir === 'down' || dir === 'up') panel.scrollBy({ top: dir === 'down' ? 160 : -160, behavior: 'smooth' });
}

window.junctionPad = k => {
  if (!document.body.classList.contains('open')) return;
  if (k === 'b') back();
  else if (k === 'a') {
    const el = document.activeElement;
    if (el?.matches('button')) el.click();
    else if (el?.matches('textarea')) el.setSelectionRange(el.value.length, el.value.length);
  } else if (['up', 'down', 'left', 'right'].includes(k)) move(k);  // also out of the note: a controller can't type
};

panel.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) act(b.dataset.act, b);
});
panel.addEventListener('input', e => {
  if (e.target.id !== 'ov-note') return;
  const saved = $('#ov-saved');
  if (saved) saved.textContent = '';
  clearTimeout(noteTimer);
  noteTimer = setTimeout(saveNote, 700);
});
addEventListener('keydown', e => {
  if (!document.body.classList.contains('open')) return;
  if (e.key === 'Escape') { e.preventDefault(); back(); return; }
  if (e.target.matches?.('textarea')) return;  // the arrows move the caret there
  const dir = { ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
  if (dir) { e.preventDefault(); move(dir); }
});
// Nothing to drag, select or open in here: it's a panel over a game, not a page.
addEventListener('contextmenu', e => { if (!e.target.matches?.('textarea')) e.preventDefault(); });
addEventListener('dragstart', e => e.preventDefault());
