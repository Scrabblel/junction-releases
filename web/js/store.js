// ---------- store: prices from every official store, in the currency of the country they're for ----------
// The Store says its currency (store.currency); a DLC sale from Steam brings its own. Money is written the way
// Windows writes it here (moneyStyle, from the app): its locale, with Windows' own decimal and thousands marks.
let moneyStyle = { locale: 'nl-NL' };
let moneyFormats = {};
const money = (v, currency, whole = false) => {
  if (v === 0) return 'Free';
  currency ||= store?.currency || 'EUR';  // a price that doesn't say its currency (Intl would throw on none)
  const f = moneyFormats[`${currency} ${whole}`] ||= new Intl.NumberFormat(moneyStyle.locale,
    { style: 'currency', currency, ...(whole && { minimumFractionDigits: 0, maximumFractionDigits: 0 }) });
  return f.formatToParts(v).map(p => (p.type === 'decimal' && moneyStyle.decimal) || (p.type === 'group' && moneyStyle.group) || p.value).join('');
};
// Every country IsThereAnyDeal has prices for: Windows' list, without Kosovo, which it doesn't know.
const COUNTRIES = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = code => { try { return regionNames.of(code) || code; } catch { return code; } };
let countryNote = null;  // the country to mention once, the first time the Store shows (see the start-up)
// "Prices for Netherlands", where the country is a button for choosing another one.
const pricesNote = () => `Prices for <button class="link-btn" data-country>${esc(countryName(store.country || 'NL'))}</button> from the launchers' own stores`;
function shopLine(name) {
  const n = (name || '').toLowerCase();
  if (n.includes('steam')) return 'steam';
  if (n.includes('gog')) return 'gog';
  if (n.includes('epic')) return 'epic';
  if (n.includes('ubisoft')) return 'ubisoft';
  if (/\bea\b|electronic arts|origin/.test(n)) return 'ea';
  if (n.includes('battle.net') || n.includes('blizzard')) return 'battlenet';
  if (n.includes('rockstar')) return 'rockstar';
  if (n.includes('microsoft') || n.includes('xbox')) return 'xbox';
  return null;
}
const shopVar = name => `--c: ${shopLine(name) ? `var(--line-${shopLine(name)})` : 'var(--ink-faint)'}`;
const shopName = id => (store && store.shops[id]) || 'Store';
function dealsFor(sg) {
  return state.shops.size ? sg.deals.filter(d => state.shops.has(String(d.shop))) : sg.deals;
}
const bestDeal = sg => dealsFor(sg)[0] || null;
const isLow = (sg, d) => !!(d && sg.historyLow && d.price <= sg.historyLow.price + 0.005);
// A game you own is off the wishlist: bought on any launcher, it leaves on its own (Steam's wishlist keeps a game
// bought elsewhere, and Junction's stars stay on this PC, so Junction hides it rather than changing either).
function isWished(id) {
  if (prefs.unwished.includes(id) || (store?.games[id] && ownsOf(store.games[id]).length)) return false;
  return prefs.wishlist.includes(id) || (store && store.wishlist.some(w => w.id === id));
}
function storeImg(sg) {
  return sg.image ? `<img src="${esc(sg.image)}" alt="" loading="lazy">` : `<span class="ph">${esc(initials(sg.title))}</span>`;
}
function priceBlock(d) {
  if (!d) return '<span class="note">No current price</span>';
  return `<span class="pr">${d.cut > 0 ? `<span class="cut">-${d.cut}%</span><span class="was">${money(d.regular)}</span>` : ''}<span class="now-price">${money(d.price)}</span></span>`;
}
function dealCard(sg) {
  const d = bestDeal(sg);
  const name = d ? shopName(d.shop) : '';
  return `
    <button class="deal" style="${shopVar(name)}" data-price="${esc(sg.id)}">
      <div class="img">${storeImg(sg)}</div>
      <div class="body">
        <span class="t">${esc(sg.title)}</span>
        <div class="flags">${sg.dlc ? '<span class="flag">DLC</span>' : ''}${isLow(sg, d) ? '<span class="flag low">Lowest ever</span>' : ''}${ownsOf(sg).length ? '<span class="flag owned">Owned</span>' : ''}${isWished(sg.id) ? '<span class="flag wish">Wishlist</span>' : ''}</div>
        <div class="price-row"><span class="shop"><i></i>${esc(name)}</span>${priceBlock(d)}</div>
      </div>
    </button>`;
}
function updatedLabel() {
  const d = new Date(store.fetchedAt * 1000);
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
// Only for the Store and Wishlist pages: they show the wait, or the error, in place of the page.
async function ensureStore() {
  if (store) return true;
  const view = state.view;
  $('#main').innerHTML = `
    <div class="page no-hero" aria-busy="true" aria-label="Loading prices">
      <div class="page-head"><div>
        <h1>${sectionOf(view) === 'wishlist' ? 'Wishlist' : 'Store'}</h1>
        <p class="hint store-wait">Fetching prices from the stores. The first time takes a minute or two.</p>
      </div></div>
      <div class="deal-grid">${'<div class="sk sk-card"></div>'.repeat(12)}</div>
    </div>`;
  const ok = await loadStoreQuiet();
  // Moved on to another page while prices loaded: that page is already drawn; leave it alone.
  if (state.view !== view) return false;
  if (ok) return true;
  $('#main').innerHTML = `<div class="page no-hero"><div class="page-head"><h1>${sectionOf(view) === 'wishlist' ? 'Wishlist' : 'Store'}</h1></div><div class="empty-state">
    <p>Junction couldn’t load prices right now. If it keeps happening, report it: profile picture → Help → Report a problem.</p>
    <button class="btn" type="button" id="store-retry">Try again</button></div></div>`;
  $('#store-retry').onclick = () => render();
  $('#store-retry').focus({ preventScroll: true });
  return false;
}

// The store has two pages: Featured (Steam-style shelves) and Browse all (every game, with filters).
const catalogGames = () => store.catalog.map(id => store.games[id]).filter(Boolean);
const hideOwned = sg => !prefs.showOwned && ownsOf(sg).length > 0;
function topTags(n) {
  const counts = {};
  for (const sg of catalogGames()) for (const t of sg.tags || []) counts[t] = (counts[t] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n);
}
function isNew(sg) {
  return sg.released && (store.fetchedAt * 1000 - new Date(sg.released)) < 183 * 864e5 && new Date(sg.released) <= store.fetchedAt * 1000;
}
// Browse all's title row looks like the Library's: the name, a count, and the same rounded switch.
function storeHead(active, count) {
  return `
    <div class="lhead">
      <h1>Store <span>${count}</span></h1>
      <div class="seg" role="group" aria-label="Store pages">
        <button data-store-tab="store" aria-pressed="${active === 'store'}">Featured</button>
        <button data-store-tab="browse" aria-pressed="${active === 'browse'}">Browse all</button>
      </div>
      <p class="note lhead-tools">${pricesNote()} · ${updatedLabel()}</p>
    </div>`;
}
// The Store front looks like Home: the focused game's art behind its price, and rows of games.
function storeTile(sg) {
  const d = bestDeal(sg);
  return `
    <button class="tile land${ownsOf(sg).length ? ' owned' : ''}" data-price="${esc(sg.id)}" data-sfocus="${esc(sg.id)}"
            aria-label="${esc(sg.title)}${d ? `, ${money(d.price)}` : ''}">
      <span class="art">${storeImg(sg)}${d ? `<span class="tag">${d.cut > 0 ? `<i>-${d.cut}%</i>` : ''}${money(d.price)}</span>` : ''}</span>
      <span class="cap">${esc(sg.title)}</span>
    </button>`;
}
const freeDate = f => f.until ? new Date(f.until * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
function freeTile(f, i) {
  const have = libraryTitleFor(f);
  return `
    <a class="tile land${have ? ' owned' : ''}" href="${esc(f.url)}" target="_blank" rel="noopener" data-sfocus="free:${i}" aria-label="${esc(f.title)}, free on ${esc(f.store)}">
      <span class="art">${f.image ? `<img src="${esc(f.image)}" alt="" loading="lazy">` : `<span class="ph">${esc(initials(f.title))}</span>`}
        <span class="tag free">${have ? 'In your library' : `Free${f.until ? ` until ${esc(freeDate(f))}` : ''}`}</span></span>
      <span class="cap">${esc(f.title)}</span>
    </a>`;
}
const browseTile = (count, preset) => `
  <button class="tile all land" data-browse="${esc(preset)}" aria-label="See all"><span class="art"><b>${count}</b>See all</span></button>`;

// Store games that match the genres you spend hours in, with the game that matches best as the reason.
const forYouWhy = new Map();
// With `sale`: only games with a real discount, and a bigger one counts for more. Its reasons come back as `.why`
// (the Store's own "For you" row keeps forYouWhy).
function forYouGames({ sale = false } = {}) {
  const played = titles.filter(t => t.playtimeMinutes > 60 && !isHidden(t) && t.tags.length)
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes).slice(0, 80);
  const w = {};
  for (const t of played) t.tags.slice(0, 8).forEach((g, i) => { w[g] = (w[g] || 0) + Math.sqrt(t.playtimeMinutes) / Math.sqrt(i + 1); });
  const top = Math.max(1, ...Object.values(w));
  const wished = new Set(wishlistIds());
  const scored = [];
  for (const sg of catalogGames()) {
    if (ownsOf(sg).length || wished.has(sg.id) || !bestDeal(sg) || libraryTitleFor(sg)) continue;
    if (sale && !(bestDeal(sg).cut >= 25)) continue;
    const tags = (sg.tags || []).slice(0, 8);
    if (tags.length < 3) continue;
    const fit = tags.reduce((s, g, i) => s + (w[g] || 0) / top / Math.sqrt(i + 1), 0) / Math.sqrt(tags.length);
    const liked = sg.score != null && sg.scoreCount > 300 ? sg.score / 100 : .55;
    scored.push([sg, fit * (.35 + liked) * (sale ? .5 + bestDeal(sg).cut / 100 : 1)]);
  }
  const picks = scored.sort((a, b) => b[1] - a[1]).slice(0, ROW_MAX).map(([sg]) => sg);
  const why = sale ? new Map() : forYouWhy;
  why.clear();
  for (const sg of picks) {
    const tags = (sg.tags || []).slice(0, 6);
    // The reason is the played game that shares the most of its main genres; hours only break ties.
    const best = played.map(t => {
      const mine = t.tags.slice(0, 8);
      const shared = tags.reduce((s, g, i) => s + (mine.includes(g) ? 1 / Math.sqrt(i + 1) : 0), 0);
      return [t, shared * shared * Math.log10(t.playtimeMinutes + 10), tags.filter(g => mine.includes(g)).length];
    }).sort((a, b) => b[1] - a[1])[0];
    if (best && best[2] >= 2) why.set(sg.id, `Because you play ${best[0].name}`);
  }
  picks.why = why;
  return picks;
}
function storeRows() {
  const pick = (list, n) => list.filter(sg => sg && bestDeal(sg) && !hideOwned(sg)).slice(0, n);
  const catalog = catalogGames();
  const rows = [];
  const add = (title, games, preset, count, note) => { if (games.length) rows.push({ title, games, preset, count, note }); };
  const wishSale = wishlistIds().map(id => store.games[id]).filter(sg => bestDeal(sg)?.cut > 0)
    .sort((a, b) => bestDeal(b).cut - bestDeal(a).cut);
  add('Wishlist on sale', wishSale.slice(0, ROW_MAX), 'wishlist', wishSale.length);
  const popular = [...catalog].sort((a, b) => (a.rank || 9e9) - (b.rank || 9e9));
  add('Popular right now', pick(popular, ROW_MAX), 'popular', pick(popular, 1e9).length);
  add('For you', forYouGames(), 'foryou', null, 'Based on what you play');
  const sale = store.frontDeals.map(id => store.games[id]).filter(sg => bestDeal(sg)?.cut > 0);
  add('On sale', pick(sale, ROW_MAX), 'sale', catalog.filter(sg => bestDeal(sg)?.cut > 0 && !hideOwned(sg)).length);
  add('Top sellers on Steam', pick(store.topSellers.map(id => store.games[id]), ROW_MAX), '', null);
  const fresh = catalog.filter(isNew).sort((a, b) => new Date(b.released) - new Date(a.released));
  add('New releases', pick(fresh, ROW_MAX), 'new', pick(fresh, 1e9).length, 'Last six months');
  return rows;
}
function renderFront() {
  const rows = storeRows();
  const first = (state.sfocus && (state.sfocus.startsWith('free:') || store.games[state.sfocus]) && state.sfocus) || rows[0]?.games[0]?.id;
  let i = 0;
  const row = (title, note, inner) => `
    <section class="hrow${i ? ' later' : ''}" style="--i:${i++}" aria-label="${esc(title)}">
      <h2>${esc(title)} ${note != null && note !== '' ? `<i>${esc(note)}</i>` : ''}</h2>
      ${inner}
    </section>`;
  $('#main').innerHTML = `
    <div class="home store-front measuring${state.opened.store ? '' : ' intro'}">
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      <section class="focus" id="focus" aria-live="polite"></section>
      <div class="rows">
        <div class="store-tools">
          <label class="lsearch">${ICON.search}
            <input id="store-search" type="search" placeholder="Search every store" autocomplete="off" aria-label="Search every store for a game"></label>
          <button class="pill" data-store-tab="browse">Browse all</button>
          <label class="check"><input type="checkbox" id="show-owned" ${prefs.showOwned ? 'checked' : ''}> Show games I own</label>
          <span class="note">${pricesNote()} · ${updatedLabel()}</span>
        </div>
        ${rows.map(r => row(r.title, r.note, `<div class="tiles">${r.games.map(storeTile).join('')}${r.preset === 'wishlist'
          ? `<button class="tile all land" data-nav="wishlist" aria-label="Open your wishlist"><span class="art"><b>${r.count}</b>Wishlist</span></button>`
          : r.preset === 'foryou' ? '' : browseTile(r.count || 'All', r.preset)}</div>`)).join('')}
        ${store.free.length ? row('Free to keep', 'Claim it in the store', `<div class="tiles">${store.free.map(freeTile).join('')}</div>`) : ''}
        ${row('Browse by genre', '', `<div class="chips">${topTags(18).map(([t]) => `<button class="line-chip genre" data-browse="genre:${esc(t)}"><i></i>${esc(t)}</button>`).join('')}</div>`)}
      </div>
      <button class="scroll-hint" data-expand>${ICON.chevron} More rows</button>
    </div>`;
  if (first) setStoreFocus(first);
  holdStorePanel();
  sizeIntro();
}
function setStoreFocus(id) {
  const f = $('#focus');
  if (!f || (state.view.name !== 'store' && state.view.name !== 'wishlist')) return;
  state.sfocus = id;
  const p = storePanel(id);
  if (!p) return;
  setBackdrop(...p.bg);
  queueTrailer(store.games[id]?.steamAppId);
  f.innerHTML = p.html;
}
// What the panel above the Store's and the wishlist's rows says about a game: its HTML and the picture behind it.
function storePanel(id) {
  if (id.startsWith('free:')) {
    const fr = store.free[Number(id.slice(5))];
    if (!fr) return null;
    const have = libraryTitleFor(fr);
    return { bg: [fr.image || '', true], html: `
      <h1>${esc(fr.title)}</h1>
      <p class="price-now">Free <span class="at">on ${esc(fr.store)}</span></p>
      <p>${have ? `Already in your library (${esc(launcherNames(have))})` : `Yours to keep if you claim it${fr.until ? ` before ${esc(freeDate(fr))}` : ''}.`}</p>
      <div class="btns"><a class="pill primary" href="${esc(fr.url)}" target="_blank" rel="noopener">Claim on ${esc(fr.store)}</a></div>` };
  }
  const sg = store.games[id];
  if (!sg) return null;
  const d = bestDeal(sg), shots = sg.screenshots || [];
  const mine = ownsOf(sg).length ? libraryTitleFor(sg) : null;
  const meta = [
    d && isLow(sg, d) ? 'Lowest price ever' : sg.historyLow ? `Lowest ever ${money(sg.historyLow.price)}` : null,
    sg.score != null && sg.scoreCount > 0 ? `${sg.score}% positive` : null,
    sg.released ? releasedLabel(sg.released) : null,
    ownsOf(sg).length ? `You own this on ${ownsOf(sg).map(o => o.label).join(', ')}` : null,
  ].filter(Boolean).join(' · ');
  return { bg: [shots[0] || sg.image || '', !shots[0]], html: `
    <h1>${esc(sg.title)}</h1>
    ${d ? `<p class="price-now">${d.cut > 0 ? `<i>-${d.cut}%</i>` : ''}${money(d.price)}${d.cut > 0 ? `<s>${money(d.regular)}</s>` : ''} <span class="at">at ${esc(shopName(d.shop))}</span></p>` : ''}
    ${meta ? `<p>${esc(meta)}</p>` : ''}
    ${forYouWhy.has(sg.id) && state.view.name === 'store' ? `<p class="why">${esc(forYouWhy.get(sg.id))}</p>` : ''}
    ${(sg.tags || []).length ? `<p class="tags">${esc(sg.tags.slice(0, 4).join(' · '))}</p>` : ''}
    ${sg.history && sg.history.length > 1 ? `<div class="trend" title="Best price over the last year">${sparkline(sg.history)}</div>` : ''}
    ${friendsLine(sg.steamAppId)}
    <div class="btns">
      <button class="pill primary" data-price="${esc(sg.id)}">${ICON.tag}Compare prices</button>
      ${mine ? `<button class="pill" data-open="${esc(mine.id)}">In your library</button>`
        : ownsOf(sg).length ? `<button class="pill" data-nav="library">In your library</button>`
        : d ? `<a class="pill" href="${esc(d.url)}" target="_blank" rel="noopener">Buy at ${esc(shopName(d.shop))}</a>` : ''}
      ${wishBtn(sg.id, `data-swish="${esc(sg.id)}"`)}
    </div>` };
}
// The panel keeps the height of its tallest game on the page, so moving along a row never moves the rows.
function holdStorePanel() {
  const page = $('#focus')?.closest('.store-front, .wish-front');
  if (!page || !page.querySelector('.rows')) return;
  const probe = document.createElement('section');
  probe.className = 'focus';
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;min-height:0;width:100%';
  page.append(probe);
  let tall = 0;
  for (const id of new Set([...page.querySelectorAll('[data-sfocus]')].map(el => el.dataset.sfocus))) {
    probe.innerHTML = storePanel(id)?.html || '';
    tall = Math.max(tall, probe.offsetHeight);
  }
  probe.remove();
  page.style.setProperty('--focus-h', `${Math.ceil(tall)}px`);
}
// A labelled star button: "Add to wishlist", or "On your wishlist" once it's on. None for a game you own.
function wishBtn(id, attr) {
  if (store?.games[id] && ownsOf(store.games[id]).length) return '';
  const on = isWished(id);
  return `<button class="pill wish-btn" ${attr} aria-pressed="${on}"${on ? ' title="Remove from wishlist"' : ''}>${on ? ICON.star : ICON.starLine}<span>${on ? 'On your wishlist' : 'Add to wishlist'}</span></button>`;
}

// Search words: "Assassin's creed 2" -> ["assassins", "creed", "2"] (one letter on its own says nothing).
const searchWords = text => String(text).toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 1 || /\d/.test(w));
const searchTexts = new WeakMap();
const searchText = sg => {
  let v = searchTexts.get(sg);
  if (!v || v[0] !== sg.title) searchTexts.set(sg, v = [sg.title, ` ${searchWords(sg.title).join(' ')} `]);
  return v[1];
};
const liveKey = () => searchWords(state.browse.q).join(' ');
const liveFound = new Map();  // search -> ids of the games every store gave for it
let liveAsking = null;
// A game matches when its name has every word, or (a game the live search gave) at least half of them.
function searchMatch(sg, words, live) {
  const name = searchText(sg);
  const hits = words.filter(w => name.includes(` ${w}`)).length;
  return hits === words.length || (live?.has(sg.id) && hits >= Math.ceil(words.length / 2));
}
// What Browse says about the search of every store: still looking, or it didn't work.
function liveNote() {
  const q = liveKey();
  if (!host.inApp || q.length < 3 || liveFound.has(q)) return '';
  return liveFailed === q ? 'Couldn’t search every store just now' : 'Searching every store…';
}
let liveFailed = null, liveTimer;
// IsThereAnyDeal knows far more games than the Store's list: look the search up there too, a moment after typing stops.
async function liveSearch() {
  const q = liveKey();
  if (!host.inApp || !store || q.length < 3 || liveFound.has(q) || liveAsking === q || liveFailed === q) return;
  liveAsking = q;
  const found = await host.searchPrices(state.browse.q.trim()).catch(() => null);
  liveAsking = null;
  if (!found) liveFailed = q;
  else {
    liveFound.set(q, new Set(found.map(g => g.id)));
    if (liveFound.size > 100) liveFound.delete(liveFound.keys().next().value);
    for (const g of found) if (!store.games[g.id]) { store.games[g.id] = g; liveGames.set(g.id, g); }
  }
  if (state.view.name === 'browse' && liveKey() === q) { redrawBrowseKeeping(); vkbShow(); }
}
// Draw Browse again with what came in, keeping the scroll, the selection and the cursor in the search box.
function redrawBrowseKeeping() {
  const main = $('#main'), y = main.scrollTop, a = document.activeElement, keep = focusKey(a);
  const caret = a?.id === 'browse-search' ? [a.selectionStart, a.selectionEnd] : null;
  renderBrowse();
  main.scrollTop = y;
  const el = findByKey(keep);
  el?.focus({ preventScroll: true });
  if (caret && el) el.setSelectionRange(...caret);
}
function browseResults() {
  const b = state.browse;
  const q = b.q.trim().toLowerCase(), words = searchWords(q), live = liveFound.get(liveKey());
  // A search looks through everything in the snapshot (and what every store gave). Games you own follow
  // "Show games I own" there too; how many it hid is counted, so the page can offer them.
  const pool = q ? Object.values(store.games) : catalogGames();
  let ownedHidden = 0;
  const list = pool.filter(sg => {
    const d = bestDeal(sg);
    if (!d) return false;
    if (q && words.length && !searchMatch(sg, words, live)) return false;
    if (q && !words.length && !sg.title.toLowerCase().includes(q)) return false;
    if (b.genres.size && ![...b.genres].every(t => (sg.tags || []).includes(t))) return false;
    if (b.maxPrice !== '' && d.price > Number(b.maxPrice)) return false;
    if (b.onSale && !(d.cut > 0)) return false;
    if (hideOwned(sg)) { ownedHidden++; return false; }
    return true;
  });
  const by = {
    rank: (x, y) => (x.rank || 9e9) - (y.rank || 9e9),
    new: (x, y) => new Date(y.released || 0) - new Date(x.released || 0),
    price: (x, y) => bestDeal(x).price - bestDeal(y).price,
    cut: (x, y) => bestDeal(y).cut - bestDeal(x).cut,
    score: (x, y) => ((y.scoreCount || 0) >= 500 ? y.score || 0 : 0) - ((x.scoreCount || 0) >= 500 ? x.score || 0 : 0),
  };
  // A search also finds DLC: in the usual order, after the games.
  const out = list.sort((x, y) => (b.sort === 'rank' && !!x.dlc - !!y.dlc) || by[b.sort](x, y) || by.rank(x, y));
  out.ownedHidden = b.q.trim() ? ownedHidden : 0;
  return out;
}

// The Browse filter's "Under …" steps: 5, 10, 20 and 40 in euros or dollars, steps of about the same worth in
// other currencies, rounded to tidy amounts. A currency not listed goes by what games cost in it.
const PRICE_SCALE = { PLN: 4, BRL: 5, CNY: 5, TWD: 25, TRY: 40, INR: 50, PHP: 50, JPY: 200, ARS: 1000, KRW: 1000, IDR: 10000 };
function priceSteps() {
  if (['EUR', 'USD', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF'].includes(store.currency)) return [5, 10, 20, 40];
  let scale = PRICE_SCALE[store.currency];
  if (!scale) {
    const regular = catalogGames().map(sg => sg.deals[0]?.regular).filter(v => v > 0).sort((a, b) => a - b);
    scale = regular.length ? regular[regular.length >> 1] / 20 : 1;  // a typical Store game costs about 20 euros
  }
  const tidy = v => {
    const p = 10 ** Math.floor(Math.log10(v));
    return [1, 2, 2.5, 5, 10].map(m => m * p).reduce((a, b) => (Math.abs(Math.log(b / v)) < Math.abs(Math.log(a / v)) ? b : a));
  };
  return [5, 10, 20, 40].map(v => tidy(v * scale));
}
function renderBrowse() {
  const b = state.browse;
  const results = browseResults();
  const prices = [['', 'Any price'], ['0', 'Free'], ...priceSteps().map(v => [String(v), `Under ${money(v, store.currency, true)}`])];
  const shopCounts = {};
  for (const sg of catalogGames()) for (const d of sg.deals) shopCounts[d.shop] = (shopCounts[d.shop] || 0) + 1;
  const topShops = Object.keys(shopCounts).sort((x, y) => shopCounts[y] - shopCounts[x]).slice(0, 10);
  const active = [
    b.q.trim() && ['q', `“${b.q.trim()}”`], b.onSale && ['sale', 'On sale'],
    b.maxPrice !== '' && ['price', prices.find(p => p[0] === b.maxPrice)[1]],
    ...[...b.genres].map(g => [`genre:${g}`, g]), ...[...state.shops].map(id => [`shop:${id}`, shopName(id)]),
  ].filter(Boolean);

  const BSORTS = { rank: 'Popular', new: 'Newest', price: 'Lowest price', cut: 'Biggest discount', score: 'Best reviews' };
  const shopOn = state.shops.size, genreOn = b.genres.size;
  const count = `${results.length} ${results.some(sg => sg.dlc) ? (results.length === 1 ? 'result' : 'results') : 'games'}`;
  $('#main').innerHTML = `
    <div class="page browse-page">
      ${storeHead('browse', count)}
      <div class="fbar">
        <label class="lsearch">${ICON.search}
          <input id="browse-search" type="search" placeholder="Search every store" autocomplete="off" aria-label="Search every store for a game" value="${esc(b.q)}"></label>
        <div class="pop${state.pop === 'shops' ? ' open' : ''}">
          <button class="fsel${shopOn ? ' on' : ''}" data-pop="shops" aria-expanded="${state.pop === 'shops'}">${shopOn === 1 ? esc(shopName([...state.shops][0])) : 'Stores'}${shopOn > 1 ? ` <b>${shopOn}</b>` : ''}${ICON.chevron}</button>
          <div class="pop-panel" role="group" aria-label="Stores">
            ${topShops.map(id => `<button class="pop-opt" style="${shopVar(shopName(id))}" data-shop="${esc(id)}" aria-pressed="${state.shops.has(id)}"><i></i>${esc(shopName(id))}<b>${shopCounts[id]}</b></button>`).join('')}
          </div>
        </div>
        <div class="pop${state.pop === 'bgenres' ? ' open' : ''}">
          <button class="fsel${genreOn ? ' on' : ''}" data-pop="bgenres" aria-expanded="${state.pop === 'bgenres'}">${genreOn === 1 ? esc([...b.genres][0]) : 'Genres'}${genreOn > 1 ? ` <b>${genreOn}</b>` : ''}${ICON.chevron}</button>
          <div class="pop-panel pick" role="group" aria-label="Genres">
            ${topTags(24).map(([t, n]) => `<button class="pop-opt" data-genre="${esc(t)}" aria-pressed="${b.genres.has(t)}"><i></i>${esc(t)}<b>${n}</b></button>`).join('')}
          </div>
        </div>
        ${popPick('price', b.maxPrice === '' ? 'Price' : prices.find(p => p[0] === b.maxPrice)[1], prices, b.maxPrice, { on: b.maxPrice !== '' })}
        ${popPick('bsort', `Sort: ${BSORTS[b.sort]}`, Object.entries(BSORTS), b.sort)}
        <button class="fsel toggle" id="on-sale" aria-pressed="${b.onSale}">On sale</button>
        <button class="fsel toggle" id="show-owned" aria-pressed="${!!prefs.showOwned}">Games I own</button>
      </div>
      ${active.length || liveNote() ? `<div class="libchips">
        ${active.map(([k, label]) => `<button class="line-chip active-chip" data-unfilter="${esc(k)}" aria-label="Remove filter ${esc(label)}">${esc(label)} <span aria-hidden="true">×</span></button>`).join('')}
        ${results.ownedHidden && results.length ? `<button class="line-chip" id="show-owned-hits" title="Games you own are hidden">+ ${results.ownedHidden} you own</button>` : ''}
        ${active.length > 1 ? '<button class="link-btn" id="clear-filters">Clear all filters</button>' : ''}
        ${liveNote() ? `<span class="note live-note" aria-live="polite">${esc(liveNote())}</span>` : ''}
      </div>` : ''}
      <section class="section results">
          ${results.length ? `<div class="deal-grid">${results.slice(0, b.limit).map(dealCard).join('')}</div>`
            : liveNote() === 'Searching every store…' ? `<div class="deal-grid" aria-busy="true">${'<div class="sk sk-card"></div>'.repeat(4)}</div>`
            : results.ownedHidden ? emptyState(ICON.search, results.ownedHidden === 1 ? 'You already own the game that matches' : `You already own the ${results.ownedHidden} games that match`, 'Games you own are hidden. Show them to compare prices or editions.', '<button class="pill" id="show-owned-hits">Show games I own</button>')
            : active.length === 1 && b.q.trim() && host.inApp ? emptyState(ICON.search, `No store sells “${b.q.trim()}”`, 'Junction looked in its Store and at every store it compares. Check the spelling, or try fewer words.', '')
            : emptyState(ICON.search, 'No games match these filters', 'Try fewer genres, a higher price limit, or another search.', '<button class="pill" id="clear-filters">Clear filters</button>')}
          ${results.length > b.limit ? `<button class="btn more" id="more-browse">Show more games</button>` : ''}
      </section>
    </div>`;
  clearTimeout(liveTimer);
  if (liveNote() === 'Searching every store…') liveTimer = setTimeout(liveSearch, 450);
}

function presetBrowse(preset) {
  state.browse = { q: '', genres: new Set(), maxPrice: '', onSale: false, sort: 'rank', limit: 60 };
  if (preset === 'sale') { state.browse.onSale = true; }
  if (preset === 'new') { state.browse.sort = 'new'; }
  if (preset.startsWith('genre:')) state.browse.genres.add(preset.slice(6));
  go({ name: 'browse' });
}

// Other editions of the same game in the price snapshot (Deluxe, GOTY, bundles...), so you don't overpay.
const EDITION_WORDS = /\b(standard|deluxe|ultimate|gold edition|premium|complete|definitive|digital|special|collectors?|legendary|game of the year|goty|enhanced|directors cut|remastered|bundle|pack|collection|edition|super|cross gen|vault|year \d+|season pass|redux|remake|remaster|hd|classic)\b/g;
const editionBase = title => String(title).toLowerCase().replace(/[™®©’']/g, '').replace(/[^a-z0-9]+/g, ' ').replace(EDITION_WORDS, ' ').replace(/\s+/g, ' ').trim();
function editionsOf(sg) {
  const b = editionBase(sg.title);
  if (b.length < 3 || sg.dlc) return [];  // a DLC isn't an edition of its game ("Pack" is an edition word)
  return Object.values(store.games).filter(x => x.id !== sg.id && !x.dlc && editionBase(x.title) === b && bestDeal(x));
}
function editionsHtml(sg) {
  const mine = bestDeal(sg), others = editionsOf(sg).sort((a, b) => bestDeal(a).price - bestDeal(b).price);
  if (!others.length) return '';
  const cheaper = mine && others.find(x => bestDeal(x).price < mine.price - .005);
  const owned = others.find(x => ownsOf(x).length);
  return `
    <section class="editions">
      ${owned ? `<p class="edition-warn">You already own <b>${esc(owned.title)}</b>.</p>`
        : cheaper ? `<p class="edition-warn"><b>${esc(cheaper.title)}</b> is cheaper: ${money(bestDeal(cheaper).price)} at ${esc(shopName(bestDeal(cheaper).shop))}.</p>` : ''}
      <h2>Other editions</h2>
      <div class="edition-list">${others.map(x => {
        const d = bestDeal(x), diff = mine ? d.price - mine.price : 0;
        return `<button class="edition" data-price="${esc(x.id)}">
          <span class="n">${esc(x.title)}${ownsOf(x).length ? ' <i>Owned</i>' : ''}</span>
          <span class="diff ${diff < 0 ? 'less' : ''}">${!mine ? '' : Math.abs(diff) < .005 ? 'Same price' : diff < 0 ? `${money(-diff)} cheaper` : `${money(diff)} more`}</span>
          <b>${money(d.price)}</b></button>`;
      }).join('')}</div>
    </section>`;
}
function renderPrice(sg) {
  const deals = sg.deals, best = deals[0];
  const backTo = state.view.from === 'library' ? (findGame(state.view.back)?.name || 'Library')
    : state.view.from === 'price' ? (store.games[state.view.up?.id]?.title || 'Store')
    : { wishlist: 'Wishlist', browse: 'Browse all', home: 'Home' }[state.view.from] || 'Store';
  const shots = sg.screenshots || [];
  const mine = ownsOf(sg).length ? libraryTitleFor(sg) : null;
  const fetchHistory = host.inApp && !sg.history;
  const facts = [
    sg.dlc && 'DLC',
    sg.released && releasedLabel(sg.released),
    sg.score != null && sg.scoreCount > 0 && `${sg.score}% positive on Steam${sg.scoreCount ? ` (${sg.scoreCount.toLocaleString('en-GB')} reviews)` : ''}`,
    sg.earlyAccess && 'Early access',
  ].filter(Boolean);
  const low = sg.historyLow;
  const lowNote = !best ? '' : isLow(sg, best) ? 'Lowest price ever'
    : low ? `Lowest ever ${money(low.price)}${low.shop ? ` at ${shopName(low.shop)}` : ''}` : '';
  const rows = deals.map((d, i) => `
    <tr class="${i === 0 ? 'best' : ''}">
      <td><a class="shop" style="${shopVar(shopName(d.shop))}" href="${esc(d.url)}" target="_blank" rel="noopener"><i></i>${esc(shopName(d.shop))}</a></td>
      <td class="num"><span class="now-price">${money(d.price)}</span>${isLow(sg, d) ? '<span class="low-mark">lowest ever</span>' : ''}</td>
      <td class="num hide-narrow">${d.cut > 0 ? `<span class="was">${money(d.regular)}</span>` : money(d.regular)}</td>
      <td class="num">${d.cut > 0 ? `<span class="cut">-${d.cut}%</span>` : '–'}</td>
      <td class="num hide-narrow">${d.storeLow != null ? money(d.storeLow) : '–'}</td>
      <td class="num"><a class="open-store" href="${esc(d.url)}" target="_blank" rel="noopener" aria-label="Open ${esc(shopName(d.shop))}">↗</a></td>
    </tr>`).join('');

  $('#main').innerHTML = `
    <section class="hero" style="${shopVar(best ? shopName(best.shop) : '')}">
      ${shots[0] ? `<img class="bg" src="${esc(shots[0])}" alt="">` : sg.image ? `<img class="bg blur" src="${esc(sg.image)}" alt="">` : ''}
      <div class="hero-inner">
        <button class="btn back" data-back>${ICON.back} ${esc(backTo)}</button>
        <div class="hero-bottom">
          ${sg.image ? `<div class="capsule"><img src="${esc(sg.image)}" alt=""></div>` : ''}
          <h1 class="title">${esc(sg.title)}</h1>
        </div>
      </div>
    </section>
    <div class="actionbar buybar">
      <div class="play-wrap">
        ${best ? `<div class="buy-price">${best.cut > 0 ? `<span class="cut">-${best.cut}%</span><span class="was">${money(best.regular)}</span>` : ''}<span class="big-price">${money(best.price)}</span></div>
        <span class="play-note">at ${esc(shopName(best.shop))}${lowNote ? ` · ${esc(lowNote)}` : ''}</span>` : `<span class="big-price muted">${sg.gone ? 'Not in today’s price list' : 'Not for sale right now'}</span>`}
      </div>
      <div class="buy-acts">
        ${mine ? `<button class="play" data-open="${esc(mine.id)}">${ICON.play}<span>In your library</span></button>`
          : ownsOf(sg).length ? `<button class="play" data-nav="library">${ICON.play}<span>In your library</span></button>`
          : best ? `<a class="play buy" href="${esc(best.url)}" target="_blank" rel="noopener"><span>Buy at ${esc(shopName(best.shop))}</span> ↗</a>` : ''}
        ${wishBtn(sg.id, 'id="wish"')}
      </div>
    </div>
    <div class="game-body">
      ${ownsOf(sg).length ? `<p class="owned-line">${ICON.folder}You own this on ${esc(ownsOf(sg).map(o => o.label).join(' and '))}.</p>` : ''}
      ${friendsLine(sg.steamAppId)}
      ${editionsHtml(sg)}
      ${facts.length ? `<p class="facts">${esc(facts.join(' · '))}</p>` : ''}
      ${(sg.tags || []).length ? `<div class="filters">${sg.tags.map(t => `<button class="line-chip genre" data-browse="genre:${esc(t)}"><i></i>${esc(t)}</button>`).join('')}</div>` : ''}
      ${shots.length ? `<div class="media">${shots.map((s, i) => `<button class="m shot" data-shot="${i}" aria-label="Screenshot ${i + 1}"><img src="${esc(s)}" alt="" loading="lazy"></button>`).join('')}</div>`
        : sg.steamAppId ? `<div><a class="link-btn" href="https://store.steampowered.com/app/${esc(sg.steamAppId)}" target="_blank" rel="noopener">Screenshots and trailers on Steam ↗</a></div>` : ''}
      <section class="section">
        <h2>Every store · ${deals.length}</h2>
        ${deals.length ? `<div class="table-wrap"><table class="prices">
          <thead><tr><th>Store</th><th class="num">Price</th><th class="num hide-narrow">Normal</th><th class="num">Off</th><th class="num hide-narrow">Lowest here</th><th class="num"><span class="sr">Open</span></th></tr></thead>
          <tbody>${rows}</tbody></table></div>` : (sg.gone ? emptyState(ICON.tag, 'Not in today’s price list', 'Junction checks prices for the most popular games and games on sale. It stays on your wishlist, and its prices show again when it’s back in the list.')
        : emptyState(ICON.tag, 'No store sells this right now', 'Star it and it stays on your wishlist, so you see it when a store has it.'))}
      </section>
      <section class="section" id="price-dlc"${dlcListOf(sg.steamAppId)?.length ? '' : ' hidden'}>${dlcListOf(sg.steamAppId)?.length ? dlcRowsHtml(dlcListOf(sg.steamAppId)) : ''}</section>
      <section class="section">
        <h2>Best price this year</h2>
        <div id="price-history">${fetchHistory ? '<p class="note">Loading price history…</p>' : historyChart(sg)}</div>
      </section>
      <p class="note">Prices via IsThereAnyDeal · ${updatedLabel()}</p>
    </div>`;
  $('#main').scrollTop = 0;
  tintFrom(shots[0] || sg.image, `price:${sg.id}`);
  if (!sg.dlc) askDlc(sg.steamAppId, () => {
    const box = $('#price-dlc'), list = dlcListOf(sg.steamAppId);
    if (!box || state.view.name !== 'price' || state.view.id !== sg.id || !list?.length) return;
    box.innerHTML = dlcRowsHtml(list);
    box.hidden = false;
  });
  if (fetchHistory) {
    // One request per game; opening the page again while it runs waits for the same one. A failed one is tried
    // again the next time the page opens.
    sg.historyLoad ||= host.priceHistory(sg.id).catch(() => null).then(h => { sg.historyLoad = null; if (h) sg.history = h; return h; });
    sg.historyLoad.then(h => {
      const box = $('#price-history');
      if (!box || state.view.name !== 'price' || state.view.id !== sg.id) return;
      box.innerHTML = h ? historyChart(sg) : '<p class="note">Couldn’t load the price history right now.</p>';
    });
  }
}

// The cheapest first-party price over the last year, as a step line.
function historyChart(sg) {
  let h = sg.history;
  const today = bestDeal(sg)?.price;
  // The line runs on to today, at today's price (the history only lists the days a price changed).
  if (h && h.length) { const last = h[h.length - 1]; h = [...h, [Math.max(Date.now() / 1000, last[0]), today ?? last[1]]]; }
  if (!h || h.length < 2 || (sg.history.length < 2 && h[0][1] === h[1][1])) {
    return `<p class="note">${host.inApp ? 'No price changes in the last year.'
      : 'Price history loads in the app.'}</p>`;
  }
  const t0 = h[0][0], t1 = h[h.length - 1][0], now = h[h.length - 1][1];
  const prices = h.map(p => p[1]), max = Math.max(...prices), min = Math.min(...prices);
  const W = 600, H = 120, pad = 8;
  const x = ts => ((ts - t0) / ((t1 - t0) || 1) * W).toFixed(1);
  const y = p => (pad + (max === min ? .5 : (max - p) / (max - min)) * (H - pad * 2)).toFixed(1);
  let d = `M0 ${y(h[0][1])}`;
  for (const [ts, p] of h.slice(1)) d += ` H${x(ts)} V${y(p)}`;
  const low = h.reduce((m, p) => p[1] < m[1] ? p : m);
  return `
    <div class="history">
      <div class="y"><span>${money(max)}</span><span>${money(min)}</span></div>
      <div class="plot" tabindex="0" data-h="${esc(JSON.stringify(h))}" data-max="${max}" data-min="${min}">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Best price since ${histDate(t0)}: between ${money(min)} and ${money(max)}">
          <path class="area" d="${d} V${H} H0 Z"/><path class="now" d="M0 ${y(now)} H${W}"/><path class="ln" d="${d}"/>
        </svg>
      </div>
      <div class="x"><span>${histDate(t0)}</span><span>Today · ${money(now)}</span></div>
    </div>
    <p class="note">Lowest: ${min === 0 && max > 0 ? 'free (a giveaway)' : money(min)} on ${histDate(low[0])} · Point at the line, or select it and press left and right, to see the price on any day.</p>`;
}
const histDate = ts => new Date(ts * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// Pointing at the price chart: a line, a dot and the price on that day, compared with today's.
// f is how far along the chart (0 to 1).
function histHover(plot, f) {
  const h = JSON.parse(plot.dataset.h), max = +plot.dataset.max, min = +plot.dataset.min;
  const r = plot.getBoundingClientRect();
  f = Math.min(1, Math.max(0, f));
  const t0 = h[0][0], t1 = h[h.length - 1][0], t = t0 + f * (t1 - t0);
  let i = 0;
  while (i + 1 < h.length && h[i + 1][0] <= t) i++;
  const p = h[i][1], now = h[h.length - 1][1], diff = p - now;
  const yf = (8 + (max === min ? .5 : (max - p) / (max - min)) * 104) / 120;
  if (!plot.querySelector('.hist-tip')) plot.insertAdjacentHTML('beforeend', '<i class="hist-guide"></i><i class="hist-dot"></i><div class="hist-tip" aria-hidden="true"></div>');
  const [guide, dot, tip] = plot.querySelectorAll('.hist-guide, .hist-dot, .hist-tip');
  plot.classList.add('hover');
  guide.style.left = dot.style.left = `${f * 100}%`;
  dot.style.top = `${yf * 100}%`;
  const cmp = Math.abs(diff) < 0.005 ? 'Same as today'
    : diff < 0 ? `${money(-diff)} cheaper than today` : `${money(diff)} more than today`;
  tip.innerHTML = `<b>${p === 0 ? 'Free' : money(p)}</b><span>${f > .995 ? 'Today' : histDate(t)}</span>${f > .995 ? '' : `<span class="${diff < -0.005 ? 'less' : ''}">${cmp}</span>`}`;
  tip.classList.toggle('below', yf < .5);  // keep it off the dot
  const half = tip.offsetWidth / 2;
  tip.style.left = `${Math.min(r.width - half, Math.max(half, f * r.width))}px`;
}
document.addEventListener('pointermove', e => {
  const plot = e.target.closest?.('.history .plot');
  if (plot) { const r = plot.getBoundingClientRect(); return histHover(plot, (e.clientX - r.left) / r.width); }
  if (!document.activeElement?.matches('.history .plot')) $('.history .plot.hover')?.classList.remove('hover');
});
// With a controller or the arrow keys: the chart is selectable, and left/right step from price change to price change.
function stepHistory(plot, dir) {
  const h = JSON.parse(plot.dataset.h), last = h.length - 1;
  let i = plot.dataset.i == null ? last : +plot.dataset.i;
  if (dir) {
    let j = i + dir;
    while (j > 0 && j < last && h[j][1] === h[i][1]) j += dir;  // same price again: not a change
    i = Math.max(0, Math.min(last, j));
  }
  plot.dataset.i = i;
  histHover(plot, i === last ? 1 : (h[i][0] - h[0][0]) / ((h[last][0] - h[0][0]) || 1) + 1e-9);
}
document.addEventListener('focusin', e => { if (e.target.matches?.('.history .plot')) { delete e.target.dataset.i; stepHistory(e.target, 0); } });
document.addEventListener('focusout', e => { if (e.target.matches?.('.history .plot')) e.target.classList.remove('hover'); });
document.addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.altKey || !e.target.matches?.('.history .plot')) return;  // Alt: back and forward
  e.preventDefault(); e.stopImmediatePropagation();
  stepHistory(e.target, e.key === 'ArrowLeft' ? -1 : 1);
}, true);

// A small price line for lists: same data as historyChart, no labels.
function sparkline(h) {
  if (!h || h.length < 2) return '';
  const W = 100, H = 24, t0 = h[0][0], t1 = h[h.length - 1][0];
  const prices = h.map(p => p[1]), max = Math.max(...prices), min = Math.min(...prices);
  const x = ts => ((ts - t0) / ((t1 - t0) || 1) * W).toFixed(1);
  const y = p => (2 + (max === min ? .5 : (max - p) / (max - min)) * (H - 4)).toFixed(1);
  let d = `M0 ${y(h[0][1])}`;
  for (const [ts, p] of h.slice(1)) d += ` H${x(ts)} V${y(p)}`;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
}

function wishlistIds() {
  const ids = store.wishlist.map(w => w.id).concat(prefs.wishlist);
  return [...new Set(ids)].filter(id => store.games[id] && !prefs.unwished.includes(id) && !ownsOf(store.games[id]).length);
}
function setWished(id, on) {
  const fromSteam = store.wishlist.some(w => w.id === id);
  if (on) {
    toggle('unwished', id, false);
    if (!fromSteam) toggle('wishlist', id, true);
    prefs.wishAdded[id] = Date.now();
    const sg = store.games[id];
    if (prefs.dealSeen && sg?.deals?.[0]?.cut > 0) prefs.dealSeen[id] = sg.deals[0].price;  // you've seen this sale
    if (sg && !sg.gone) (prefs.wishInfo ||= {})[id] = wishInfoOf(sg);
  } else {
    prefs.wishlist = prefs.wishlist.filter(x => x !== id);
    if (fromSteam) toggle('unwished', id, true);
  }
  savePrefs();
}
// Wishlist deals: a Windows notice when a wishlist game goes on sale or gets cheaper during a sale, once per
// price. prefs.dealSeen remembers the lowest sale price already told about; a sale that ends forgets it.
// The first check only takes note, so nobody gets a notice about every sale at once.
function checkDeals() {
  if (!host.inApp || !store) return;
  // Prices for another country now: what was already told about was in another currency. Start over, quietly.
  if (prefs.dealCountry && prefs.dealCountry !== store.country) delete prefs.dealSeen;
  prefs.dealCountry = store.country;
  const first = !prefs.dealSeen, seen = prefs.dealSeen ||= {}, found = [];
  for (const id of wishlistIds()) {
    const sg = store.games[id], d = sg.deals?.[0];  // every shop, not the Store's filter
    if (sg.gone && !d) continue;  // no price known right now
    if (!d || !(d.cut > 0)) { delete seen[id]; continue; }
    if ((seen[id] == null || d.price < seen[id] - 0.005) && !ownsOf(sg).length) found.push({ sg, d, low: isLow(sg, d) });
    seen[id] = Math.min(d.price, seen[id] ?? Infinity);
  }
  savePrefs();
  if (first || !found.length) return;
  found.sort((a, b) => b.low - a.low || b.d.cut - a.d.cut);
  const one = found[0], line = ({ sg, d, low }) => `${sg.title}: ${money(d.price)} (-${d.cut}%)${low ? ', lowest ever' : ''}`;
  host.dealAlert(
    found.length > 1 ? `${found.length} wishlist games got cheaper` : one.low ? `${one.sg.title}: lowest price ever` : `${one.sg.title} is on sale`,
    found.length > 1 ? found.slice(0, 3).map(line).join('\n') + (found.length > 3 ? `\nand ${found.length - 3} more` : '')
      : `${money(one.d.price)} at ${shopName(one.d.shop)} (-${one.d.cut}%)${one.low || !one.sg.historyLow ? '' : `. Lowest ever: ${money(one.sg.historyLow.price)}`}`);
}
// Clicking a deal notice: Junction opens on the Wishlist.
window.junctionGoto = name => go({ name });
const WISH_SORTS = { cut: 'Biggest discount', low: 'Closest to lowest ever', price: 'Lowest price', added: 'Recently added', name: 'Name' };
function renderWishlist() {
  const items = wishlistIds().map(id => store.games[id]);
  const gap = sg => { const d = bestDeal(sg); return d && sg.historyLow ? d.price - sg.historyLow.price : 9e9; };
  const by = {
    cut: (a, b) => (bestDeal(b)?.cut || 0) - (bestDeal(a)?.cut || 0),
    low: (a, b) => gap(a) - gap(b),
    price: (a, b) => (bestDeal(a)?.price ?? 9e9) - (bestDeal(b)?.price ?? 9e9),
    added: (a, b) => (prefs.wishAdded[b.id] || 0) - (prefs.wishAdded[a.id] || 0),
    name: () => 0,
  };
  items.sort((a, b) => by[prefs.wishSort](a, b) || a.title.localeCompare(b.title));
  const sale = items.filter(sg => bestDeal(sg)?.cut > 0);
  const atLow = items.filter(sg => isLow(sg, bestDeal(sg))).length;
  $('#main').innerHTML = `
    <div class="home wish-front no-intro">
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      <section class="focus" id="focus" aria-live="polite">${items.length ? '' : `
        <h1>Your wishlist is empty</h1>
        <p>Star games in the Store and they show up here, with the best price across every store.</p>
        <div class="btns"><button class="pill primary" data-nav="store">Browse the store</button></div>`}</section>
      ${items.length ? `<div class="rows">
        ${sale.length ? `<section class="hrow" aria-label="On sale now"><h2>On sale now${atLow ? ` <i>${atLow} at their lowest ever</i>` : ''}</h2>
          <div class="tiles">${sale.map(storeTile).join('')}</div></section>` : ''}
        <section class="hrow" aria-label="Your wishlist">
          <h2>Your wishlist ${items.length > 1 ? `<span class="row-sort">${popPick('wsort', `Sort: ${WISH_SORTS[prefs.wishSort]}`, Object.entries(WISH_SORTS), prefs.wishSort)}</span>` : ''}</h2>
          <div class="tiles">${items.map(storeTile).join('')}</div>
        </section>
        <p class="note wish-note">${wishNote()}</p>
      </div>` : ''}
    </div>`;
  const first = (state.sfocus && items.find(sg => sg.id === state.sfocus)) || sale[0] || items[0];
  if (first) setStoreFocus(first.id);
  else setBackdrop('', false);
  holdStorePanel();
}

// Where the wishlist lives, said once on its page: starring in Junction never changes Steam.
const wishNote = () => `Games you star in Junction are kept on this PC; they don’t go on your Steam wishlist. Your Steam wishlist shows here too, when it’s public. A game leaves the wishlist once it’s in your library.${host.inApp ? ' Junction tells you when a game here goes on sale or gets cheaper. Turn that off under your picture → Preferences.' : ''}`;

