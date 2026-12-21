// ---------- earlier play time: hours from before Junction counted a game, typed in ----------
// Only for copies whose launcher doesn't give Junction its history (Xbox, Battle.net, Rockstar, your own games, and
// Epic, EA or Ubisoft games without a launcher total). Steam and GOG Galaxy count everything themselves.
const knowsHistory = c => c.launcher === 'steam' || c.playtimeFrom === 'launcher'
  || (c.launcher === 'gog' && /GalaxyClient/i.test(c.launch || ''));
const earlierCopy = t => (t.copies || [t]).filter(c => !knowsHistory(c)).sort((a, b) => !!b.playtimeEarlier - !!a.playtimeEarlier)[0] || null;
// Installed copies Junction can hand to an uninstaller (games you added yourself are only removed from Junction).
const uninstallable = t => t.copies.filter(c => isInstalled(c) && c.launcher !== 'manual');
// Asks first (Cancel is the default), then the game's own launcher uninstalls it. Junction never deletes game files;
// the install watcher notices when the game is gone.
function uninstallDialog(t) {
  const copies = uninstallable(t);
  if (!copies.length) return;
  const opener = { epic: 'the Epic Games Launcher', xbox: 'Windows’ list of installed apps' };
  const what = c => opener[c.launcher]
    ? `${lib.launchers[c.launcher]} can’t be asked to uninstall from outside, so Junction opens ${opener[c.launcher]}. Choose Uninstall on ${t.name} there.`
    : `${lib.launchers[c.launcher]} uninstalls it${c.sizeBytes ? ` and frees ${size(c.sizeBytes)}` : ''}. It may ask you to confirm once more.`;
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog uninstall" role="dialog" aria-modal="true" aria-labelledby="un-title">
        <h2 id="un-title">Uninstall ${esc(t.name)}?</h2>
        ${copies.length > 1 ? `
          <p class="hint">It’s installed with ${copies.length} launchers. Which copy?</p>
          <div class="options">${copies.map((c, i) => `
            <button class="option" data-un="${i}" style="${lineVar(c.launcher)}"><i></i>
              <span class="o-main"><b>${esc(lib.launchers[c.launcher])}</b><span>${c.sizeBytes ? `Installed · ${esc(size(c.sizeBytes))}` : 'Installed'}</span></span>
              <span class="o-act">Uninstall</span></button>`).join('')}</div>`
        : `<p class="hint">${esc(what(copies[0]))}</p>`}
        <p class="hint">Your play time, achievements and favourites stay in Junction.</p>
        <div class="row-btns">
          <button type="button" class="btn" id="un-cancel">Cancel</button>
          ${copies.length > 1 ? '' : `<button type="button" class="btn ${opener[copies[0].launcher] ? 'primary' : 'danger'}" data-un="0">${opener[copies[0].launcher] ? `Open ${esc(lib.launchers[copies[0].launcher])}` : 'Uninstall'}</button>`}
        </div>
      </div>
    </div>`;
  $('#un-cancel').focus();
  $('#un-cancel').onclick = () => closeLayer();
  $('#scrim').onclick = async e => {
    if (e.target.id === 'scrim') return closeLayer();
    const b = e.target.closest('[data-un]');
    if (!b) return;
    const c = copies[Number(b.dataset.un)];
    closeLayer();
    const res = await host.uninstall(c).catch(() => null);
    if (res?.prototype) return toast(`Preview only: the app asks ${lib.launchers[c.launcher]} to uninstall ${t.name}.`, c.launcher);
    if (!res?.ok) return toast(res?.error || 'Junction couldn’t start the uninstall. Try again.', c.launcher);
    toast(res.how === 'open' ? `Opened ${res.where || lib.launchers[c.launcher]}. Choose Uninstall on ${t.name} there.`
      : `${lib.launchers[c.launcher]} is uninstalling ${t.name}. Junction updates your library when it’s gone.`, c.launcher);
  };
}

function earlierDialog(t) {
  const c = earlierCopy(t);
  if (!c) return;
  const had = (c.playtimeEarlier || 0) / 60, counted = hours(c.playtimeCounted || 0);
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <form class="dialog" id="early-form">
        <h2>Earlier play time</h2>
        <label>Hours you played ${esc(t.name)} before Junction counted it
          <input id="early-hours" inputmode="decimal" autocomplete="off" placeholder="e.g. 86" value="${had ? +had.toFixed(1) : ''}"></label>
        <p class="hint">${esc(lib.launchers[c.launcher] || 'This launcher')} doesn’t tell Junction how long you played before.
          Junction adds its own timing on top${counted ? `: it has counted ${counted} so far` : ''}.</p>
        <div class="row-btns">
          ${had ? '<button type="button" class="btn" id="early-remove">Remove</button>' : ''}
          <button type="button" class="btn" id="early-cancel">Cancel</button>
          <button type="submit" class="btn primary">Save</button>
        </div>
      </form>
    </div>`;
  const input = $('#early-hours');
  input.focus(); input.select();
  const save = async value => {
    const res = await host.setEarlierPlaytime(c.id, value).catch(() => null);
    if (!res?.ok) return toast(res?.error || 'Junction couldn’t save that. Try again.');
    closeLayer();
    toast(value ? `Added ${hours(Math.round(value * 60))} of earlier play time to ${t.name}.` : `Removed the earlier play time from ${t.name}.`);
  };
  $('#early-cancel').onclick = () => closeLayer();
  $('#early-remove')?.addEventListener('click', () => save(0));
  closeOnScrim();
  $('#early-form').onsubmit = e => {
    e.preventDefault();
    const value = Number(input.value.trim().replace(',', '.'));
    if (!input.value.trim() || !Number.isFinite(value) || value < 0 || value > 100000) {
      input.focus(); return toast('Type the hours as a number, like 86 or 12.5.');
    }
    save(value);
  };
}

function collectionDialog(t, many) {
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <form class="dialog" id="col-form">
        <h2>New collection</h2>
        <label>Name<input id="col-name" required maxlength="40" placeholder="e.g. Co-op with friends"></label>
        ${t ? `<p class="hint">${esc(t.name)} goes in it straight away.</p>` : many ? `<p class="hint">The ${many.length} games you picked go in it straight away.</p>` : ''}
        <div class="row-btns">
          <button type="button" class="btn" id="col-cancel">Cancel</button>
          <button type="submit" class="btn primary">Create</button>
        </div>
      </form>
    </div>`;
  $('#col-name').focus();
  $('#col-cancel').onclick = () => closeLayer();
  closeOnScrim();
  $('#col-form').onsubmit = e => {
    e.preventDefault();
    const name = $('#col-name').value.trim();
    if (!name) { $('#col-name').value = ''; $('#col-name').focus(); return toast('Give the collection a name.'); }
    if ([...prefs.collections, ...(prefs.smart || [])].some(c => c.name.toLowerCase() === name.toLowerCase())) return toast(`You already have a collection called ${name}.`);
    prefs.collections.push({ name, ids: t ? keepIds(t) : many ? [...new Set(many.flatMap(keepIds))] : [] });
    if (many) clearPicked();
    savePrefs();
    $('#layer').innerHTML = '';
    render();
    toast(t ? `Created ${name} with ${t.name} in it.` : many ? `Created ${name} with ${many.length} games in it.` : `Created ${name}. Add games from their pages.`);
  };
}

// The Library's filters as they are now, saved under a name: a smart collection.
function smartDialog() {
  const rules = { scope: prefs.scope, lines: [...state.lines], accounts: [...state.accounts], genre: state.genre || '',
    collection: prefs.collections.some(c => c.name === state.collection) ? state.collection : '', query: state.query.trim(), special: state.special || '' };
  const n = titles.filter(t => fitsRules(t, rules)).length;
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <form class="dialog" id="smart-form">
        <h2>New smart collection</h2>
        <p class="hint">It keeps itself up to date: ${esc(rulesSay(rules))}. That’s ${n} ${n === 1 ? 'game' : 'games'} now.</p>
        <label>Name<input id="smart-name" required maxlength="40" placeholder="e.g. Racing, installed"></label>
        <div class="row-btns">
          <button type="button" class="btn" id="smart-cancel">Cancel</button>
          <button type="submit" class="btn primary">Save</button>
        </div>
      </form>
    </div>`;
  $('#smart-name').focus();
  $('#smart-cancel').onclick = () => closeLayer();
  closeOnScrim();
  $('#smart-form').onsubmit = e => {
    e.preventDefault();
    const name = $('#smart-name').value.trim();
    if (!name) return toast('Give the smart collection a name.');
    if ([...prefs.collections, ...(prefs.smart || [])].some(c => c.name.toLowerCase() === name.toLowerCase())) return toast(`You already have a collection called ${name}.`);
    prefs.smart = [...(prefs.smart || []), { name, rules }];
    savePrefs();
    closeLayer();
    resetLibraryFilters();
    state.collection = name;
    render();
    toast(`Saved ${name}. It’s on Home and under All collections, and fills itself.`);
  };
}

let toastTimer;
function toast(msg, line) {
  clearTimeout(toastTimer);
  $('#layer').querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  if (line) el.style.setProperty('--c', `var(--line-${line})`);
  el.textContent = msg;
  $('#layer').append(el);
  toastTimer = setTimeout(() => el.remove(), Math.max(4200, msg.length * 60));  // a long one takes longer to read
}
function toggle(list, id, on) {
  const i = prefs[list].indexOf(id);
  if (on && i < 0) prefs[list].push(id);
  if (!on && i >= 0) prefs[list].splice(i, 1);
}

// steamId: the Steam account to play on. Junction switches Steam to it first when another one is signed in.
const switchNeeded = steamId => steamId && lib.steamSignedIn && steamId !== lib.steamSignedIn ? steamId : null;
function launchingFeedback(g) {
  const t = titleOf.get(g.id) || g;
  // The Play buttons say Starting… (markRunning), until the app sees the game running or gives up.
  if (state.running[g.id]?.state !== 'playing') state.running[g.id] = { state: 'starting', since: Date.now() / 1000 };
  markRunning();
  setTimeout(markRunning, STARTING_FOR * 1000 + 50);
  document.querySelectorAll(`#main [data-focus="${CSS.escape(t.id)}"] .play-hint, #main [data-focus="${CSS.escape(t.id)}"] .lplay`).forEach(el => {
    el.classList.add('launching');
    setTimeout(() => el.classList.remove('launching'), 2400);
  });
}
// Steam is set to show "Who's playing?" every time it starts, and Junction may not turn that off (Preferences).
const pickerSays = (steamId, button) => `Steam is asking who’s playing. Pick ${accountName(steamId)} there, then press ${button} again. `
  + 'To skip this next time, turn on Skip Steam’s account picker in Preferences.';
async function play(g, steamId) {
  launchingFeedback(g);
  showLaunch(g, steamId);
  play.waiting.add(g.id);
  const res = await host.play(g, steamId).finally(() => play.waiting.delete(g.id));
  const switchTo = switchNeeded(steamId);
  // Not started (an error, or the preview without the app): back to Play.
  if (!res || res.error || res.prototype || res.picker || !res.watching) hideLaunch();
  if (!res || res.error || res.prototype || !res.watching) setTimeout(() => { if (state.running[g.id]?.state !== 'playing') delete state.running[g.id]; markRunning(); }, res?.error ? 0 : 2400);
  if (res && res.prototype) toast(switchTo
    ? `Preview only: the app restarts Steam on ${accountName(switchTo)} (about 15 seconds), then starts ${g.name}.`
    : `Preview only: the app starts ${g.name} through ${LAUNCH_VIA[g.launcher]}.`, g.launcher);
  else if (res && res.error) toast(res.error, g.launcher);
  else if (res && res.picker) toast(pickerSays(steamId, 'Play'), g.launcher);
  else toast(`Starting ${g.name} through ${LAUNCH_VIA[g.launcher]}…`, g.launcher);
}
async function install(g, steamId) {
  const res = await host.install(g, steamId);
  const switchTo = switchNeeded(steamId);
  if (res && res.prototype) toast(switchTo
    ? `Preview only: the app restarts Steam on ${accountName(switchTo)}, then asks it to download ${g.name}.`
    : `Preview only: the app hands the install of ${g.name} to ${LAUNCH_VIA[g.launcher]}.`, g.launcher);
  else if (res && res.error) toast(res.error, g.launcher);
  else if (res && res.picker) toast(pickerSays(steamId, 'Install'), g.launcher);
  else toast((INSTALL_VIA[g.launcher] || INSTALL_VIA.steam)[1](g.name), g.launcher);
}

function addGameDialog() {
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <form class="dialog" id="add-form">
        <h2>Add a game</h2>
        <p class="hint">For games that aren't in a launcher Junction knows. ${host.inApp ? 'Browse to the game’s program (.exe), or type where it is.' : 'Type where the game’s program is.'}</p>
        <label>Name<input id="add-name" required placeholder="e.g. Factorio"></label>
        <label>Program<span class="add-path">
          <input id="add-path" required placeholder="C:\\Games\\Factorio\\bin\\x64\\factorio.exe">
          ${host.inApp ? '<button type="button" class="btn" id="add-browse">Browse…</button>' : ''}
        </span></label>
        <div class="row-btns">
          <button type="button" class="btn" id="add-cancel">Cancel</button>
          <button type="submit" class="btn primary">Add game</button>
        </div>
      </form>
    </div>`;
  $('#add-name').focus();
  $('#add-cancel').onclick = () => closeLayer();
  // Windows' own file picker; the program's own name fills in the Name when it's still empty.
  $('#add-browse')?.addEventListener('click', async () => {
    const got = await host.pickProgram();
    if (!got || !$('#add-path')) return $('#add-browse')?.focus();
    $('#add-path').value = got.path;
    if (!$('#add-name').value.trim()) $('#add-name').value = got.name;
    $('#add-form button[type=submit]').focus();
  });
  closeOnScrim();
  $('#add-form').onsubmit = e => {
    e.preventDefault();
    const name = $('#add-name').value.trim(), path = $('#add-path').value.trim();
    const g = { id: `manual:${Date.now()}`, name, launcher: 'manual', installDir: path.replace(/[\\/][^\\/]*$/, ''),
                launch: path, art: {}, playtimeMinutes: null, lastPlayed: null, hiddenByDefault: false };
    prefs.manual.push(g); savePrefs(); buildTitles();
    $('#layer').innerHTML = '';
    open(g.id);
    toast(`Added ${name}.`, 'manual');
  };
}

