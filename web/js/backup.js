// ---------- a backup of what's yours: collections, notes, play time, settings (Preferences › App) ----------
const backupDay = at => new Date(at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
async function backupDialog() {
  if (!host.inApp) return toast('In the Junction app, you save and restore backups here.');
  const info = await host.settings().catch(() => null);
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog backup" role="dialog" aria-modal="true" aria-labelledby="bk-title">
        <h2 id="bk-title">Back up and restore</h2>
        <p class="hint">A backup is one file with your collections, favourites, covers you picked, notes, the play time Junction counted, and your settings.
          Use it to move to a new PC, or to get everything back if something goes wrong.</p>
        <p class="hint">Your API keys and launcher sign-ins aren’t in it, to keep them safe: on a new PC, you enter them again. Your games aren’t in it either.</p>
        <p class="hint" id="bk-last">${info?.lastBackup ? `Last backup: ${esc(backupDay(info.lastBackup))}.` : 'You haven’t made a backup yet.'} Keep a copy off this PC, on a USB stick or in cloud storage.</p>
        <p class="key-msg" aria-live="polite"></p>
        <div class="row-btns">
          <button class="btn" type="button" id="bk-close">Close</button>
          <button class="btn" type="button" id="bk-restore">Restore a backup…</button>
          <button class="btn primary" type="button" id="bk-save">Save a backup…</button>
        </div>
      </div>
    </div>`;
  const msg = $('#layer .key-msg'), btns = [...document.querySelectorAll('#layer .row-btns .btn')];
  const busy = on => btns.forEach(b => { b.disabled = on; });
  closeOnScrim();
  $('#bk-close').onclick = () => closeLayer();
  $('#bk-save').onclick = async () => {
    busy(true);
    msg.className = 'key-msg'; msg.textContent = '';
    await savedSync.chain;  // a change that's still being saved belongs in it too
    const res = await host.backupSave().catch(() => ({ error: 'Junction couldn’t save the backup. Try again.' }));
    busy(false);
    if (!msg.isConnected) return;
    if (res?.ok) $('#bk-last').textContent = `Saved as “${res.name}” in ${res.folder}. Keep a copy off this PC, on a USB stick or in cloud storage.`;
    else if (res) { msg.className = 'key-msg bad'; msg.textContent = res.error; }
    $(res?.ok ? '#bk-close' : '#bk-save').focus();
  };
  $('#bk-restore').onclick = async () => {
    busy(true);
    msg.className = 'key-msg'; msg.textContent = '';
    const res = await pickBackup(backupDialog);
    busy(false);
    if (msg.isConnected && res?.error) { msg.className = 'key-msg bad'; msg.textContent = res.error; $('#bk-restore').focus(); }
  };
  $('#bk-save').focus();
}
// Pick a backup, show what's in it, and only then put it back. `cancel` opens what was open before.
async function pickBackup(cancel) {
  const b = await host.backupPick().catch(() => ({ error: 'Junction couldn’t open that file. Try again.' }));
  if (!b?.ok) return b;
  const n = (v, one, many = `${one}s`) => v && `${v} ${v === 1 ? one : many}`;
  const has = [n(b.favorites, 'favourite'), n(b.collections, 'collection'), n(b.covers, 'cover'), n(b.notes, 'note'), b.played && `play time of ${n(b.played, 'game')}`,
    n(b.accounts, 'Steam account')].filter(Boolean);
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog backup" role="dialog" aria-modal="true" aria-labelledby="bk-title">
        <h2 id="bk-title">Restore this backup?</h2>
        <p class="hint"><b>${b.made ? `From ${esc(backupDay(b.made))}` : 'No date in it'}</b>${b.version ? `, made with Junction ${esc(b.version)}` : ''}${has.length ? `: ${esc(listOf(has))}` : ''}.</p>
        <p class="hint">Your favourites, collections, covers, look and settings become what they were in the backup. Notes and play time are put together with what you have now, so you don’t lose any.</p>
        <p class="hint">Junction keeps a copy of how things are now, just in case.</p>
        <p class="key-msg" aria-live="polite"></p>
        <div class="row-btns">
          <button class="btn" type="button" id="bk-cancel">Cancel</button>
          <button class="btn primary" type="button" id="bk-go">Restore</button>
        </div>
      </div>
    </div>`;
  const msg = $('#layer .key-msg'), go = $('#bk-go'), no = $('#bk-cancel');
  no.onclick = () => cancel();
  no.focus();
  go.onclick = async () => {
    go.disabled = no.disabled = true;
    msg.className = 'key-msg'; msg.textContent = 'Restoring…';
    // Nothing the page still has may be saved over what's put back.
    await savedSync.chain;
    savedSync.ready = false;
    const res = await host.backupRestore().catch(() => null);
    if (res?.ok) {
      try { sessionStorage.setItem('junction.restored', '1'); } catch {}
      return location.reload();
    }
    savedSync.ready = true;
    go.disabled = no.disabled = false;
    msg.className = 'key-msg bad'; msg.textContent = res?.error || 'Junction couldn’t restore it. Try again.';
    go.focus();
  };
  return b;
}
// After restoring, the page has loaded itself again: say it worked, and what a backup can't bring along.
async function backupRestored() {
  try {
    if (!sessionStorage.getItem('junction.restored')) return;
    sessionStorage.removeItem('junction.restored');
  } catch { return; }
  const info = await host.settings().catch(() => null), out = info ? info.accounts.filter(a => !a.key).length : 0;
  if (!out) return toast('Your backup is back.');
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog backup" role="dialog" aria-modal="true" aria-labelledby="bk-title">
        <h2 id="bk-title">Your backup is back</h2>
        <p class="hint">${out === 1 ? 'One Steam account has' : `${out} Steam accounts have`} no API key on this PC. Add ${out === 1 ? 'it' : 'them'} again to see all your games and play time.
          If you signed in to Epic, EA or Ubisoft on your other PC, sign in again under Accounts and keys.</p>
        <div class="row-btns">
          <button class="btn" type="button" id="bk-close">Later</button>
          <button class="btn primary" type="button" id="bk-keys">Add ${out === 1 ? 'the key' : 'the keys'}</button>
        </div>
      </div>
    </div>`;
  closeOnScrim();
  $('#bk-close').onclick = () => closeLayer();
  $('#bk-keys').onclick = () => keysDialog('steam');
  $('#bk-keys').focus();
}
