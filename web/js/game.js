// ---------- game page ----------
// Every way you can play a game: one per launcher copy, and one per Steam account that owns the Steam copy.
// Installed copies come first; on Steam, the account that's signed in now comes first.
function playOptions(t) {
  const order = accounts().map(a => a.steamId);
  const out = [];
  for (const c of t.copies) {
    const accs = (c.launcher === 'steam' && c.owners) || [];
    if (accs.length) {
      [...accs].sort((a, b) => (b === lib.steamSignedIn) - (a === lib.steamSignedIn) || order.indexOf(a) - order.indexOf(b))
        .forEach(sid => out.push({ key: `${c.id}|${sid}`, copy: c, steamId: sid }));
    } else out.push({ key: c.id, copy: c, steamId: null });
  }
  return out.sort((a, b) => isInstalled(b.copy) - isInstalled(a.copy));
}
const optionLabel = o => `${lib.launchers[o.copy.launcher]}${o.steamId ? ` · ${accountName(o.steamId)}` : ''}`;
// Kept under the game's key, which stays the same when a copy comes or goes (before 1.2.5: under its id then).
const savedOption = t => { const keys = idsOf(t).map(id => prefs.playWith[id]).filter(Boolean); return playOptions(t).find(o => keys.includes(o.key)) || null; };
const forgetChoice = t => { for (const id of idsOf(t)) delete prefs.playWith[id]; };

// What every layout's game page is made of: facts about the game, the ways to play it, and the tabs underneath.
function gameBits(t) {
  const a = t.art || {};
  const on = isInstalled(t);
  const options = playOptions(t), saved = savedOption(t);
  const installedCopies = t.copies.filter(isInstalled);
  const last = t.lastPlayed ? (/^(Today|Yesterday)$/.test(when(t.lastPlayed)) ? when(t.lastPlayed).toLowerCase() : when(t.lastPlayed)) : null;
  const meta = [
    t.playtimeMinutes ? `${hours(t.playtimeMinutes)} played` : null,
    last ? `last played ${last}` : on ? 'installed' : 'not installed',
  ].filter(Boolean).join(' · ');
  const choice = options.length < 2 ? ''
    : saved ? `<span class="play-note">Plays with ${esc(optionLabel(saved))} · <button class="link-btn" id="forget-choice">Change</button></span>`
    : `<span class="play-note">${options.length} ways to play · you choose</span>`;
  const dlc = dlcSalesOf(t);
  const series = seriesSales(t);
  const space = sizeOf(t);
  const idle = on && space >= 1e9 && (!t.lastPlayed || Date.now() / 1000 - t.lastPlayed > 60 * 864e2);
  const ach = achievementsOf(t).length > 0, media = !!mediaOf(t);
  const hasDlc = dlc.length || dlcListOf(t.steamAppId)?.length;
  const tabs = [['over', 'Overview'], ach && ['ach', 'Achievements'], newsOf(t).length && ['news', 'News'], hasDlc && ['dlc', 'DLC'], (media || t.steamAppId) && ['media', 'Screenshots'], ['details', 'Details']].filter(Boolean);
  if (!tabs.some(([k]) => k === state.gameTab)) state.gameTab = tabs[0][0];
  const facts = [
    t.released && releasedLabel(t.released),
    t.score != null && t.scoreCount > 0 && `${t.score}% positive on Steam`,
    launcherNames(t),
  ].filter(Boolean);
  return { a, on, choice, meta, dlc, series, space, idle, tabs, facts, installedCopies };
}
const gameButtonsHtml = (t, b) => `
          ${b.on ? `<button class="pill primary big" id="play">${ICON.play}<span>Play</span></button>`
               : `<button class="pill primary big install" id="install">${ICON.download}<span>Install</span></button>`}
          <button class="pill round" id="fav" aria-pressed="${isFav(t)}" title="${isFav(t) ? 'Remove from favourites' : 'Add to favourites'}" aria-label="Favourite">${isFav(t) ? ICON.star : ICON.starLine}</button>
          <button class="pill round" data-menu="${esc(t.id)}" aria-label="More for ${esc(t.name)}">···</button>
          ${platButton(t)}
          ${b.choice}`;
const gameNotesHtml = (t, b) => `
        <span class="upd-note" id="upd-note" data-game="${esc(t.id)}" data-was="${esc(updateNoteHtml(updateOf(t)))}">${updateNoteHtml(updateOf(t))}</span>
        ${friendsLine(t.steamAppId)}
        ${b.dlc.length ? `<button class="note-chip" data-game-tab="dlc">${b.dlc.length} DLC on sale on Steam · up to -${b.dlc[0].cut}%</button>` : ''}
        ${b.series.length ? `<button class="note-chip" data-price="${esc(b.series[0].id)}" data-from="library">${esc(b.series[0].title)} is on sale · -${bestDeal(b.series[0]).cut}%</button>` : ''}
        ${b.idle ? `<p class="note">Takes ${esc(size(b.space))} and you haven't played it in a while${t.lastPlayed ? ` (${esc(when(t.lastPlayed))})` : ''}.${uninstallable(t).length ? ` <button class="link-btn" id="uninstall">Uninstall</button>` : ''}</p>` : ''}`;
const gameTabsHtml = (t, b) => `
        <nav class="gp-tabs" role="tablist" aria-label="${esc(t.name)}">
          ${b.tabs.map(([k, label]) => `<button role="tab" data-game-tab="${k}" aria-selected="${state.gameTab === k}">${label}</button>`).join('')}
        </nav>`;
function gamePanelHtml(t, b) {
  const { dlc, facts, installedCopies } = b;  // dlc: Steam's sales, until every store's prices are in
  return `
      <div class="gp-panel">
        ${state.gameTab === 'over' ? overviewHtml(t, b) : ''}
        ${state.gameTab === 'ach' ? achievementsHtml(t) : ''}
        ${state.gameTab === 'news' ? newsHtml(t) : ''}
        ${state.gameTab === 'media' ? mediaHtml(t) : ''}
        ${state.gameTab === 'dlc' ? `<section class="gp-sec">${dlcListOf(t.steamAppId)?.length ? dlcRowsHtml(dlcListOf(t.steamAppId))
          : `<h2>DLC on sale on Steam</h2><div class="dlc-list">${dlc.map(d => `
            <a class="dlc" href="https://store.steampowered.com/app/${d.id}" target="_blank" rel="noopener">
              <span class="n">${esc(d.name)}</span><span class="cut">-${d.cut}%</span><span class="was">${money(d.regular, d.currency)}</span><b>${money(d.price, d.currency)}</b></a>`).join('')}</div>`}</section>` : ''}
        ${state.gameTab === 'details' ? `
          ${facts.length ? `<p class="facts">${esc(facts.join(' · '))}</p>` : ''}
          ${t.tags.length ? `<div class="filters">${t.tags.map(tag => `<button class="line-chip genre" data-lib-genre="${esc(tag)}" title="Show your ${esc(tag)} games"><i></i>${esc(tag)}</button>`).join('')}</div>` : ''}
          <div class="filters">
            ${prefs.collections.map(c => `<button class="line-chip coll" data-in-collection="${esc(c.name)}" aria-pressed="${inCollection(t, c)}"><i></i>${esc(c.name)}</button>`).join('')}
            <button class="line-chip coll add" id="new-collection">+ Collection</button>
          </div>
          ${friendsOwning(t.steamAppId).length ? `<section class="gp-sec"><h2>Friends who own it</h2><div class="friend-list">${friendsOwning(t.steamAppId).map(f => `
            <span class="friend">${avatar(f)}<span><b>${esc(f.name)}</b><span>${esc(friendStatus(f))}</span></span></span>`).join('')}</div></section>` : ''}
          <section class="gp-sec"><h2>Your copies</h2>
            <div class="copies">${t.copies.map(c => `
              <div class="copy${isInstalled(c) ? ' on' : ''}" style="${lineVar(c.launcher)}">
                <span class="ico">${launcherIcon(c.launcher)}</span>
                <span class="txt"><b>${esc(lib.launchers[c.launcher])}</b>
                  <span>${esc([(c.owners || []).length && c.launcher === 'steam' ? c.owners.map(accountName).join(', ') : '',
                    isInstalled(c) ? (c.sizeBytes ? `Installed · ${size(c.sizeBytes)}` : 'Installed') : 'Not installed'].filter(Boolean).join(' · '))}</span></span>
              </div>`).join('')}</div>
            <details class="tech"${state.techOpen ? ' open' : ''}><summary>Show technical info</summary>
              ${t.copies.map(c => `
                <div class="tech-row">
                  <span class="shop">${esc(lib.launchers[c.launcher])}</span>
                  <code class="cmd">${esc(c.launch)}</code>
                  ${c.installDir ? `<span class="note">${esc(c.installDir)}</span>` : ''}
                </div>`).join('')}
            </details>
          </section>
          <div class="filters manage">
            <button class="pill" id="compare">${ICON.tag} Compare prices</button>
            <button class="pill" id="hide" aria-pressed="${isHidden(t)}">${ICON.eyeOff} ${isHidden(t) ? 'Show in library' : 'Hide from library'}</button>
            <button class="pill" id="cover">${ICON.image} Change cover</button>
            ${installedCopies.length ? `<button class="pill" id="folder">${ICON.folder} Open install folder</button>` : ''}
            ${uninstallable(t).length ? `<button class="pill" id="uninstall">${ICON.trash} Uninstall</button>` : ''}
            ${t.copies.some(c => c.launcher === 'manual') ? `<button class="pill" id="remove">${ICON.trash} Remove from Junction</button>` : ''}
          </div>` : ''}
      </div>`;
}
// After a game page is on screen: its art and colour, and the tab that loads later (achievements, media).
function afterGame(t, b, soft) {
  const a = b.a;
  setBackdrop(a.hero || customCover(t) || a.header || a.cover || '', soft || !a.hero);
  tintGame(t);
  if (state.achGame !== t.id) { state.achGame = t.id; state.achFilter = 'all'; state.achAll = false; }
  if (state.gameTab === 'over') fillOverview(t);
  if (state.gameTab === 'ach') fillAchievements(t);
  if (state.gameTab === 'media') fillMedia(t);
  askAchievements(t);
  // Steam's DLC sales already gave it a DLC tab: only that tab needs drawing again.
  askDlc(t.steamAppId, () => { if (shownGame()?.id === t.id && (state.gameTab === 'dlc' || !dlcSalesOf(t).length)) redrawHoldingPlace(); });
}

// The game page looks like Home: the game's art behind it, its name, Play, and a few tabs underneath.
function renderGame(t) {
  const b = gameBits(t), a = b.a;
  $('#main').innerHTML = `
    <div class="gamepage">
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      <section class="gp-head${state.tabSwitch ? ' still' : ''}">
        <button class="pill back" data-home>${ICON.back} Back</button>
        ${a.logo && a.hero ? `<img class="logo" src="${esc(a.logo)}" alt="${esc(t.name)}">` : `<h1>${esc(t.name)}</h1>`}
        <p class="meta">${esc(b.meta)} ${launcherBadge(t)}</p>
        <div class="btns">${gameButtonsHtml(t, b)}
        </div>${gameNotesHtml(t, b)}
      </section>
      <div class="gp-bar">${gameTabsHtml(t, b)}
        <span class="gp-mini" aria-hidden="true">
          <b>${esc(t.name)}</b>
          <button class="pill primary" data-mini-play tabindex="-1">${b.on ? `${ICON.play}Play` : `${ICON.download}Install`}</button>
        </span>
      </div>${gamePanelHtml(t, b)}
    </div>`;
  $('#main').scrollTop = 0;
  afterGame(t, b);
}
// The game on screen: on a game page that one, and in a layout that shows a game next to a list (Classic's
// Home and Library), the chosen one. Play, the tabs, favourites and achievements all act on it.
const shownGame = () => (state.view.name === 'game' ? findGame(state.view.id) : layout().shown?.() || null);
// Draw the page with the game on screen again (after a tab, a favourite, a choice), wherever it is.
function redrawShown() {
  if (state.view.name === 'game') { const t = findGame(state.view.id); return t && layout().game(t); }
  return state.view.name === 'library' ? layout().library() : layout().home();
}
// Redraw the game on screen without the page jumping: a shorter tab would pull the tabs up, so the page is kept
// as tall as it was (until the next game), and the scroll stays where it was.
function redrawHoldingPlace() {
  const main = $('#main'), old = $('#cl-page') || main, y = main.scrollTop, sy = old.scrollTop, before = old.scrollHeight;
  const tall = !$('#cl-page') && main.firstElementChild?.offsetHeight;  // its layout height: the glide-in doesn't count
  // What's selected (Play, a tab, a row in Classic's list) stays selected: achievements or DLC arriving a moment
  // after a controller opened the game mustn't drop the selection.
  const was = main.contains(document.activeElement) && document.activeElement, keep = was && focusKey(was);
  const cursor = was && was.matches('textarea') && [was.selectionStart, was.selectionEnd, was.scrollTop];
  state.tabSwitch = true;
  redrawShown();
  state.tabSwitch = false;
  const again = keep && !main.contains(document.activeElement) && findByKey(keep);
  if (again) again.focus({ preventScroll: true });
  if (again && cursor && again.matches('textarea')) { again.setSelectionRange(cursor[0], cursor[1]); again.scrollTop = cursor[2]; }
  const scroller = $('#cl-page') || main, page = scroller === main && main.firstElementChild;
  if (page) {
    // A min-height on the page also holds when achievements arrive a moment later and turn out shorter.
    if (tall && page.offsetHeight < tall) page.style.minHeight = `${tall}px`;
  } else {
    // Classic's pane is a grid whose boxes don't all wrap what's in them: hold it with a spacer at its end.
    const hold = document.createElement('div');
    hold.className = 'tab-hold';
    hold.setAttribute('aria-hidden', 'true');
    hold.style.height = '0px';
    scroller.append(hold);
    // A page shorter than the window measures as the window's height, so top up until it's tall enough.
    for (let i = 0, short; i < 3 && (short = before - scroller.scrollHeight) > 0; i++) hold.style.height = `${parseFloat(hold.style.height) + short}px`;
    if (!parseFloat(hold.style.height)) hold.remove();
  }
  main.scrollTop = y;
  if (scroller !== main) scroller.scrollTop = sy;
  markPicked();
}
// After a change to the game on its page: the page stays where it is. Anywhere else, the page is drawn as usual.
const redrawInPlace = () => (state.view.name === 'game' ? redrawHoldingPlace() : render());

