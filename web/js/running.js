// ---------- a game you started: "Playing" until it closes ----------
// The app tells the page which of the games it started are starting or running (junctionRunning). Their Play
// buttons say Starting… and then Playing: pressing it switches to the game, and a cross beside it closes the game.
const STARTING_FOR = 60;  // seconds the button says Starting… (the app keeps watching for longer, for slow launchers)
function runningCopy(t) {
  const now = Date.now() / 1000;
  let starting = null;
  for (const c of t?.copies || (t ? [t] : [])) {
    const r = state.running[c.id];
    if (r?.state === 'playing') return [c, 'playing'];
    if (r && now - r.since < STARTING_FOR) starting ||= [c, 'starting'];
  }
  return starting;
}
// Every Play button on screen shows its game's state. Run again after anything is drawn (an observer does that).
function markRunning() {
  for (const el of document.querySelectorAll('#play, button.pill[data-quick]')) {
    const t = el.id === 'play' ? shownGame() : findGame(el.dataset.quick);
    const run = t && runningCopy(t), want = run ? `${run[1]}:${run[0].id}` : '';
    if ((el.dataset.run || '') === want) continue;
    if (!('orig' in el.dataset)) el.dataset.orig = el.innerHTML;
    const group = el.parentElement?.matches('.run-group') ? el.parentElement : null;
    el.classList.toggle('running', run?.[1] === 'playing');
    el.classList.toggle('launching', run?.[1] === 'starting');
    if (!run) {
      el.innerHTML = el.dataset.orig;
      el.removeAttribute('aria-label');
      delete el.dataset.orig; delete el.dataset.run;
      if (group) { const had = document.activeElement === group.querySelector('.stop-x'); group.replaceWith(el); if (had) el.focus({ preventScroll: true }); }
      continue;
    }
    el.dataset.run = want;
    if (run[1] === 'starting') {
      el.innerHTML = `${ICON.play}<span>Starting…</span>`;
      if (group) group.replaceWith(el);
      continue;
    }
    el.innerHTML = '<span class="run-dot" aria-hidden="true"></span><span class="lbl">Playing</span><span class="lbl-stop">Stop</span>';
    el.setAttribute('aria-label', `Playing ${t.name}. Switch to the game`);
    if (!group) {
      const had = el === document.activeElement, g = document.createElement('span');
      g.className = 'run-group';
      el.replaceWith(g);
      g.append(el);
      g.insertAdjacentHTML('beforeend', `<button class="pill stop-x" data-stop="${esc(run[0].id)}" aria-label="Stop ${esc(t.name)}" title="Stop">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></button>`);
      if (had) el.focus({ preventScroll: true });
    } else group.querySelector('.stop-x').dataset.stop = run[0].id;
  }
}
// The app's list replaces the page's, except for a game whose Play the app is still busy with (a Steam switch
// takes a while): that one keeps saying Starting…
play.waiting = new Set();
window.junctionRunning = m => {
  const had = state.running;
  state.running = m || {};
  for (const id of play.waiting) if (had[id] && !state.running[id]) state.running[id] = had[id];
  markRunning();
  launchSeesGame();
  watchSessions();
  if (anyGamePlaying()) stopTrailer();
};
new MutationObserver(() => {
  if (markRunning.queued || (!Object.keys(state.running).length && !document.querySelector('[data-run]'))) return;
  markRunning.queued = requestAnimationFrame(() => { markRunning.queued = 0; markRunning(); });
}).observe(document.getElementById('app'), { childList: true, subtree: true });
async function focusGame(id) {
  const res = await host.focusGame(id).catch(() => null);
  const t = findGame(id);
  if (res?.prototype) return toast(`Preview only: the app switches to ${t?.name || 'the game'}.`);
  if (!res?.ok) toast(res?.error || 'Junction couldn’t switch to the game.');
}
// Asks first (Cancel is the default): closing a game loses what isn't saved in it.
function stopDialog(id) {
  const t = findGame(id), c = t?.copies?.find(x => x.id === id) || t;
  if (!t) return;
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog uninstall" role="dialog" aria-modal="true" aria-labelledby="stop-title">
        <h2 id="stop-title">Stop ${esc(t.name)}?</h2>
        <p class="hint">Junction closes the game. Anything you haven’t saved in it is lost.</p>
        <div class="row-btns">
          <button type="button" class="btn" id="stop-cancel">Cancel</button>
          <button type="button" class="btn danger" id="stop-yes">Stop game</button>
        </div>
      </div>
    </div>`;
  $('#stop-cancel').focus();
  $('#stop-cancel').onclick = () => closeLayer();
  closeOnScrim();
  $('#stop-yes').onclick = async () => {
    closeLayer();
    document.querySelectorAll(`[data-stop="${CSS.escape(id)}"]`).forEach(x => x.closest('.run-group')?.classList.add('stopping'));
    const res = await host.stopGame(id).catch(() => null);
    document.querySelectorAll('.run-group.stopping').forEach(x => x.classList.remove('stopping'));
    if (res?.prototype) return toast(`Preview only: the app closes ${t.name}.`, c.launcher);
    if (!res?.ok) return toast(res?.error || `Junction couldn’t stop ${t.name}.`, c.launcher);
    delete state.running[id];
    markRunning();
    toast(res.how === 'ended' ? `${t.name} didn’t close by itself, so Junction ended it.` : `Closed ${t.name}.`, c.launcher);
  };
}

