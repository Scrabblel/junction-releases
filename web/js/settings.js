// ---------- settings: the menu under your profile picture (or the controller's ☰ button) ----------
// A short main list; everything else sits one level down. → or A opens a submenu, ← or B goes back.
async function profileMenu(page = 'main') {
  if (profileMenu.opening) return;
  closeMenu();
  profileMenu.opening = true;
  const info = host.inApp ? await host.settings().catch(() => null) : null;
  profileMenu.opening = false;
  closeMenu();
  const ic = (svg, cls = 'pm-ico') => `<span class="${cls}" aria-hidden="true">${svg}</span>`;
  const keyVal = tail => (tail ? 'Saved' : 'Not set');
  const toggle = (name, label, on, said) => ({ label, on, run: async (b) => {
    const res = await host.setOption(name, !info[name]);
    if (!res?.ok) return toast(res?.error || 'Junction couldn’t change that.');
    info[name] = !info[name];
    b.setAttribute('aria-checked', info[name]);
    toast(said[info[name] ? 1 : 0]);
  } });
  // The page's own on/off choices, kept with the other preferences (preferences.json).
  const prefToggle = (key, label, said, after) => ({ label, on: !!prefs[key], run: b => {
    prefs[key] = !prefs[key];
    savePrefs();
    b.setAttribute('aria-checked', prefs[key]);
    toast(said[prefs[key] ? 1 : 0]);
    after?.();
  } });
  // Layout, Style and Theme are one row each (only when there's a choice); the choices open in a side menu next to it.
  const lookNow = key => (key === 'layout' ? document.documentElement.dataset.layout : key === 'theme' ? prefs.theme : style());
  const lookChoices = (key, title, list) => Object.keys(list).length < 2 ? []
    : [{ label: title, value: list[lookNow(key)]?.name, fly: key }];
  const themes = { dark: { name: THEMES.dark }, light: { name: THEMES.light }, system: { name: THEMES.system, about: 'Light or dark, as Windows is set' } };
  const LOOKS = { layout: ['Layout', LAYOUTS], style: ['Style', STYLES], theme: ['Theme', themes] };
  const lookRows = [...lookChoices('layout', 'Layout', LAYOUTS), ...lookChoices('style', 'Style', STYLES),
    ...(STYLES[style()].themes ? lookChoices('theme', 'Theme', themes) : [])];
  const nKeys = info ? info.accounts.filter(a => a.key).length : 0;
  const pages = {
    main: { items: [
      ...(updateState?.available ? [{ icon: PM.update, label: `Update to ${updateState.available.version}`, value: 'New', cls: 'pm-update',
        run: () => (closeMenu(), updateDialog()) }] : []),
      ...expiredSignIns().map(store => ({ icon: launcherIcon(store), label: `Sign in to ${SIGN_IN_NAMES[store]} again`, value: 'Expired', cls: 'pm-update',
        run: b => signInAgain(store, b) })),
      ...(steamQuiet() ? [{ icon: launcherIcon('steam'), label: 'Steam isn’t answering', value: steamQuietUntil(steamQuiet()) ? `Again at ${steamQuietUntil(steamQuiet())}` : 'Try again',
        info: steamQuietText(steamQuiet()), run: () => (closeMenu(), steamQuietUntil(steamQuiet()) ? toast(steamQuietText(steamQuiet()), 'steam') : rescan()) }] : []),
      { icon: PM.key, label: 'Accounts and keys', go: 'keys' },
      { icon: PM.sliders, label: 'Preferences', go: 'prefs' },
      { icon: PM.refresh, label: 'Rescan launchers', run: () => (closeMenu(), rescan()) },
      // Asks GitHub right away, instead of waiting for the next check. With an update found, "Update to …" above replaces it.
      ...(updateState?.available ? [] : [{ icon: PM.update, label: 'Check for updates', value: updateState?.checked && !updateState.error ? 'Up to date' : '',
        run: async b => {
          const v = b.querySelector('.pm-val');
          if (!host.inApp) { v.textContent = 'Only in the app'; return; }
          v.textContent = 'Checking…';
          const info = await host.checkUpdates().catch(() => null);
          if (info) junctionUpdate(info);
          if (info?.available) { closeMenu(); return updateDialog(); }
          v.textContent = !info || info.error ? 'Couldn’t check' : 'Up to date';
        } }]),
      ...(prefs.layout === 'big' && host.inApp ? [{ icon: PM.full, label: bigFull ? 'Leave full screen' : 'Full screen', value: 'F11',
        run: () => (closeMenu(), syncBigScreen(!bigFull)) }] : []),
      { icon: PM.help, label: 'Help', go: 'help' },
    ] },
    keys: { title: 'Accounts and keys', items: [
      { icon: ICON.person, label: 'Steam accounts', value: info ? `${nKeys} of ${info.accounts.length} with a key` : '', run: () => (closeMenu(), keysDialog('steam')),
        info: 'Each Steam account needs its own free Steam API key, so Junction can show all its games, play time and achievements. '
          + 'Without one, you see your installed games and the ones Steam remembers.' },
      { icon: ICON.tag, label: 'Prices (IsThereAnyDeal)', value: !info ? '' : info.prices ? 'Your own key' : info.pricesBuiltIn ? 'Built in' : 'Not set', run: () => (closeMenu(), keysDialog('prices')),
        info: 'The Store’s prices come from IsThereAnyDeal. '
          + (info?.pricesBuiltIn ? 'Junction comes with a key for it, so you don’t need your own.' : 'It needs a free key from them.') },
      { icon: ICON.image, label: 'Cover art (SteamGridDB)', value: info ? keyVal(info.art) : '', run: () => (closeMenu(), keysDialog('art')),
        info: 'With a free SteamGridDB key, Junction gets covers for games Steam doesn’t sell. It’s optional.' },
      ...(info ? [{ label: 'Play time from launchers', heading: true }, signInRow(info, 'epic', 'Epic Games'), signInRow(info, 'ea', 'EA app'), signInRow(info, 'ubisoft', 'Ubisoft Connect')] : []),
    ] },
    // Preferences: the few on their own, the rest in a page each (Look, Trailers, App), so the list stays short.
    prefs: { title: 'Preferences', items: [
      ...(lookRows.length ? [{ label: 'Look', go: 'look', get value() { return [LAYOUTS, STYLES].map((l, i) => l[lookNow(['layout', 'style'][i])]?.name).filter(Boolean).join(' · '); } }] : []),
      { label: 'Home’s sections', value: 'Choose', run: () => (closeMenu(), homeSectionsDialog()) },
      { label: 'Trailers', go: 'trailers', get value() { return !prefs.trailers ? 'Off' : prefs.trailersFocus ? 'While in front' : 'On'; } },
      ...(info ? [{ label: 'App', go: 'app', value: '' }] : []),
      { label: 'Library', heading: true },
      { ...prefToggle('smartCollections', 'Smart collections', ['Smart collections are hidden. They come back when you turn this on again.',
        'You can now save the Library’s filters as a smart collection: in the Library, choose More › Save these filters as one.'], () => render()),
        info: 'A smart collection fills itself: it’s a set of Library filters with a name, such as “Racing, installed”. '
          + 'It shows on Home and in the Library like your other collections. Off by default.' },
      ...(info ? [
        { label: 'Prices', heading: true },
        { icon: ICON.tag, label: 'Country', value: countryName(info.country), run: () => (closeMenu(), countryDialog()),
          info: 'The Store shows prices for this country, in its currency. Until you pick one, it’s the country Windows is set to.' },
        ...(info.accounts.length ? [
          { label: 'Steam', heading: true },
          { ...toggle('skipSteamPicker', 'Skip Steam’s account picker', info.skipSteamPicker,
            ['Junction leaves Steam’s “Who’s playing?” screen as Steam is set.',
             'Junction now turns off Steam’s “Who’s playing?” screen when it starts a game, so the game starts right away.']),
            info: 'Steam can ask “Who’s playing?” every time it starts, so a game from Junction waits until you pick an account. '
              + 'When this is on, Junction turns that question off in Steam, also for when you open Steam yourself.' },
        ] : []),
      ] : []),
    ].filter(Boolean) },
    look: { title: 'Look', parent: 'prefs', items: lookRows },
    trailers: { title: 'Trailers', parent: 'prefs', items: [
      { ...prefToggle('trailers', 'Play trailers by themselves', ['Trailers won’t play by themselves anymore. A game’s clip waits for you to press play.',
        'A moment on a game on Home or in the Store now plays its trailer.'], () => { if (!prefs.trailers) { stopTrailer(); queueTrailer.appid = null; } }),
        info: 'On Home and in the Store, resting on a game for a moment plays its short trailer, without sound, and a game’s '
          + 'Media tab plays its clip. Not on Classic’s Home, and not while you’re playing a game. When this is off, a clip waits for you to press play.' },
      { ...prefToggle('trailersFocus', 'Only while Junction is in front', ['Trailers now also play while you’re using another window.',
        'Trailers now pause while you’re using another window.'], syncTrailers),
        info: 'Handy with Junction on a second monitor: trailers pause when you click into another window, and carry on when you come back to Junction.' },
    ] },
    app: { title: 'App', parent: 'prefs', items: info ? [
      info.tray && toggle('closeToTray', 'Keep in the tray when closed', info.closeToTray,
        ['Closing the window now quits Junction.', 'Closing the window now keeps Junction in the tray.']),
      info.tray && toggle('dealAlerts', 'Tell me about wishlist deals', info.dealAlerts,
        ['Junction won’t tell you about wishlist deals anymore.', 'Junction now tells you when a wishlist game gets cheaper.']),
      info.tray && toggle('trayNotice', 'Say it’s still running when closed', info.trayNotice,
        ['Junction won’t mention it’s in the tray anymore.', 'Junction now tells you it’s still running when you close the window.']),
      { ...toggle('guideButton', 'Xbox button opens Junction', info.guideButton,
        ['The Xbox button on your controller leaves Junction alone now.', 'The Xbox button on your controller now brings Junction to the front.']),
        info: 'Pressing the Xbox button on your controller brings Junction to the front, also from another program or the tray. '
          + 'While you’re playing a game, it opens the overlay instead (when that’s on). '
          + 'Windows’ own Game Bar opens on that button too: to stop that, turn off “Open Game Bar using this button on a controller” '
          + 'in Windows Settings › Gaming › Game Bar.' },
      { ...toggle('overlay', 'Overlay over games', info.overlay,
        ['The overlay is off now.', `The overlay is on: press the Xbox button${info.overlayKeyTaken ? '' : ` or ${info.overlayKey}`} while you play.`]),
        info: `While you play a game from your library, the Xbox button${info.overlayKeyTaken ? ` (another program already uses ${info.overlayKey})` : ` or ${info.overlayKey}`} opens a panel over it: your play time, `
          + 'the game’s achievements, Steam friends who are online, a note for the game, a reminder to stop, and buttons to close '
          + 'the game or open Junction. It works over games in a window or in borderless full screen.' },
      { ...prefToggle('perfectMoment', 'Celebrate a game at 100%', ['Junction won’t celebrate by itself anymore. The 100% button on the game’s page still does.',
        'When you unlock a game’s last achievement, Junction now celebrates it.'], () => { if (!prefs.perfectMoment) { prefs.perfectDue = []; savePrefs(); } }),
        info: 'When you unlock the last achievement of a game, Junction fills the screen with it once you’ve closed the game. '
          + 'It works for Steam, GOG, Epic, EA and Ubisoft games. You can watch it again with the 100% button on the game’s page.' },
      toggle('startWithWindows', 'Start with Windows', info.startWithWindows,
        ['Junction won’t start with Windows anymore.', 'Junction now starts when you sign in to Windows.']),
      info.tray && { ...toggle('startInTray', 'Start in the tray', info.startInTray,
        ['Junction now opens its window when it starts with Windows.', 'Junction now stays in the tray when it starts with Windows.']),
        info: 'When Junction starts with Windows, it opens its window. With this on, it waits in the tray instead, '
          + 'by the clock, until you open it.' },
      { label: 'Your data', heading: true },
      { label: 'Back up and restore', value: info.lastBackup ? new Date(info.lastBackup * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Never', run: () => (closeMenu(), backupDialog()) },
    ].filter(Boolean) : [] },
    help: { title: 'Help', items: [
      { icon: PM.spark, label: 'Set up Junction again', run: () => (closeMenu(), setupWizard()) },
      { icon: PM.report, label: 'Report a problem', run: () => (closeMenu(), reportDialog()) },
      { icon: PM.idea, label: 'Suggest something', run: () => (closeMenu(), suggestDialog()) },
    ] },
  };
  const me = accounts().find(a => a.steamId === lib.steamSignedIn);
  const menu = document.createElement('div');
  menu.id = 'ctx';
  menu.className = 'ctx profile';
  menu.dataset.kind = 'profile';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Accounts and settings');
  let items = [];
  // The side menu with the Layout, Style or Theme choices, next to its row: on the left of the menu, or on the right
  // when there's no room. Picking one applies it and opens the menu again, so the rows below can change too
  // (a style decides whether Theme shows).
  const closeFly = (refocus = true) => {
    const f = menu.fly;
    if (!f) return false;
    menu.fly = null;
    f.el.remove();
    f.from.setAttribute('aria-expanded', 'false');
    if (refocus) f.from.focus({ preventScroll: true });
    return true;
  };
  // A row's (i): its explanation beside the menu while the mouse is on the (i), after a tap on it, or once a keyboard
  // or controller rests on the row (a controller can't hover).
  const hideTip = () => { clearTimeout(menu.tipWait); menu.tip?.remove(); menu.tip = null; };
  const showTip = row => {
    hideTip();
    const it = row && items[Number(row.dataset.pm)];
    if (!it?.info || menu.fly) return;
    const el = document.createElement('div');
    el.className = 'pm-tip';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = it.info.split('\n').map(p => `<p>${esc(p).replace(/^([^:.]{1,24}):/, '<b>$1:</b>')}</p>`).join('');
    menu.append(el);
    menu.tip = el;
    const m = menu.getBoundingClientRect();
    el.classList.toggle('right', m.left - el.offsetWidth - 8 < 8);
    el.style.top = `${Math.max(-m.top + 8, Math.min(row.offsetTop - 8, innerHeight - m.top - el.offsetHeight - 8))}px`;
  };
  const byKeys = row => row.matches(':focus-visible') || document.documentElement.classList.contains('pad-input');
  menu.addEventListener('mouseover', e => { if (e.target.closest('[data-pm-info]')) showTip(e.target.closest('[data-pm]')); });
  menu.addEventListener('mouseout', e => {
    const row = e.target.closest('[data-pm-info]')?.closest('[data-pm]');
    if (row && !e.relatedTarget?.closest?.('[data-pm-info]') && !(row === document.activeElement && byKeys(row))) hideTip();
  });
  menu.addEventListener('focusin', e => {
    const row = e.target.closest('[data-pm]');
    hideTip();
    // Moving through the list stays quiet: the explanation comes once the focus rests on the row for a moment.
    if (row && byKeys(row) && items[Number(row.dataset.pm)]?.info) {
      menu.tipWait = setTimeout(() => { if (document.activeElement === row) showTip(row); }, 500);
    }
  });
  const openFly = (row, key) => {
    closeFly(false);
    hideTip();
    const [title, list] = LOOKS[key], now = lookNow(key);
    const el = document.createElement('div');
    el.className = 'pm-fly';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', title);
    el.innerHTML = `<div class="ctx-label">${esc(title)}</div>` + Object.entries(list).map(([k, o]) =>
      `<button role="menuitemradio" aria-checked="${k === now}" data-fly="${k}">
        <span class="pm-label"><b>${esc(o.name)}</b>${o.about ? `<small>${esc(o.about)}</small>` : ''}</span>${ic(PM.check, 'pm-check')}</button>`).join('');
    menu.append(el);
    menu.fly = { el, from: row, key };
    row.setAttribute('aria-expanded', 'true');
    const m = menu.getBoundingClientRect(), w = el.offsetWidth, left = m.left - w - 8 >= 8;
    el.classList.toggle('right', !left);
    el.style.top = `${Math.max(-m.top + 8, Math.min(row.offsetTop - 8, innerHeight - m.top - el.offsetHeight - 8))}px`;
    (el.querySelector('[aria-checked="true"]') || el.querySelector('button')).focus({ preventScroll: true });
    el.animate([{ opacity: 0, translate: `${left ? 8 : -8}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 120, easing: 'ease-out' });
  };
  const pickFly = k => {
    const { key } = menu.fly;
    if (lookNow(key) === k) return closeFly();
    prefs[key] = k; savePrefs(); applyLook();
    if (key === 'layout') render();
    // After this click has finished (it mustn't count as a click outside the new menu).
    setTimeout(() => profileMenu('look').then(() => $(`#ctx [data-pm][aria-haspopup][data-fly-row="${key}"]`)?.focus({ preventScroll: true })));
  };
  const show = (name, from) => {
    const p = pages[name];
    items = p.items;
    menu.fly = null;
    hideTip();
    menu.dataset.page = name;
    menu.innerHTML = (name === 'main'
      ? `<div class="pm-head">${me ? avatar({ name: me.name, avatar: me.avatar }) : ic(ICON.person, 'face')}
          <span><b>${me ? esc(me.name) : 'Junction'}</b><small>${me ? 'Signed in to Steam' : lib.steamSignedIn ? 'Steam account not in Junction' : 'Not signed in to Steam'}</small></span></div>`
      : `<button class="pm-back" data-pm-back>${ic(ICON.back)}${esc(p.title)}</button><div class="pm-sep"></div>`) +
      items.map((it, i) => it.heading ? `<div class="ctx-label">${esc(it.label)}</div>`
        : `<button data-pm="${i}" ${it.cls ? `class="${it.cls}"` : ''} role="${it.on != null ? 'menuitemcheckbox' : 'menuitem'}"
            ${it.on != null ? `aria-checked="${!!it.on}"` : ''} ${it.fly ? `data-fly-row="${it.fly}"` : ''} ${it.go || it.fly ? 'aria-haspopup="menu"' : ''} ${it.fly ? 'aria-expanded="false"' : ''}
            ${it.info ? `aria-description="${esc(it.info.replace(/\n/g, ' '))}"` : ''}>
            ${it.icon ? ic(it.icon) : ''}<span class="pm-label">${esc(it.label)}</span>
            ${it.info ? `<span class="pm-info" data-pm-info aria-hidden="true">${PM.info}</span>` : ''}
            ${it.on != null ? '<span class="pm-switch" aria-hidden="true"></span>'
              : `<span class="pm-val">${esc(it.value || '')}${it.go || it.fly ? ICON.chevron : ''}</span>`}
          </button>`).join('') +
      (name === 'main' ? `<div class="pm-foot">Junction${info ? ` ${esc(info.version)}` : ''}</div>` : '');
    // Coming back up lands on the row you came from.
    const back = from && menu.querySelector(`[data-pm="${items.findIndex(it => it.go === from)}"]`);
    (back || menu.querySelector('[data-pm]') || menu.querySelector('button')).focus({ preventScroll: true });
    menu.animate([{ opacity: 0, translate: `${from ? -10 : name === 'main' ? 0 : 10}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 140, easing: 'ease-out' });
  };
  // B, Escape and ← go back up from a submenu (the Escape handler asks this first).
  menu.subBack = () => closeFly() || (menu.dataset.page !== 'main' ? (show(pages[menu.dataset.page].parent || 'main', menu.dataset.page), true) : false);
  menu.onclick = e => {
    // A tap on the (i) shows the explanation; it doesn't switch the setting.
    if (e.target.closest('[data-pm-info]')) { e.stopPropagation(); return showTip(e.target.closest('[data-pm]')); }
    const opt = e.target.closest('[data-fly]');
    if (opt) { e.stopPropagation(); return pickFly(opt.dataset.fly); }
    if (e.target.closest('.pm-fly')) return;
    const b = e.target.closest('[data-pm]'), was = menu.fly?.from;
    closeFly(false);
    // Moving between pages redraws the menu; the click mustn't then count as a click outside it.
    if (e.target.closest('[data-pm-back]')) { e.stopPropagation(); return menu.subBack(); }
    if (!b) return;
    const it = items[Number(b.dataset.pm)];
    if (it.go) { e.stopPropagation(); return show(it.go); }
    // A second click on the same row closes its side menu again.
    if (it.fly) { e.stopPropagation(); return was === b ? b.focus({ preventScroll: true }) : openFly(b, it.fly); }
    it.run?.(b);
  };
  menu.addEventListener('keydown', e => {
    // In the side menu: up and down stay in it, and ←, → or B go back to its row.
    if (menu.fly?.el.contains(document.activeElement)) {
      const opts = [...menu.fly.el.querySelectorAll('button')], i = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); opts[(i + 1) % opts.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); closeFly(); }
      return;
    }
    const btns = [...menu.querySelectorAll('button')], i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    if (e.key === 'ArrowRight' && document.activeElement?.matches('[aria-haspopup]')) { e.preventDefault(); document.activeElement.click(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); menu.subBack(); }
  });
  document.body.append(menu);
  show(page);
  $('#app').classList.remove('top-hidden');  // the picture it hangs from must be on screen
  const r = $('#signed-in').getBoundingClientRect(), m = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.right - m.width, innerWidth - m.width - 8))}px`;
  menu.style.top = `${Math.max(8, r.bottom + 8)}px`;
}
const PM = {
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6h.01"/></svg>',
  full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M17 6l2.5 2.5M15 8l2 2"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17.2h.01"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>',
  report: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  idea: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z"/></svg>',
  update: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
};

const KEY_SITES = {
  steam: ['https://steamcommunity.com/dev/apikey', 'steamcommunity.com/dev/apikey'],
  prices: ['https://isthereanydeal.com/apps/my/', 'isthereanydeal.com'],
  art: ['https://www.steamgriddb.com/profile/preferences/api', 'steamgriddb.com'],
};
const KEY_WHO = { steam: 'Steam', prices: 'IsThereAnyDeal', art: 'SteamGridDB' };
const keyLink = kind => `<a href="${KEY_SITES[kind][0]}" target="_blank" rel="noopener" data-url="${KEY_SITES[kind][0]}">${KEY_SITES[kind][1]}</a>`;
const keyState = tail => tail ? `Key saved ${esc(tail)}` : 'No key yet';
const removedRow = a => `<div class="key-removed-row" data-sid="${esc(a.steamId)}"><b>${esc(a.name)}</b><button class="btn" type="button" data-acct-restore>Add back</button><button class="btn" type="button" data-acct-forget>Remove for good</button></div>`;
function keyForm(kind, label, tail, extra = '', who = '', after = '') {
  return `
    <form class="key-row" data-kind="${kind}" ${extra}>
      <div class="key-who">${who}<span class="key-state${tail ? ' on' : ''}">${keyState(tail)}</span>${after}</div>
      <div class="key-field">
        <input type="password" autocomplete="off" spellcheck="false" aria-label="${esc(label)}" placeholder="${tail ? 'Paste a new key to replace it' : 'Paste the key here'}">
        <button class="btn primary" type="submit">Save</button>
        ${tail ? '<button class="btn" type="button" data-key-remove>Remove key</button>' : ''}
      </div>
      <p class="key-msg" aria-live="polite"></p>
    </form>`;
}
// What each key is for, and where to get it: used by the key dialogs and by the first-start setup.
function keySection(kind, info) {
  if (kind === 'steam') {
    const pics = Object.fromEntries(accounts().map(a => [a.steamId, a.avatar]));
    return `
      <h2>Steam accounts</h2>
      <p class="hint">Each Steam account needs its own free API key for its games, play time, achievements and friends.
        Make one at ${keyLink('steam')} while signed in to that account. For the domain name, anything works, like “localhost”.</p>
      ${info.accounts.length ? info.accounts.map(a => keyForm('steam', `Steam API key for ${a.name}`, a.key, `data-sid="${esc(a.steamId)}" data-name="${esc(a.name)}"`,
        `${avatar({ name: a.name, avatar: pics[a.steamId] })}<b>${esc(a.name)}</b>${a.steamId === info.signedIn ? '<i>signed in now</i>' : ''}`,
        `<button class="icon-btn acct-remove" type="button" data-acct-remove aria-label="Remove ${esc(a.name)} from Junction" title="Remove this account from Junction">${ICON.trash}</button>`)).join('')
        : '<p class="hint">Junction didn’t find any Steam accounts on this PC. Sign in to Steam once, then open this again.</p>'}
      <div class="key-removed" ${info.removed?.length ? '' : 'hidden'}>
        <div class="ctx-label">Removed from Junction</div>
        ${(info.removed || []).map(removedRow).join('')}
      </div>`;
  }
  if (kind === 'prices') return `
      <h2>Prices key</h2>
      ${info.pricesBuiltIn
        ? `<p class="hint">The Store’s prices come from IsThereAnyDeal. Junction comes with a key for it, so prices work without one of your own.
            Everyone shares that key, so if prices ever load slowly or stop, you can use your own: it’s free at ${keyLink('prices')}
            (register an app with any name and copy its API key). Remove yours to go back to the built-in key.</p>`
        : `<p class="hint">The Store’s prices come from IsThereAnyDeal. Its key is free: sign in at ${keyLink('prices')}, register an app (any name), and copy its API key.</p>`}
      ${keyForm('prices', 'IsThereAnyDeal API key', info.prices)}`;
  return `
      <h2>Cover art key</h2>
      <p class="hint">Optional. For games Steam doesn’t sell, Junction can fetch covers from SteamGridDB, a free community art library. Make a key at ${keyLink('art')}.</p>
      ${keyForm('art', 'SteamGridDB API key', info.art)}`;
}
async function keysDialog(kind) {
  if (!host.inApp) return toast('In the Junction app, you enter your API keys here. This preview shows the last scan from your PC.');
  const info = await host.settings();
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog keys" role="dialog" aria-modal="true" aria-label="API keys">
        ${keySection(kind, info)}
        <p class="hint">Keys stay on this PC, in your own settings file. Junction never shows them again, only their last four characters.</p>
        <div class="row-btns"><button class="btn" type="button" id="keys-done">Done</button></div>
      </div>
    </div>`;
  const dlg = $('#layer .dialog');
  (dlg.querySelector('.key-row input') || $('#keys-done')).focus();
  $('#keys-done').onclick = closeLayer;
  closeOnScrim();
  wireKeys(dlg);
}
// Saving, removing and the "get a key" links, for every key form inside `dlg`.
function wireKeys(dlg) {
  dlg.addEventListener('click', e => {
    const a = e.target.closest('a[data-url]');
    if (a) { e.preventDefault(); host.openUrl(a.dataset.url); return; }
    const acct = e.target.closest('[data-acct-remove]');
    if (acct) return removeAccount(acct);
    const back = e.target.closest('[data-acct-restore]');
    if (back) return restoreAccount(back);
    const forget = e.target.closest('[data-acct-forget]');
    if (forget) return forgetAccount(forget);
    const rm = e.target.closest('[data-key-remove]');
    if (!rm) return;
    // Removing asks once more, on the same button.
    if (!rm.dataset.sure) { rm.dataset.sure = '1'; rm.textContent = 'Remove it?'; return; }
    saveKey(rm.closest('form'), '');
  });
  // Enter (or a controller's A) in the field saves.
  dlg.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('.key-row input')) { e.preventDefault(); e.target.form.requestSubmit(); }
  });
  dlg.addEventListener('submit', e => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    if (!input.value.trim()) return input.focus();
    saveKey(e.target, input.value.trim());
  });
}
// Removing a Steam account asks first, on the same button, and says what it does.
// A launcher sign-in in the profile menu: sign in on the store's own page; signed in, press twice to sign out.
function signInRow(info, store, label) {
  const s = info.signins?.[store];
  const now = () => (!s ? 'Sign in' : s.expired ? 'Sign in again' : s.name);
  return { icon: launcherIcon(store), label, value: now(),
    info: `Signed in, Junction shows ${store === 'ea' ? 'the games you own there, and ' : ''}the play time and achievements ${label} counts for your games. The sign-in stays on this PC, encrypted.`,
    run: async b => {
    const v = b.querySelector('.pm-val'), menu = b.closest('#ctx');
    if (signInRow.busy) return;  // its window is open: pressing again changes nothing
    // Signed in: press twice to sign out. Run out: press to sign in again, or twice quickly to just forget it.
    if (s && (!s.expired || b.dataset.sure)) {
      if (!b.dataset.sure) { b.dataset.sure = '1'; v.textContent = 'Sign out?'; return; }
      await host.signOut(store).catch(() => null);
      if (lib.signins) { delete lib.signins[store]; checkSignIns(); }
      if ($('#ctx') === menu) closeMenu();
      return toast(`Signed out of ${label}. Its play time${store === 'ea' ? ' and the games you haven’t installed leave' : ' leaves'} your library in a moment.`, store);
    }
    if (s?.expired) b.dataset.sure = '1';
    v.textContent = 'Signing in…';
    signInRow.busy = true;
    const res = await host.signIn(store).catch(() => null);
    signInRow.busy = false;
    if (!res?.ok) { v.textContent = s?.expired ? 'Sign out?' : now(); return toast(res?.error || 'Junction couldn’t sign in. Try again.'); }
    if (lib.signins) { lib.signins = { ...lib.signins, [store]: { name: res.name, expired: false } }; checkSignIns(); }
    if ($('#ctx') === menu) closeMenu();
    toast(`Signed in as ${res.name}. ${store === 'ea' ? 'Your EA games and play time show' : `${label} play time shows`} up in a moment.`, store);
  } };
}
async function removeAccount(btn) {
  const form = btn.closest('form'), msg = form.querySelector('.key-msg'), name = form.dataset.name;
  if (!btn.dataset.sure) {
    btn.dataset.sure = '1';
    btn.classList.add('sure');
    btn.innerHTML = 'Remove account?';
    msg.className = 'key-msg bad';
    msg.textContent = `Removes ${name} from Junction: ${form.querySelector('[data-key-remove]') ? 'its key is deleted and ' : ''}its games that aren’t installed leave your library. Steam itself isn’t changed, and you can add it back below.`;
    return;
  }
  btn.disabled = true;
  const res = await host.removeAccount(form.dataset.sid).catch(() => null);
  if (!res?.ok) { btn.disabled = false; msg.textContent = res?.error || 'Junction couldn’t remove the account. Try again.'; return; }
  const box = form.closest('.dialog').querySelector('.key-removed');
  box.hidden = false;
  box.insertAdjacentHTML('beforeend', removedRow({ steamId: form.dataset.sid, name }));
  const next = form.nextElementSibling?.matches('.key-row') ? form.nextElementSibling : form.previousElementSibling;
  form.remove();
  (next?.querySelector('input') || box.querySelector('button:last-child'))?.focus();
  toast(`${name} is removed. Your library updates in a moment.`);
}
async function restoreAccount(btn) {
  const row = btn.closest('.key-removed-row');
  btn.disabled = true;
  const res = await host.restoreAccount(row.dataset.sid).catch(() => null);
  if (!res?.ok) { btn.disabled = false; return toast(res?.error || 'Junction couldn’t add the account back.'); }
  toast(`${res.name || 'The account'} is back. Your library updates in a moment.`);
  // Draw the list again, so the account gets its own row (and key field) back.
  const dlg = btn.closest('.dialog'), wizard = dlg.classList.contains('setup');
  if (wizard) return setupWizard.redraw?.();
  keysDialog('steam');
}
// Removing for good asks once more, on the same button. The account stays out of Junction and off this list.
async function forgetAccount(btn) {
  const row = btn.closest('.key-removed-row'), box = row.closest('.key-removed'), name = row.querySelector('b').textContent;
  if (!btn.dataset.sure) { btn.dataset.sure = '1'; btn.classList.add('sure'); btn.textContent = 'Remove for good?'; return; }
  btn.disabled = true;
  const res = await host.forgetAccount(row.dataset.sid).catch(() => null);
  if (!res?.ok) { btn.disabled = false; return toast(res?.error || 'Junction couldn’t remove the account. Try again.'); }
  const next = [row.nextElementSibling, row.previousElementSibling].find(el => el?.matches('.key-removed-row'));
  row.remove();
  if (!box.querySelector('.key-removed-row')) box.hidden = true;
  (next?.querySelector('[data-acct-forget]') || box.closest('.dialog').querySelector('.key-row input, #keys-done, .btn.primary'))?.focus();
  toast(`${name} is removed for good. If you sign in to it in Steam again, you can add it back here.`);
}
async function saveKey(form, key) {
  const kind = form.dataset.kind, msg = form.querySelector('.key-msg'), input = form.querySelector('input');
  const controls = [...form.querySelectorAll('button, input')];
  msg.className = 'key-msg';
  msg.textContent = key ? `Checking the key with ${KEY_WHO[kind]}…` : 'Removing the key…';
  controls.forEach(b => (b.disabled = true));
  let res;
  try { res = await host.setKey(kind, form.dataset.sid || null, key); } catch { res = null; }
  controls.forEach(b => (b.disabled = false));
  if (!res?.ok) {
    msg.className = 'key-msg bad';
    msg.textContent = res?.error || 'Junction couldn’t save the key. Try again.';
    return input.focus();
  }
  const state = form.querySelector('.key-state');
  input.value = '';
  input.placeholder = key ? 'Paste a new key to replace it' : 'Paste the key here';
  state.textContent = keyState(key && `…${key.slice(-4)}`);
  state.classList.toggle('on', !!key);
  form.querySelector('[data-key-remove]')?.remove();
  if (key) form.querySelector('.key-field').insertAdjacentHTML('beforeend', '<button class="btn" type="button" data-key-remove>Remove key</button>');
  const name = res.name || form.dataset.name;
  msg.textContent = !key ? 'Removed.'
    : kind === 'steam' ? `Saved. Junction is reading ${name ? `${name}’s` : 'this account’s'} games now; the library updates in a minute or so.`
    : kind === 'prices' ? 'Saved. The Store is fetching prices with it now; that takes about a minute.'
    : 'Saved. Missing covers come in with the scan that has just started.';
  input.focus();
}

