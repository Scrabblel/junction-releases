// ---------- Classic layout: every game in a list on the left, the chosen one on the right ----------
const CL_FILTERS = { all: 'All', installed: 'Installed', favs: 'Favourites' };
// Hidden games have a filter of their own, which is there when there are any.
const clFilters = () => (titles.some(isHidden) ? { ...CL_FILTERS, hidden: 'Hidden' } : CL_FILTERS);
const clFilter = () => (clFilters()[state.clFilter] ? state.clFilter : 'all');
function classicList() {
  const q = (state.clQuery || '').trim().toLowerCase(), f = clFilter(), col = state.collection && findCollection(state.collection);
  return titles.filter(t => isHidden(t) === (f === 'hidden') && (f !== 'installed' || isInstalled(t)) && (f !== 'favs' || isFav(t))
    && (!state.genre || t.tags.includes(state.genre)) && (!col || inCollection(t, col))
    && (!q || t.name.toLowerCase().includes(q)));
}
// Under those: the genre you clicked on a game's page, and your collections.
function classicPicks() {
  const cols = shownCollections();
  return (state.genre ? `<button class="line-chip active-chip" data-cl-genre-off aria-label="Remove filter ${esc(state.genre)}">${esc(state.genre)} <span aria-hidden="true">×</span></button>` : '')
    + (cols.length ? popPick('clcol', state.collection ? esc(state.collection) : 'Collections', [['', 'Every game'], ...cols.map(c => [c.name, esc(c.name), titles.filter(t => !isHidden(t) && inCollection(t, c)).length])],
      state.collection || '', { on: !!state.collection }) : '');
}
// Home shows the game you played last; Library the one you chose (or that one again).
function classicDefault() {
  const all = titles.filter(t => !isHidden(t));
  return all.filter(t => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed)[0] || sorted(all, 'recent')[0] || null;
}
function classicGame() {
  if (state.view.name === 'game') return findGame(state.view.id);
  const picked = state.view.name === 'library' && state.clSel && findGame(state.clSel);
  return picked && (!isHidden(picked) || clFilter() === 'hidden') ? picked : classicDefault();
}
const clLogos = t => [...new Set([...t.copies].sort((a, b) => isInstalled(b) - isInstalled(a)).map(c => c.launcher))].slice(0, 3)
  .map(l => `<span title="${esc(lib.launchers[l] || l)}">${launcherIcon(l)}</span>`).join('');
function classicRows(sel) {
  const games = classicList();
  const row = t => `<button class="cl-row${isInstalled(t) ? '' : ' off'}" data-cl-pick="${esc(t.id)}"${t.id === sel?.id ? ' aria-current="true"' : ''}>
      <span class="nm">${esc(t.name)}</span>${platInline(t)}${t.playtimeMinutes ? `<span class="h">${esc(hours(t.playtimeMinutes))}</span>` : ''}<span class="lg">${clLogos(t)}</span></button>`;
  const picked = state.genre || state.collection || clFilter() === 'hidden';
  if (!games.length) return `<p class="cl-empty">${state.clQuery ? 'No games match that name.'
    : state.collection && !state.genre && clFilter() === 'all' ? `Nothing in “${esc(state.collection)}” yet. Right-click a game to add it.`
    : picked ? 'No games match these filters.'
    : state.clFilter === 'favs' ? 'No favourites yet. Press ☆ on a game to add it here.'
    : state.clFilter === 'installed' ? 'No installed games.' : 'No games here yet.'}</p>`;
  // Searching or filtering shows one list; otherwise your last few games come first.
  if ((state.clQuery || '').trim() || picked) return `<p class="cl-label">${games.length} found</p>${sorted(games, 'name').map(row).join('')}`;
  const recent = games.filter(t => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 5);
  const rest = sorted(games.filter(t => !recent.includes(t)), 'name');
  return `${recent.length ? `<p class="cl-label">Recent</p>${recent.map(row).join('')}<p class="cl-label">A to Z</p>` : ''}${rest.map(row).join('')}`;
}
function renderClassic() {
  const home = state.view.name === 'home' && titles.some(x => !isHidden(x));
  const t = home ? null : classicGame();
  const before = $('#main .classic'), listY = $('#cl-list')?.scrollTop || 0, paneY = $('#cl-page')?.scrollTop || 0;
  const sameGame = before && t && before.dataset.pick === t.id;
  const b = t && gameBits(t), a = b?.a || {};
  const stat = (label, value) => `<div class="cl-stat"><span>${label}</span><b>${value}</b></div>`;
  const ach = t && achievementsOf(t)[0];
  const banner = a.hero || a.header || customCover(t || {}) || a.cover || '';
  $('#main').innerHTML = `
    <div class="classic${home ? ' cl-wide' : ''}"${home ? ' data-pick="home"' : t ? ` data-pick="${esc(t.id)}"` : ''}>
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      ${home ? '' : `<aside class="cl-side" aria-label="Your games">
        <label class="cl-search">${ICON.search}<input id="cl-q" type="search" placeholder="Search ${titles.filter(x => !isHidden(x)).length} games" value="${esc(state.clQuery || '')}" autocomplete="off"></label>
        <div class="cl-filters"><div class="cl-chips">${Object.entries(clFilters()).map(([k, n]) => `<button data-cl-filter="${k}" aria-pressed="${clFilter() === k}">${n}</button>`).join('')}</div>${classicPicks()}</div>
        <div class="cl-list" id="cl-list">${classicRows(t)}</div>
      </aside>`}
      ${home ? classicHomeHtml() : `<section class="cl-page" id="cl-page">${!t ? `<p class="empty">Junction hasn't found any games yet.</p>` : `
        ${state.view.name === 'game' ? `<button class="pill back" data-home>${ICON.back} Back</button>` : ''}
        <div class="cl-banner"${banner ? ` style="background-image:url('${esc(banner)}')"` : ''}>
          ${a.logo && a.hero ? `<img class="logo" src="${esc(a.logo)}" alt="${esc(t.name)}">` : `<h1>${esc(t.name)}</h1>`}
        </div>
        <div class="cl-actions">${gameButtonsHtml(t, b)}<p class="meta">${launcherBadge(t)}</p></div>
        <div class="cl-stats">
          ${stat('Play time', t.playtimeMinutes ? esc(hours(t.playtimeMinutes)) : '—')}
          ${stat('Last played', t.lastPlayed ? esc(when(t.lastPlayed)) : '—')}
          ${stat('Achievements', ach ? `${ach[1][0]} / ${ach[1][1]}` : '—')}
          ${stat('On disk', b.space ? esc(size(b.space)) : isInstalled(t) ? '—' : 'Not installed')}
        </div>${gameNotesHtml(t, b)}
        ${gameTabsHtml(t, b)}${gamePanelHtml(t, b)}`}
      </section>`}
    </div>`;
  if ($('#cl-list')) $('#cl-list').scrollTop = listY;
  if (sameGame && state.tabSwitch) $('#cl-page').scrollTop = paneY;
  if (home) {
    renderDownloads();
    // Home drawn again (a refresh, prices arriving): it stays where you were.
    if (before?.dataset.pick === 'home') $('#cl-page').scrollTop = paneY;
    const f = classicFeatured()[state.clFeat || 0];
    setBackdrop(f && ((f.art || {}).hero || (f.art || {}).header) || '', true);
    // Its store suggestions need the prices: draw them in once they're here.
    if (!store) loadStoreQuiet().then(s => s && state.view.name === 'home' && $('#main .classic[data-pick="home"]') && renderClassic());
  }
  // The chosen game stays in view in the list.
  const cur = $('#cl-list [aria-current]');
  if (cur && !before) cur.scrollIntoView({ block: 'center' });
  if (t) afterGame(t, b, true);
}
// Classic's Home, laid out like a store front page: your recent games in a big carousel, news from your games,
// downloads, the games you played before, and a few store suggestions. One wide page, without the game list.
// Without much play history yet (a launcher that doesn't say when you played), installed games fill it up.
const classicFeatured = () => {
  const seen = titles.filter(x => !isHidden(x));
  const played = seen.filter(x => x.lastPlayed).sort((x, y) => y.lastPlayed - x.lastPlayed).slice(0, 6);
  return played.length >= 6 ? played : played.concat(classicInstalled(played).slice(0, 6 - played.length));
};
const classicInstalled = (skip = []) => titles.filter(x => !isHidden(x) && !x.lastPlayed && isInstalled(x) && !skip.includes(x))
  .sort((x, y) => (y.playtimeMinutes || 0) - (x.playtimeMinutes || 0) || x.name.localeCompare(y.name));
function classicFeatHtml() {
  const games = classicFeatured();
  if (!games.length) return '';
  const i = Math.min(state.clFeat || 0, games.length - 1), t = games[i], a = t.art || {};
  const art = a.hero || a.header || customCover(t) || a.cover || '';
  const on = isInstalled(t), news = latestNews(t, 30), ach = achievementsOf(t)[0];
  const meta = [t.playtimeMinutes && `${hours(t.playtimeMinutes)} played`, t.lastPlayed && `last played ${whenLower(t.lastPlayed)}`].filter(Boolean).join(' · ');
  const step = d => (i + d + games.length) % games.length;
  return `
        <div class="cl-feat-card">
          <button class="cl-feat-art" data-open="${esc(t.id)}" aria-label="${esc(t.name)}"${art ? ` style="background-image:url('${esc(art)}')"` : ''}>
            ${a.logo && a.hero ? `<img class="logo" src="${esc(a.logo)}" alt="">` : ''}
          </button>
          <div class="cl-feat-side">
            <span class="cc-label">${!t.lastPlayed ? 'Installed' : i ? 'Recently played' : 'Continue'}</span>
            <h2>${esc(t.name)}</h2>
            <p class="cl-feat-meta">${esc(meta || launcherNames(t))} ${launcherBadge(t)}</p>
            ${ach ? `<p class="cl-feat-meta">${platInline(t)} ${ach[1][0]} of ${ach[1][1]} achievements</p>` : ''}
            ${news ? `<button class="cl-feat-news" data-open="${esc(t.id)}" data-tab="news"><i>${newsKind(news)} · ${esc(whenLower(news.date))}</i>${esc(news.title)}</button>` : ''}
            <div class="cc-btns">
              <button class="pill primary${on ? '' : ' install'}" data-quick="${esc(t.id)}">${on ? ICON.play : ICON.download}<span>${on ? 'Play' : 'Install'}</span></button>
              <button class="pill" data-open="${esc(t.id)}">Game page</button>
            </div>
          </div>
        </div>
        ${games.length > 1 ? `
        <button class="cl-feat-arrow prev" data-cl-feat="${step(-1)}" aria-label="Previous game"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="cl-feat-arrow next" data-cl-feat="${step(1)}" aria-label="Next game"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <div class="cl-dots">${games.map((g, k) => `<button data-cl-feat="${k}" aria-label="${esc(g.name)}"${k === i ? ' aria-current="true"' : ''}></button>`).join('')}</div>` : ''}`;
}
// News from your games: the newest posts, at most two per game, from the last month.
function classicNews() {
  const now = Date.now() / 1000;
  return titles.filter(x => !isHidden(x) && (isInstalled(x) || x.lastPlayed))
    .flatMap(x => newsOf(x).filter(n => now - n.date < 30 * 864e2).slice(0, 2).map(n => [x, n]))
    .sort((p, q) => q[1].date - p[1].date)
    .filter(([, n], i, all) => all.findIndex(([, o]) => o.title === n.title && Math.abs(o.date - n.date) < 864e2) === i).slice(0, 6);  // one post for two games (a series): once
}
const CLASSIC_SECTIONS = [
  { id: 'feat', name: 'Your recent games', about: 'The big pictures at the top.' },
  { id: 'deals', name: 'Best deals for you', about: 'Games on sale that are like the ones you play.' },
  { id: 'friends', name: 'Friends are playing', about: 'Your games that Steam friends are in right now.' },
  { id: 'news', name: 'News from your games', about: 'Patch notes and announcements from the developers.' },
  { id: 'favs', name: 'Favourites', off: true },
  { id: 'played', name: 'Played before' },
  { id: 'wish', name: 'On sale from your wishlist' },
  { id: 'foryou', name: 'For you in the Store', about: 'Like the games you play most.' },
];
function classicHomeHtml() {
  const all = titles.filter(x => !isHidden(x));
  const feat = classicFeatured();
  const played = all.filter(x => x.lastPlayed && !feat.includes(x)).sort((x, y) => y.lastPlayed - x.lastPlayed).slice(0, 12);
  const installed = played.length ? [] : classicInstalled(feat).slice(0, 12);
  const news = classicNews();
  const sec = (title, note, body, more) => `
        <section class="cl-sec"><div class="cl-sec-head"><h2>${esc(title)}</h2>${note ? `<i>${esc(note)}</i>` : ''}${more || ''}</div>${body}</section>`;
  const capsule = g => {
    const a = g.art || {}, img = a.header || a.hero || customCover(g) || a.cover;
    return `<button class="cl-cap${isInstalled(g) ? '' : ' off'}" data-open="${esc(g.id)}" data-focus="${esc(g.id)}" style="${lineVar(g.launcher)}">
            <span class="img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="ph">${esc(initials(g.name))}</span>`}${launcherBadge(g)}${platBadge(g)}</span>
            <span class="nm">${esc(g.name)}</span>
            <span class="sub">${esc([g.playtimeMinutes && hours(g.playtimeMinutes), g.lastPlayed && when(g.lastPlayed)].filter(Boolean).join(' · ') || (isInstalled(g) ? 'Installed' : 'Not installed'))}</span>
          </button>`;
  };
  const newsCard = ([g, n]) => {
    const a = g.art || {}, img = a.header || a.hero || a.cover;
    return `<button class="cl-news" data-open="${esc(g.id)}" data-tab="news">
            <span class="img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}</span>
            <span class="txt"><span class="when"><i class="${n.patch ? 'patch' : ''}">${newsKind(n)}</i>${esc(g.name)} · ${esc(when(n.date))}</span>
              <b>${esc(n.title)}</b>${n.text ? `<span class="sn">${esc(n.text)}</span>` : ''}</span>
          </button>`;
  };
  const wishSale = store ? wishlistIds().map(id => store.games[id]).filter(sg => sg && !hideOwned(sg) && bestDeal(sg)?.cut > 0)
    .sort((x, y) => bestDeal(y).cut - bestDeal(x).cut).slice(0, 8) : [];
  const dealPicks = store ? forYouGames({ sale: true }) : [], deals = dealPicks.slice(0, 5), dealWhy = dealPicks.why || new Map();
  const forYou = store ? forYouGames().filter(sg => !deals.includes(sg)).slice(0, 8) : [];
  const dealCardHtml = sg => {
    const d = bestDeal(sg), why = dealWhy.get(sg.id);
    return `<button class="cl-deal" data-price="${esc(sg.id)}" aria-label="${esc(sg.title)}, ${esc(money(d.price))}, ${d.cut}% off">
            <span class="img">${storeImg(sg)}</span>
            <span class="nm">${esc(sg.title)}</span>
            <span class="pr"><span class="cut">-${d.cut}%</span><span class="was">${esc(money(d.regular))}</span><b>${esc(money(d.price))}</b>${isLow(sg, d) ? '<span class="low">Lowest ever</span>' : ''}</span>
            ${why ? `<span class="why">${esc(why)}</span>` : ''}
          </button>`;
  };
  const caps = (title, games) => (games.length ? sec(title, '', `<div class="cl-caps">${games.slice(0, 12).map(capsule).join('')}</div>`, '<button class="link-btn" data-nav="library">Library</button>') : '');
  const parts = {
    feat: () => (feat.length ? `<section class="cl-feat" id="cl-feat" aria-label="Your recent games">${classicFeatHtml()}</section>` : ''),
    friends: () => caps('Friends are playing', friendsPlaying()),
    favs: () => caps('Favourites', sorted(all.filter(isFav), 'recent')),
    played: () => caps(played.length ? 'Played before' : 'Installed', played.length ? played : installed),
    deals: () => (deals.length ? `<section class="cl-deals" aria-labelledby="cl-deals-h">
          <div class="cl-sec-head"><h2 id="cl-deals-h">Best deals for you</h2><i>On sale now, like the games you play</i>
            <button class="link-btn" data-browse="sale">All deals</button></div>
          <div class="cl-deal-row">${deals.map(dealCardHtml).join('')}</div>
        </section>` : ''),
    news: () => (news.length ? sec('News from your games', 'Patch notes and announcements from the developers', `<div class="cl-news-grid">${news.map(newsCard).join('')}</div>`) : ''),
    wish: () => (wishSale.length ? sec('On sale from your wishlist', '', `<div class="cl-tiles land">${wishSale.map(storeTile).join('')}</div>`,
          '<button class="link-btn" data-store-tab="wishlist">Wishlist</button>') : ''),
    foryou: () => (forYou.length ? sec('For you in the Store', 'Like the games you play most', `<div class="cl-tiles land">${forYou.map(storeTile).join('')}</div>`,
          '<button class="link-btn" data-store-tab="store">Store</button>') : ''),
  };
  const shown = homeLayout().filter(s => s.on).map(s => parts[s.id]()).filter(Boolean);
  return `<section class="cl-page cl-home" id="cl-page"><div class="cl-home-in">
        ${shown[0] || ''}
        <div class="downloads cl-dl" id="downloads" hidden></div>
        ${shown.slice(1).join('')}
        <div class="home-foot">${chooseHomeBtn}</div>
      </div></section>`;
}
// The carousel's arrows and dots: only the carousel is drawn again, so the page stays where it is.
function classicFeat(i) {
  state.clFeat = i;
  const box = $('#cl-feat');
  if (!box) return;
  const keep = document.activeElement?.closest('#cl-feat') && (document.activeElement.matches('.cl-feat-arrow.prev') ? '.prev' : document.activeElement.matches('.cl-feat-arrow.next') ? '.next' : `.cl-dots [data-cl-feat="${i}"]`);
  box.innerHTML = classicFeatHtml();
  if (keep) box.querySelector(keep)?.focus({ preventScroll: true });
  const f = classicFeatured()[i];
  if (f) setBackdrop((f.art || {}).hero || (f.art || {}).header || '', true);
}
// A game chosen in the list: shown on the right, and the Library tab is where you are now.
function classicPick(id) {
  state.clSel = id;
  if (state.view.name === 'game') state.view = { name: 'game', id, from: state.view.from };
  else state.view = { name: 'library' };
  render.last = `${state.view.name}:${state.view.id || ''}`;  // the same page, so no page animation
  state.tabSwitch = false;
  // With a controller, straight onto Play; left goes back to the list. With a mouse or keys, stay on the row.
  return render().then(() => focusPlay() || $(`#cl-list [data-cl-pick="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }));
}
function refreshClassicList() {
  const box = $('#cl-list');
  if (!box) return;
  box.innerHTML = classicRows(classicGame());
  box.scrollTop = 0;
  document.querySelectorAll('[data-cl-filter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.clFilter === clFilter()));
  markPicked();
}
const mediaAsked = new Set(), mediaGot = new Set(), mediaFailed = new Set();
// Nothing came: the tab says so instead of "Loading".
function redrawEmptyMedia(t) { const box = $('#main .gp-panel'); if (box) box.innerHTML = mediaHtml(t); }
async function fillMedia(t) {
  if (!host.inApp || mediaOf(t) || !t.steamAppId || mediaAsked.has(t.id)) return;
  mediaAsked.add(t.id);
  const m = await host.media(t.steamAppId).catch(() => null);
  if (!m) { mediaAsked.delete(t.id); mediaFailed.add(t.id); } else { mediaGot.add(t.id); mediaFailed.delete(t.id); }  // no answer: asked again the next time
  if (!m || !(m.clip || m.screenshots?.length)) {
    if (state.gameTab === 'media' && shownGame()?.id === t.id) redrawEmptyMedia(t);
    return;
  }
  mediaKept.set(String(t.steamAppId), { ...m, screenshots: m.screenshots || [] });
  if (shownGame()?.id !== t.id) return;
  if (state.gameTab === 'media') redrawHoldingPlace();
  else overviewNews('shots');
}
// "In a game: FiveM", "Online", "Last online 3 days ago".
function friendStatus(f) {
  if (f.playing) return `Playing ${f.playing.name || 'a game'}`;
  if (f.state) return ['Offline', 'Online', 'Busy', 'Away', 'Snooze', 'Online', 'Online'][f.state] || 'Online';
  return f.lastOnline ? `Last online ${whenLower(f.lastOnline)}` : 'Offline';
}

// PLAY / INSTALL: straight away when there's one way (or a remembered one), otherwise ask which.
function startGame(t) {
  const run = runningCopy(t);
  if (run?.[1] === 'playing') return focusGame(run[0].id);
  if (run) return toast(`${t.name} is starting…`, run[0].launcher);  // pressed again while it starts
  const options = playOptions(t), saved = savedOption(t);
  if (options.length === 1 || saved) return runOption(saved || options[0]);
  state.pendingOptions = { title: t, options };
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog chooser" role="dialog" aria-modal="true" aria-labelledby="chooser-title">
        <h2 id="chooser-title">Play ${esc(t.name)} with</h2>
        <div class="options">
          ${options.map((o, i) => `
            <button class="option" data-option="${i}" style="${lineVar(o.copy.launcher)}">
              <i></i>
              <span class="o-main"><b>${esc(optionLabel(o))}</b>
                <span>${o.steamId && lib.steamSignedIn && o.steamId !== lib.steamSignedIn ? 'Switches Steam to this account first'
                  : o.steamId && o.steamId === lib.steamSignedIn ? 'Signed in now' : isInstalled(o.copy) ? 'Installed' : 'Not installed'}</span>
              </span>
              <span class="o-act${isInstalled(o.copy) ? '' : ' install'}">${isInstalled(o.copy) ? 'Play' : 'Install'}</span>
            </button>`).join('')}
        </div>
        <label class="check"><input type="checkbox" id="remember-choice"> Remember for this game</label>
      </div>
    </div>`;
  $('#layer .option').focus();
  closeOnScrim();
}
function chooseOption(i) {
  const { title, options } = state.pendingOptions || {};
  const o = options && options[i];
  if (!o) return;
  if ($('#remember-choice')?.checked) { forgetChoice(title); prefs.playWith[`title:${title.key}`] = o.key; savePrefs(); }
  $('#layer').innerHTML = '';
  state.pendingOptions = null;
  if (shownGame()) redrawShown();
  runOption(o);
}
const runOption = o => isInstalled(o.copy) ? play(o.copy, o.steamId) : install(o.copy, o.steamId);

