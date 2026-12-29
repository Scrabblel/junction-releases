// ---------- updates: a newer Junction on GitHub ----------
// The app checks GitHub now and then and says so here. A dot on your picture, one toast per version,
// and "Update to …" at the top of the menu; the dialog downloads it and the installer does the rest.
let updateState = null;
window.junctionUpdate = info => {
  updateState = info;
  const rel = info?.available;
  $('#signed-in').classList.toggle('has-update', !!rel);
  if (rel && prefs.updateToasted !== rel.version) {
    prefs.updateToasted = rel.version;
    savePrefs();
    toast(`Junction ${rel.version} is out. Open the menu under your picture to update.`);
  }
};
// ---------- launcher sign-ins that ran out (Epic, EA, Ubisoft) ----------
// Told the same way as an update: a dot on your picture, one toast each time a sign-in runs out, and
// "Sign in to … again" at the top of the menu. The app says which have run out with every library it sends.
// Only for a launcher whose own app is on this PC: without it, there's nothing of theirs to keep up to date.
const SIGN_IN_NAMES = { epic: 'Epic Games', ea: 'EA app', ubisoft: 'Ubisoft Connect' };
const expiredSignIns = () => Object.keys(lib.signins || {})
  .filter(k => lib.signins[k].expired && SIGN_IN_NAMES[k] && (lib.clientsOnPc || []).includes(k));
function checkSignIns() {
  const out = expiredSignIns(), before = prefs.signInToasted || [];
  $('#signed-in').classList.toggle('needs-signin', out.length > 0);
  // Forget the ones that are signed in again, so running out again later is told again.
  const told = before.filter(k => out.includes(k)), fresh = out.filter(k => !told.includes(k));
  if (fresh.length) toast(`Your ${fresh.map(k => SIGN_IN_NAMES[k]).join(' and ')} sign-in has run out, so its play time can't update. Open the menu under your picture to sign in again.`, fresh[0]);
  if (fresh.length || told.length !== before.length) { prefs.signInToasted = [...told, ...fresh]; savePrefs(); }
}
// Steam isn't answering (it refuses this connection for a while after many questions, or there's no internet): what
// Junction knew stays, and this says why it can be a bit out of date. A dot on your picture, a line in its menu and
// in Friends, and once in a few words.
const steamQuiet = () => (accounts().length && lib.steamQuiet) || null;
const steamQuietUntil = q => (q.until > Date.now() / 1000 ? new Date(q.until * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
function steamQuietText(q) {
  const at = steamQuietUntil(q);
  return `Steam isn’t answering right now, so play time, friends and achievements can be a bit out of date. ${at
    ? `Junction tries again by itself at ${at}.` : 'Check your internet connection, or rescan in a while.'}`;
}
function checkSteam() {
  const q = steamQuiet(), si = $('#signed-in');
  si.classList.toggle('steam-quiet', !!q);
  if (q) si.title += ' · Steam isn’t answering right now';
  if (!q) checkSteam.told = false;
  else if (!checkSteam.told && !$('#layer .scrim')) { checkSteam.told = true; toast(steamQuietText(q), 'steam'); }
}
async function signInAgain(store, b) {
  const v = b.querySelector('.pm-val'), menu = b.closest('#ctx');
  if (signInRow.busy) return;
  v.textContent = 'Signing in…';
  signInRow.busy = true;
  const res = await host.signIn(store).catch(() => null);
  signInRow.busy = false;
  if (!res?.ok) { v.textContent = 'Expired'; return toast(res?.error || 'Junction couldn’t sign in. Try again.'); }
  if ($('#ctx') === menu) closeMenu();
  lib.signins = { ...lib.signins, [store]: { name: res.name, expired: false } };
  checkSignIns();
  toast(`Signed in as ${res.name}. ${SIGN_IN_NAMES[store]} play time shows up in a moment.`, store);
}
const updateMB = n => (n / 1048576).toFixed(1);
// Release notes are written in GitHub's Markdown; this shows the common parts (headings, lists, bold).
function mdLite(text) {
  const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
  let html = '', list = null;
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    let m;
    if (!line) { close(); continue; }
    if ((m = line.match(/^#{1,6}\s+(.*)/))) { close(); html += `<h3>${inline(m[1])}</h3>`; continue; }
    if ((m = line.match(/^(?:[-*]|\d+\.)\s+(.*)/))) {
      const kind = /^\d/.test(line) ? 'ol' : 'ul';
      if (list !== kind) { close(); html += `<${kind}>`; list = kind; }
      html += `<li>${inline(m[1])}</li>`;
      continue;
    }
    close();
    html += `<p>${inline(line)}</p>`;
  }
  close();
  return html;
}
function updateDialog() {
  const rel = updateState?.available;
  if (!rel) return;
  const can = updateState.canInstall;
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog keys update" role="dialog" aria-modal="true" aria-labelledby="update-title">
        <h2 id="update-title">Junction ${esc(rel.version)} is out</h2>
        <p class="hint">You have ${esc(updateState.current)}. ${can
          ? `The update is ${updateMB(rel.size || 0)} MB. Junction closes, updates and opens again by itself. Your games, keys and settings stay as they are.`
          : 'This copy runs from source, so get the new installer from the release page.'}</p>
        <div class="update-notes">${mdLite(rel.notes) || '<p>No notes for this version.</p>'}</div>
        <div class="update-bar" hidden><span></span></div>
        <p class="key-msg" aria-live="polite"></p>
        <div class="row-btns">
          <button class="btn" type="button" id="update-later">Later</button>
          <button class="btn primary" type="button" id="update-now">${can ? 'Update now' : 'Open the release page'}</button>
        </div>
      </div>
    </div>`;
  const msg = $('#layer .key-msg'), now = $('#update-now'), later = $('#update-later'), bar = $('#layer .update-bar');
  later.onclick = closeLayer;
  $('#scrim').onclick = e => { if (e.target.id === 'scrim' && !now.disabled) closeLayer(); };
  now.onclick = async () => {
    if (!can) return host.openUrl(rel.page);
    now.disabled = later.disabled = true;
    bar.hidden = false;
    msg.className = 'key-msg';
    msg.textContent = 'Downloading…';
    const res = await host.installUpdate().catch(() => null);
    if (res?.ok) return;
    now.disabled = later.disabled = false;
    bar.hidden = true;
    msg.className = 'key-msg bad';
    msg.textContent = res?.error || 'Junction couldn’t download the update. Try again later.';
  };
  now.focus();
}
window.junctionUpdateProgress = p => {
  const bar = $('#layer .update-bar span'), msg = $('#layer .update .key-msg');
  if (!bar || !msg) return;
  if (p.stage === 'downloading') {
    bar.style.width = `${p.total ? Math.round(p.done / p.total * 100) : 0}%`;
    msg.textContent = `Downloading… ${updateMB(p.done)} of ${updateMB(p.total)} MB`;
  } else if (p.stage === 'installing') {
    bar.style.width = '100%';
    msg.textContent = 'Installing. Junction closes now and opens again in a moment.';
  }
};

// The first start after an update: what changed since the version that ran before.
function whatsNewDialog(info) {
  if (!info) return;
  // Something else is open (the setup, a dialog): show this once it's closed. A toast doesn't count.
  if ($('#layer > :not(.toast)')) return setTimeout(() => whatsNewDialog(info), 1500);
  const many = info.releases.length > 1;
  const notes = info.releases.map(r => `${many ? `<h3 class="wn-version">${esc(r.version)}</h3>` : ''}${mdLite(r.notes) || '<p>No notes for this version.</p>'}`).join('');
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog keys update whats-new" role="dialog" aria-modal="true" aria-labelledby="wn-title">
        <h2 id="wn-title">What’s new in Junction ${esc(info.version)}</h2>
        <p class="hint">Junction updated from ${esc(info.from)}.</p>
        ${notes ? `<div class="update-notes">${notes}</div>`
          : `<p class="hint">Junction couldn’t load the notes right now. They’re on the release page.</p>`}
        <div class="row-btns">
          ${notes ? '' : '<button class="btn" type="button" id="wn-page">Release page</button>'}
          <button class="btn primary" type="button" id="wn-ok">Got it</button>
        </div>
      </div>
    </div>`;
  $('#wn-ok').onclick = closeLayer;
  if ($('#wn-page')) $('#wn-page').onclick = () => host.openUrl(info.page);
  closeOnScrim();
  $('#wn-ok').focus();
}

// ---------- the window's own title bar (only in the app) ----------
async function ownTitleBar() {
  const info = await host.windowInfo().catch(() => null);
  if (!info?.custom) return;
  document.documentElement.classList.add('own-frame');
  $('#win-ctl').hidden = false;
  junctionWindowState(info.maximized);
  measureTop();
}
// The app says so when the window is maximized or restored (also by Snap, or a double-click on the bar).
window.junctionWindowState = max => {
  document.documentElement.classList.toggle('win-max', !!max);
  const b = $('#win-ctl [data-win="maximize"]');
  b.title = max ? 'Restore' : 'Maximize';
  b.setAttribute('aria-label', b.title);
};
$('#win-ctl').addEventListener('click', e => {
  const b = e.target.closest('[data-win]');
  if (b) host.windowAction(b.dataset.win);
});

(async function start() {
  // The very first start scans before there's anything to show. Later ones are quicker than this.
  const scanning = host.inWindow && setTimeout(() => { firstScan = true; scanPage(); }, 900);
  await host.ready();
  await syncSaved();
  host.running().then(m => window.junctionRunning(m)).catch(() => {});
  ownTitleBar();
  syncBigScreen();
  host.updateInfo().then(i => i && junctionUpdate(i)).catch(() => {});
  try {
    lib = await host.library();
  } catch {
    clearTimeout(scanning);
    firstScan = false;
    $('#main').innerHTML = `<div class="page"><p class="empty">Couldn't load your library. Reload the page to try again.</p></div>`;
    return;
  }
  clearTimeout(scanning);
  firstScan = false;
  buildTitles();
  stampScan();
  render();
  pollDownloads();
  setTimeout(backupRestored, 1800);  // after the opening animation
  host.takePlay().then(id => id && window.junctionTrayPlay(id)).catch(() => {});
  // The first time the app opens on a PC with no keys at all, a short welcome sets it up.
  if (host.inApp) host.settings().then(info => {
    try {
      if (info?.money?.locale) {
        moneyStyle = { ...info.money, locale: new Intl.NumberFormat(info.money.locale).resolvedOptions().locale };
        moneyFormats = {};
      }
    } catch { /* a locale the page doesn't know: keep the default */ }
    // Junction used to show Dutch prices to everyone: once, it says which country the prices are for now.
    if (info?.setupDone && !info.countryChosen) { countryNote = info.country; host.setCountry(info.country); }
    if (!info || info.setupDone) return true;
    if (info.prices || info.accounts.some(a => a.key)) { host.setOption('setupDone', true); return true; }
    setTimeout(setupWizard, 1200);  // after the opening animation
    return false;
  })
    // Just updated: what's new, once the opening animation is over. (After the above: both save settings.)
    .then(set => host.whatsNew().then(info => {
      if (info) setTimeout(() => whatsNewDialog(info), 1500);
      perfectSoon(4000);  // one that was still waiting when Junction closed
      if (set) setTimeout(recapInvite, info ? 2500 : 1800);  // not right after the first setup: next time
    }))
    .catch(() => {});
  // Prices load even when Junction starts in the tray, so wishlist deals are checked.
  if (host.inApp) setTimeout(loadStoreQuiet, 20000);
  const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
  tick();
  setInterval(tick, 20000);
})();
