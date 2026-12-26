// ---------- first start: a short welcome that sets Junction up ----------
// Small drawings of the layouts, for the setup's layout step.
const LAYOUT_PICS = {
  console: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect class="lp-bg" width="160" height="100"/>
    <rect class="lp-b" x="8" y="7" width="26" height="4" rx="2"/><rect class="lp-b" x="140" y="6" width="12" height="6" rx="3"/>
    <rect class="lp-a" x="8" y="22" width="48" height="10" rx="1"/><rect class="lp-b" x="8" y="37" width="32" height="3" rx="1.5"/>
    <rect class="lp-c" x="8" y="45" width="20" height="7" rx="3.5"/>
    ${[0, 1, 2, 3, 4, 5].map(n => `<rect class="${n ? 'lp-a' : 'lp-c'}" x="${8 + n * 25}" y="62" width="21" height="30" rx="2"/>`).join('')}</svg>`,
  classic: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect class="lp-bg" width="160" height="100"/>
    <rect class="lp-side" width="46" height="100"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => `<rect class="${n === 2 ? 'lp-c' : 'lp-a'}" x="6" y="${9 + n * 9.5}" width="${[34, 28, 31, 25, 33, 27, 30, 24, 32][n]}" height="4" rx="2"/>`).join('')}
    <rect class="lp-b" x="52" y="8" width="100" height="42" rx="3"/><rect class="lp-a" x="58" y="30" width="42" height="7" rx="1"/>
    <rect class="lp-c" x="58" y="41" width="20" height="6" rx="3"/>
    <rect class="lp-b" x="52" y="60" width="100" height="3" rx="1.5"/><rect class="lp-b" x="52" y="68" width="84" height="3" rx="1.5"/>
    <rect class="lp-b" x="52" y="76" width="92" height="3" rx="1.5"/><rect class="lp-b" x="52" y="84" width="70" height="3" rx="1.5"/></svg>`,
  big: `<svg viewBox="0 0 160 100" aria-hidden="true"><rect class="lp-bg" width="160" height="100"/>
    <rect class="lp-b" x="8" y="7" width="26" height="4" rx="2"/><rect class="lp-b" x="128" y="6" width="24" height="6" rx="3"/>
    <rect class="lp-ring" x="7" y="25" width="38" height="54" rx="4"/>
    ${[0, 1, 2, 3].map(n => `<rect class="lp-a" x="${10 + n * 37}" y="28" width="32" height="48" rx="3"/>`).join('')}
    <rect class="lp-a" x="10" y="85" width="36" height="4" rx="2"/></svg>`,
};
// Shown once, the first time the app opens on a PC without any keys. "Set up Junction again" in
// the profile menu brings it back. Every step can be skipped.
async function setupWizard() {
  if (!host.inApp) return toast('The Junction app walks you through this the first time it opens.');
  closeMenu();
  const info = await host.settings();
  host.setOption('setupDone', true);
  // With a prices key built in, there's nothing to set up for the Store.
  const found = Object.entries(lib.games.reduce((m, g) => ((m[g.launcher] = (m[g.launcher] || 0) + 1), m), {}))
    .sort((a, b) => b[1] - a[1]);
  // The launchers you can sign in to for their play time and achievements: the ones on this PC, or with games here.
  const signIns = Object.keys(SIGN_IN_NAMES).filter(k => (lib.clientsOnPc || []).includes(k) || found.some(([l]) => l === k));
  const steps = ['welcome', 'layout', 'country', info.accounts.length && 'steam', signIns.length && 'signins', !info.pricesBuiltIn && 'prices', 'ready'].filter(Boolean);
  const extra = steps.length - 4;  // the optional ones
  const optional = ['', 'one quick, optional step', 'two quick, optional steps', 'three quick, optional steps'][extra];
  const body = {
    welcome: () => `
      <div class="setup-logo">${$('.brand svg').outerHTML}</div>
      <h2>Welcome to Junction</h2>
      <p class="hint">Every game from every launcher in one place, and the lowest price across the official stores.
        ${optional ? `Pick how it looks, where you buy your games, and ${optional}.` : 'Just pick how it looks and where you buy your games.'}</p>
      ${found.length ? `<div class="setup-found" aria-label="Found on this PC">
        ${found.map(([l, n]) => `<span class="setup-launcher" style="${lineVar(l)}"><i></i>${esc(lib.launchers[l] || l)} <b>${n} ${n === 1 ? 'game' : 'games'}</b></span>`).join('')}
      </div>` : '<p class="hint">Junction didn’t find any launchers yet. Install one, then choose Rescan launchers under your profile picture.</p>'}
      <button type="button" class="link-btn" id="setup-backup">Moving from another PC? Restore a backup</button>`,
    layout: () => `
      <h2>How should Junction look?</h2>
      <p class="hint">You see the layout behind this window as soon as you pick it. You can switch any time in Preferences.</p>
      <div class="setup-layouts" role="radiogroup" aria-label="Layout">${Object.entries(LAYOUTS).map(([k, o]) => `
        <button type="button" class="setup-layout" role="radio" aria-checked="${k === (LAYOUTS[prefs.layout] ? prefs.layout : 'console')}" data-setup-layout="${k}">
          ${LAYOUT_PICS[k] || ''}<b>${esc(o.name)}</b><small>${esc(o.about)}</small></button>`).join('')}
      </div>`,
    country: () => `
      <h2>Where do you buy your games?</h2>
      <p class="hint">The Store shows the prices in this country, in its currency.</p>
      ${countryPickerHtml()}`,
    steam: () => keySection('steam', info) + '<p class="hint">Optional: without a key, Junction shows your installed Steam games and the ones Steam remembers.</p>'
      // Only when Steam is set to ask "Who's playing?" every time: then a game from Junction would wait at that screen.
      + (info.steamAsksWho ? `
      <div class="setup-opts setup-picker">
        <label class="check"><input type="checkbox" data-opt="skipSteamPicker" ${info.skipSteamPicker ? 'checked' : ''}> Skip Steam’s “Who’s playing?” screen</label>
      </div>
      <p class="hint">Steam is set to ask who’s playing every time it starts, so a game from Junction would wait until you pick an account.
        With this on, Junction turns that question off in Steam, also for when you open Steam yourself. You can change it later in Preferences.</p>` : ''),
    signins: () => `
      <h2>Your other launchers</h2>
      <p class="hint">Signed in, Junction shows the play time and achievements ${listOf(signIns.map(k => SIGN_IN_NAMES[k]))} count${signIns.length === 1 ? 's' : ''}${signIns.includes('ea') ? ', and the EA games you own' : ''}.
        You sign in on their own page; Junction never sees your password.</p>
      <div class="setup-signins">${signIns.map(k => {
        const s = info.signins?.[k], done = s && !s.expired;
        return `<button type="button" class="setup-signin${done ? ' done' : ''}" data-setup-signin="${k}" style="${lineVar(k)}">
          ${launcherIcon(k)}<span>${esc(SIGN_IN_NAMES[k])}</span><b>${done ? `Signed in as ${esc(s.name)}` : s?.expired ? 'Sign in again' : 'Sign in'}</b></button>`;
      }).join('')}</div>
      <p class="hint">Optional: without signing in, these games show the play time Junction counts itself.</p>`,
    prices: () => keySection('prices', info) + '<p class="hint">Optional: without it, the Store can’t show prices.</p>',
    ready: () => `
      <h2>You’re ready</h2>
      <div class="setup-opts">
        ${info.tray ? `<label class="check"><input type="checkbox" data-opt="closeToTray" ${info.closeToTray ? 'checked' : ''}> Keep Junction in the tray when you close the window</label>` : ''}
        <label class="check"><input type="checkbox" data-opt="startWithWindows" ${info.startWithWindows ? 'checked' : ''}> Start Junction when Windows starts</label>
      </div>
      <p class="hint">With a controller: <kbd class="pad">A</kbd> opens, <kbd class="pad">B</kbd> goes back, <kbd class="pad">Y</kbd> searches,
        <kbd class="pad">☰</kbd> opens settings, and <kbd class="pad">LB</kbd> <kbd class="pad">RB</kbd> switch tabs.</p>
      <p class="hint">With a mouse and keyboard: right-click a game for its menu, and <kbd>Ctrl</kbd> + <kbd>K</kbd> searches your games,
        the Store and Junction’s commands.</p>
      <p class="hint">You can change all of this later under your profile picture, top right.</p>`,
  };
  const show = i => {
    setupWizard.step = i;
    const last = i === steps.length - 1;
    $('#layer').innerHTML = `
      <div class="scrim" id="scrim">
        <div class="dialog keys setup" role="dialog" aria-modal="true" aria-label="Set up Junction">
          ${body[steps[i]]()}
          <div class="setup-foot">
            <span class="setup-dots" aria-label="Step ${i + 1} of ${steps.length}">${steps.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</span>
            ${i > 0 ? '<button class="btn" type="button" id="setup-back">Back</button>' : '<button class="btn" type="button" id="setup-skip">Skip setup</button>'}
            <button class="btn primary" type="button" id="setup-next">${last ? 'Start playing' : i === 0 ? 'Set up' : 'Next'}</button>
          </div>
        </div>
      </div>`;
    const dlg = $('#layer .dialog');
    wireKeys(dlg);
    if ($('#setup-backup')) $('#setup-backup').onclick = async () => {
      const res = await pickBackup(setupWizard);
      if (res?.error) toast(res.error);
    };
    if (steps[i] === 'country') {
      host.setCountry(info.country);  // the one shown first counts as chosen too
      wireCountryPicker(dlg, () => info.country, info.windowsRegion, code => {
        info.country = code;
        host.setCountry(code).then(res => res?.changed && forgetPrices());
      });
    }
    // A layout counts straight away, so the page behind shows it.
    dlg.querySelectorAll('[data-setup-layout]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.setupLayout;
      if (b.getAttribute('aria-checked') !== 'true') { prefs.layout = k; savePrefs(); applyLook(); render(); }
      show(i);
      $(`#layer [data-setup-layout="${k}"]`)?.focus();
    }));
    dlg.querySelectorAll('[data-setup-signin]').forEach(b => b.addEventListener('click', async () => {
      const k = b.dataset.setupSignin;
      if (signInRow.busy || b.classList.contains('done')) return;  // its window is open, or it's done
      b.querySelector('b').textContent = 'Signing in…';
      signInRow.busy = true;
      const res = await host.signIn(k).catch(() => null);
      signInRow.busy = false;
      if (res?.ok && lib.signins) { lib.signins = { ...lib.signins, [k]: { name: res.name, expired: false } }; checkSignIns(); }
      if (res?.ok) info.signins = { ...info.signins, [k]: { name: res.name, expired: false } };
      if (setupWizard.step === i && $('#layer .setup')) {  // still on this step (not moved on while signing in)
        show(i);
        $(`#layer [data-setup-signin="${k}"]`)?.focus();
      }
      if (!res?.ok) toast(res?.error || 'Junction couldn’t sign in. Try again.');  // after the redraw, which clears #layer
    }));
    dlg.addEventListener('change', async e => {
      const box = e.target.closest('[data-opt]');
      if (!box) return;
      const res = await host.setOption(box.dataset.opt, box.checked);
      if (!res?.ok) { box.checked = !box.checked; toast(res?.error || 'Junction couldn’t change that.'); }
      else info[box.dataset.opt] = box.checked;  // so Back and Next show it as chosen
    });
    $('#setup-next').onclick = () => (last ? closeLayer() : show(i + 1));
    $('#setup-back')?.addEventListener('click', () => show(i - 1));
    $('#setup-skip')?.addEventListener('click', closeLayer);
    $('#setup-next').focus();
  };
  setupWizard.back = () => (setupWizard.step > 0 ? show(setupWizard.step - 1) : closeLayer());
  setupWizard.redraw = async () => { Object.assign(info, await host.settings()); show(setupWizard.step); };
  show(0);
}

// ---------- where prices are for: a country, chosen in the setup or under Preferences > Prices ----------
const countryPickerHtml = () => `
      <label class="lsearch country-search">${ICON.search}<input id="country-q" type="search" placeholder="Type a country" autocomplete="off" aria-label="Search for a country"></label>
      <div class="country-list" id="country-list" role="listbox" aria-label="Countries"></div>`;
// The list under the search box. Without a search, the chosen country and Windows' region come first. Typing finds
// a country by its English name, its name in Windows' language, or its two-letter code; names that start with it first.
function wireCountryPicker(box, current, region, onPick) {
  const local = (() => { try { return new Intl.DisplayNames([moneyStyle.locale], { type: 'region' }); } catch { return null; } })();
  const fold = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const all = COUNTRIES.map(c => ({ c, name: countryName(c), find: fold(`${countryName(c)} ${local?.of(c) || ''}`) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const input = box.querySelector('#country-q'), list = box.querySelector('#country-list');
  const draw = () => {
    const q = fold(input.value.trim()), now = current();
    let shown;
    if (q) {
      const hits = all.filter(x => x.find.includes(q) || x.c.toLowerCase() === q);
      const early = x => x.c.toLowerCase() === q || x.find.split(/[\s,()-]+/).some(w => w.startsWith(q));
      shown = [...hits.filter(early), ...hits.filter(x => !early(x))];
    } else {
      const top = [...new Set([now, region].filter(Boolean))].map(c => all.find(x => x.c === c)).filter(Boolean);
      shown = [...top, ...all.filter(x => !top.includes(x))];
    }
    list.innerHTML = shown.map(x => `<button type="button" class="country" role="option" data-pick-country="${x.c}" aria-selected="${x.c === now}">
        <span>${esc(x.name)}</span>${x.c === region ? '<i>Windows’ region</i>' : ''}${x.c === now ? PM.check : ''}</button>`).join('')
      || `<p class="note">No country is called “${esc(input.value.trim())}”.</p>`;
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', e => {
    const first = list.querySelector('[data-pick-country]');
    if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
    if (e.key === 'Enter' && first) { e.preventDefault(); first.click(); }
  });
  list.addEventListener('keydown', e => {
    const btns = [...list.querySelectorAll('[data-pick-country]')], i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' && i < btns.length - 1) { e.preventDefault(); btns[i + 1].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? btns[i - 1] : input).focus(); }
  });
  list.addEventListener('click', e => {
    const b = e.target.closest('[data-pick-country]');
    if (!b) return;
    onPick(b.dataset.pickCountry);
    if (box.isConnected) {  // still open (the setup): show the new choice
      draw();
      list.querySelector(`[data-pick-country="${b.dataset.pickCountry}"]`)?.focus();
    }
  });
  draw();
}
async function countryDialog() {
  if (!host.inApp) return toast('In the Junction app, you choose here which country the Store’s prices are for.');
  const info = await host.settings().catch(() => null);
  if (!info) return;
  closeMenu();
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog country-dlg" role="dialog" aria-modal="true" aria-labelledby="country-title">
        <h2 id="country-title">Prices</h2>
        <p class="hint">Which country do you buy your games in? The Store shows the prices there, in its currency.</p>
        ${countryPickerHtml()}
        <div class="row-btns"><button type="button" class="btn" id="country-cancel">Cancel</button></div>
      </div>
    </div>`;
  closeOnScrim();
  $('#country-cancel').onclick = () => closeLayer();
  wireCountryPicker($('#layer .dialog'), () => info.country, info.windowsRegion, code => { closeLayer(); chooseCountry(code); });
  $('#country-q').focus();
}
// The prices the page has are for another country now: the next look at the Store fetches them again.
function forgetPrices() { store = null; storePromise = null; liveGames.clear(); liveFound.clear(); liveFailed = null; dlcLists.clear(); state.browse.maxPrice = ''; }
// Another country: the Store is fetched again for it, and the page that shows prices shows the wait.
async function chooseCountry(code) {
  const res = await host.setCountry(code);
  if (!res?.ok) return toast(res?.error || 'Junction couldn’t change that.');
  if (!res.changed) return toast(`The Store already shows prices for ${countryName(code)}.`);
  forgetPrices();
  toast(`Prices are for ${countryName(code)} now. Junction is fetching them.`);
  if (['store', 'wishlist', 'home'].includes(sectionOf(state.view))) render(); else loadStoreQuiet();
}

// ---------- reporting a problem, or suggesting something: both on Junction's GitHub page ----------
const GITHUB = 'https://github.com/scrabblel/junction-releases';
// The new issue starts with these questions, so a report says what's needed. Nothing personal goes in the link:
// the problem report itself is copied, and the person pastes it in.
const ISSUE_BODY = '**What did you do?**\n\n\n**What happened?**\n\n\n'
  + '**Problem report** (Junction copied it for you: paste it below this line)\n\n';

async function reportDialog() {
  if (!host.inApp) return toast('In the Junction app, this makes a report of your launchers and Junction’s log to send when something goes wrong.');
  const text = await host.problemReport();
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog keys report" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <h2 id="report-title">Report a problem</h2>
        <p class="hint">Something not working? Report it on GitHub (you need a free account there). Say what you did and
          what happened, and paste in this report: it lists your launchers, how many games Junction found, and its
          recent log. API keys and sign-ins are left out.</p>
        <textarea class="report-text" readonly aria-label="The report" spellcheck="false">${esc(text)}</textarea>
        <p class="key-msg" aria-live="polite"></p>
        <div class="row-btns">
          <button class="btn" type="button" id="report-file">Show as a file</button>
          <button class="btn" type="button" id="report-copy">Copy</button>
          <button class="btn primary" type="button" id="report-github">Copy and open GitHub</button>
          <button class="btn" type="button" id="report-done">Done</button>
        </div>
      </div>
    </div>`;
  const msg = $('#layer .key-msg');
  $('#report-copy').onclick = async () => {
    const res = await host.copyReport();
    msg.className = `key-msg${res?.ok ? '' : ' bad'}`;
    msg.textContent = res?.ok ? 'Copied. Paste it into your report.' : 'Junction couldn’t reach the clipboard. Try Show as a file instead.';
  };
  $('#report-github').onclick = async () => {
    const res = await host.copyReport();
    host.openUrl(`${GITHUB}/issues/new?body=${encodeURIComponent(ISSUE_BODY)}`);
    msg.className = `key-msg${res?.ok ? '' : ' bad'}`;
    msg.textContent = res?.ok ? 'Copied. GitHub opens in your browser: paste the report into the issue.'
      : 'GitHub opens in your browser, but Junction couldn’t reach the clipboard. Use Show as a file and attach the report.';
  };
  $('#report-file').onclick = async () => {
    const res = await host.showReport();
    msg.className = `key-msg${res?.error ? ' bad' : ''}`;
    msg.textContent = res?.error || 'The report is open in File Explorer, ready to attach to a message.';
  };
  $('#report-done').onclick = closeLayer;
  closeOnScrim();
  $('#report-github').focus();
}

// Ideas go to the Ideas section of Junction's GitHub Discussions, where others can vote for them.
function suggestDialog() {
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog keys" role="dialog" aria-modal="true" aria-labelledby="suggest-title">
        <h2 id="suggest-title">Suggest something</h2>
        <p class="hint">Missing something in Junction, or have an idea? Post it on GitHub (you need a free account there).</p>
        <p class="hint">Have a look at the other ideas first. If yours is already there, vote for it instead: the ideas
          with the most votes stand out.</p>
        <p class="key-msg" aria-live="polite"></p>
        <div class="row-btns">
          <button class="btn" type="button" id="suggest-see">See the ideas</button>
          <button class="btn primary" type="button" id="suggest-new">Suggest something</button>
          <button class="btn" type="button" id="suggest-cancel">Cancel</button>
        </div>
      </div>
    </div>`;
  const msg = $('#layer .key-msg');
  const open = url => { host.openUrl(url); msg.textContent = 'GitHub opens in your browser.'; };
  $('#suggest-see').onclick = () => open(`${GITHUB}/discussions/categories/ideas`);
  $('#suggest-new').onclick = () => open(`${GITHUB}/discussions/new?category=ideas`);
  $('#suggest-cancel').onclick = closeLayer;
  closeOnScrim();
  $('#suggest-see').focus();
}

// A game picked from the tray icon's menu: play it as if Play was pressed in Junction.
window.junctionTrayPlay = id => {
  const t = findGame(id);
  if (!t) return host.showWindow();
  if (playOptions(t).length > 1 && !savedOption(t)) host.showWindow();  // it asks which way to play
  startGame(t);
};

