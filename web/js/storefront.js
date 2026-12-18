// ---------- the Store's front page: a featured banner, then rows picked for you and rows for everyone ----------

// ---------- what you like ----------
// Genres that are a kind of game (not "Singleplayer" or "Great Soundtrack"): only these get a row of their own.
const KINDS = new Set(['RPG', 'Action RPG', 'JRPG', 'CRPG', 'Tactical RPG', 'Party-Based RPG', 'Souls-like', 'Roguelike', 'Roguelite', 'Action Roguelike',
  'FPS', 'Third-Person Shooter', 'Looter Shooter', 'Hero Shooter', 'Extraction Shooter', 'Boomer Shooter', 'Battle Royale', 'Shooter',
  'Survival', 'Open World Survival Craft', 'Survival Horror', 'Horror', 'Psychological Horror', 'Racing', 'Driving', 'Sports', 'Football (Soccer)',
  'Simulation', 'Life Sim', 'Farming Sim', 'Job Simulator', 'Space Sim', 'Flight', 'Trains', 'Management', 'City Builder', 'Colony Sim', 'Base Building', 'Automation',
  'Strategy', 'RTS', 'Grand Strategy', '4X', 'Turn-Based Strategy', 'Turn-Based Tactics', 'Tower Defense', 'Wargame', 'MOBA', 'MMORPG',
  'Card Game', 'Deckbuilding', 'Puzzle', 'Platformer', '3D Platformer', 'Metroidvania', 'Fighting', 'Hack and Slash', "Beat 'em up", 'Stealth',
  'Action-Adventure', 'Open World', 'Sandbox', 'Point & Click', 'Visual Novel', 'Walking Simulator', 'Detective', 'Story Rich', 'Rhythm', 'Party Game', 'Co-op']);
const KIND_NAMES = { RPG: 'RPGs', 'Action RPG': 'Action RPGs', JRPG: 'JRPGs', CRPG: 'CRPGs', 'Tactical RPG': 'Tactical RPGs', 'Party-Based RPG': 'Party-based RPGs',
  MMORPG: 'MMORPGs', MOBA: 'MOBAs', FPS: 'First-person shooters', Shooter: 'Shooters', 'Third-Person Shooter': 'Third-person shooters', 'Looter Shooter': 'Looter shooters',
  'Hero Shooter': 'Hero shooters', Platformer: 'Platformers', '3D Platformer': '3D platformers', 'Card Game': 'Card games', 'Party Game': 'Party games',
  'Open World Survival Craft': 'Survival crafting games', 'Football (Soccer)': 'Football games', 'Visual Novel': 'Visual novels', 'City Builder': 'City builders',
  Roguelike: 'Roguelikes', Roguelite: 'Roguelites', 'Action Roguelike': 'Action roguelikes', Metroidvania: 'Metroidvanias', 'Job Simulator': 'Job simulators' };
const kindName = tag => KIND_NAMES[tag] || `${tag} games`;
// How rare each genre is in the Store: sharing "Souls-like" says much more about two games than sharing "Action".
const genreSpace = memo(() => [store], () => {
  const seen = {}, games = catalogGames();
  for (const sg of games) for (const t of sg.tags || []) seen[t] = (seen[t] || 0) + 1;
  return { weight: t => Math.log(1 + games.length / ((seen[t] || 0) + 1)), vectors: new WeakMap() };
});
// A game's genres as weights (the first ones count most), so two games can be compared.
function genresOf(tags) {
  const space = genreSpace();
  let v = space.vectors.get(tags);
  if (!v) {
    v = new Map(tags.slice(0, 8).map((t, i) => [t, space.weight(t) / Math.sqrt(i + 1)]));
    const size = Math.hypot(...v.values()) || 1;
    for (const [t, w] of v) v.set(t, w / size);
    space.vectors.set(tags, v);
  }
  return v;
}
// 0 (nothing in common) to 1 (the same genres).
function alike(a, b) {
  if (!a?.length || !b?.length) return 0;
  const x = genresOf(a), y = genresOf(b);
  let sum = 0;
  for (const [t, w] of x) sum += w * (y.get(t) || 0);
  return sum;
}
const turnedDown = () => new Set((prefs.notInterested || []).map(x => x.id));
const isSoon = sg => !!(sg.soon && sg.released && new Date(sg.released) > Date.now());
const releasedText = sg => (sg.released ? `${isSoon(sg) ? 'Comes out ' : ''}${releasedLabel(sg.released)}` : null);
// Good reviews count, and so does (a little) how many people play it. Few reviews: unknown, so in the middle.
const quality = sg => {
  const n = sg.scoreCount || 0, liked = sg.score != null && n > 300 ? sg.score / 100 : .6;
  return liked ** 1.5 * (.65 + Math.min(.35, Math.log10(n + 1) / 17));
};
// The games you play, with how much each says about your taste: hours, and more so when you played lately.
const DAY_MS = 864e5;
function yourGames() {
  const now = Date.now();
  return titles.filter(t => t.playtimeMinutes >= 60 && !isHidden(t) && t.tags?.length > 2).map(t => {
    const days = t.lastPlayed ? (now - t.lastPlayed * 1000) / DAY_MS : 9e9;
    return { t, days, weight: Math.sqrt(t.playtimeMinutes) * (days < 45 ? 2 : days < 180 ? 1.4 : 1) };
  }).sort((a, b) => b.weight - a.weight).slice(0, 80);
}
// Everything the rows need, worked out once per drawing. left() are the Store games to recommend: not yours, not on
// your wishlist, not turned down, for sale, and not one already shown higher up (take() marks those).
function tasteNow() {
  const played = yourGames(), taste = new Map(), kinds = new Map();
  for (const { t, weight } of played) {
    for (const [g, w] of genresOf(t.tags)) taste.set(g, (taste.get(g) || 0) + w * weight);
    t.tags.slice(0, 8).forEach((g, i) => { if (KINDS.has(g)) kinds.set(g, (kinds.get(g) || 0) + weight / Math.sqrt(i + 1)); });
  }
  const size = Math.hypot(...taste.values()) || 1;
  const no = turnedDown(), wished = new Set(wishlistIds()), editions = new Set(titles.map(t => editionBase(t.name)));
  const pool = catalogGames().filter(sg => !no.has(sg.id) && !wished.has(sg.id) && (sg.tags || []).length > 2 && bestDeal(sg) && !sg.dlc && !isSoon(sg)
    && !ownsOf(sg).length && !editions.has(editionBase(sg.title)) && !(sg.score < 60 && sg.scoreCount > 100));
  const fits = new Map(pool.map(sg => {
    let sum = 0;
    for (const [g, w] of genresOf(sg.tags)) sum += w * (taste.get(g) || 0) / size;
    return [sg.id, sum];
  }));
  const top = Math.max(.01, ...fits.values()), used = new Set();
  const fit = sg => (fits.get(sg.id) || 0) / top;
  // An older part of a series you have the newer one of (F1 22 when you play F1 25) is worth less to you.
  const newest = {};
  for (const t of titles) if (t.released && t.playtimeMinutes) { const k = seriesKey(t.name); if (!(newest[k] > t.released)) newest[k] = t.released; }
  const older = sg => !!sg.released && newest[seriesKey(sg.title)] > sg.released;
  return {
    played, kinds, no, fit, older,
    rating: sg => (.12 + fit(sg)) * quality(sg) * (older(sg) ? .6 : 1),
    left: () => pool.filter(sg => !used.has(sg.id)),
    isUsed: sg => used.has(sg.id),
    take(list) { for (const sg of list) used.add(sg.id); return list; },
  };
}
// The first `n` of a list, but no more than `per` from the same series (four Yakuza games in a row isn't a choice).
function varied(list, n, per = 1) {
  const seen = {}, out = [];
  for (const sg of list) {
    const k = seriesKey(sg.title) || sg.id;
    if ((seen[k] = (seen[k] || 0) + 1) > per) continue;
    out.push(sg);
    if (out.length === n) break;
  }
  return out;
}
const bestBy = (list, score) => list.map(sg => [score(sg), sg]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
// The game you play that's most like this one, if any is like it at all.
function closestPlayed(sg, played) {
  let top = null, most = .34;
  for (const p of played) {
    const v = alike(p.t.tags, sg.tags) * (1 + Math.min(.25, p.weight / 1000));
    if (v > most) { most = v; top = p.t; }
  }
  return top;
}

// ---------- the sections ----------
// `rows(s)` gives a section's rows: {title, note, games, tile (what to say under a game), all (what "See all" opens),
// count, min (fewer games than this: no row)}. `s` is tasteNow().
const FEATURED = 8, ROW_MIN = 4;
const reviewsNote = sg => (sg.score != null && sg.scoreCount > 0 ? `${sg.score}% positive` : '');
const SECTIONS = [
  { id: 'featured', name: 'Featured for you', about: 'The big banner at the top.', pinned: true },
  { id: 'wishlist', name: 'On sale from your wishlist', rows: s => {
    const sale = bestBy(wishlistIds().map(id => store.games[id]).filter(sg => sg && bestDeal(sg)?.cut > 0), sg => bestDeal(sg).cut);
    return [{ title: 'On sale from your wishlist', games: s.take(sale).slice(0, ROW_MAX), wishlist: true, min: 1, tile: sg => (isLow(sg, bestDeal(sg)) ? 'Lowest price ever' : reviewsNote(sg)) }];
  } },
  { id: 'offers', name: 'Special offers', about: 'Big discounts, the games you may like first.', rows: s => {
    const deals = s.left().filter(sg => bestDeal(sg).cut >= 30);
    return [{ title: 'Special offers', games: s.take(varied(bestBy(deals, sg => s.rating(sg) * (.4 + bestDeal(sg).cut / 100)), 12)), offer: true, all: 'sale',
      count: catalogGames().filter(sg => bestDeal(sg)?.cut > 0 && !hideOwned(sg)).length, tile: sg => (isLow(sg, bestDeal(sg)) ? 'Lowest price ever' : reviewsNote(sg)) }];
  } },
  { id: 'free', name: 'Free to keep', about: 'Games the stores give away right now.' },
  { id: 'because', name: 'Because you played…', about: 'Games like the ones you played lately and play most.', rows: becauseRows },
  { id: 'friends', name: 'Friends play these', about: 'Games your Steam friends have and you don’t.', rows: s => {
    const have = sg => friendsOwning(sg.steamAppId).length;
    const games = varied(bestBy(s.left().filter(have), sg => have(sg) * (.5 + s.fit(sg)) * quality(sg)), ROW_MAX);
    return [{ title: 'Friends play these', games: s.take(games), tile: sg => {
      const who = friendsOwning(sg.steamAppId), on = friendsIn(sg.steamAppId);
      return on.length ? `${on[0].name} is playing now` : who.length === 1 ? `${who[0].name} has this` : `${who.length} friends have this`;
    } }];
  } },
  { id: 'prices', name: 'Shop by price' },
  { id: 'genres', name: 'Your favourite genres', about: 'A row for each kind of game you play most.', rows: genreRows },
  { id: 'gems', name: 'Hidden gems', about: 'Lesser-known games with very good reviews that fit what you play.', rows: s => {
    const gems = s.left().filter(sg => sg.score >= 90 && sg.scoreCount >= 200 && sg.scoreCount <= 25000 && s.fit(sg) > .2);
    return [{ title: 'Hidden gems', note: 'Less known, very good reviews', games: s.take(varied(bestBy(gems, sg => s.fit(sg) * (sg.score / 100) ** 3), ROW_MAX)), tile: reviewsNote }];
  } },
  { id: 'popular', name: 'Popular right now', rows: s => {
    const all = catalogGames().filter(sg => bestDeal(sg) && !hideOwned(sg) && !s.no.has(sg.id));
    return [{ title: 'Popular right now', games: s.take(bestBy(all.filter(sg => sg.rank && !s.isUsed(sg) && !isSoon(sg)), sg => -sg.rank).slice(0, ROW_MAX)),
      all: 'popular', count: all.length, tile: reviewsNote }];
  } },
  { id: 'sellers', name: 'Top sellers on Steam', about: 'Shows when Steam’s list has enough games on it.', rows: s => [{ title: 'Top sellers on Steam', min: 6, tile: reviewsNote,
    games: s.take(store.topSellers.map(id => store.games[id]).filter(sg => sg && bestDeal(sg) && !hideOwned(sg) && !s.no.has(sg.id)).slice(0, ROW_MAX)) }] },
  { id: 'new', name: 'New releases', about: 'From the last six months.', rows: s => {
    const fresh = bestBy(catalogGames().filter(sg => isNew(sg) && bestDeal(sg) && !hideOwned(sg) && !s.no.has(sg.id)), sg => +new Date(sg.released));
    return [{ title: 'New releases', note: 'Last six months', games: s.take(fresh.filter(sg => !s.isUsed(sg)).slice(0, ROW_MAX)), all: 'new', count: fresh.length,
      tile: sg => releasedLabel(sg.released) }];
  } },
  { id: 'soon', name: 'Coming soon', about: 'The games people look forward to most, with their dates.', rows: s => [{ title: 'Coming soon', note: 'The most wanted games with a release date', soon: true,
    games: (store.upcoming || []).map(id => store.games[id]).filter(sg => sg && isSoon(sg) && !s.no.has(sg.id) && !ownsOf(sg).length)
      .sort((a, b) => new Date(a.released) - new Date(b.released)), tile: sg => (sg.tags || []).slice(0, 2).join(' · ') }] },
  { id: 'tags', name: 'Browse by genre' },
];
const sectionById = id => SECTIONS.find(s => s.id === id);
// Your sections, in your order, plus any that are new since you changed them (where they are in the list).
function storeLayout() {
  const out = (prefs.storeSections || []).filter(s => sectionById(s.id)).map(s => ({ ...s }));
  SECTIONS.forEach((c, i) => {
    if (out.some(s => s.id === c.id)) return;
    const after = SECTIONS.slice(0, i).reverse().find(p => out.some(s => s.id === p.id));
    out.splice(after ? out.findIndex(s => s.id === after.id) + 1 : 0, 0, { id: c.id, on: true });
  });
  return out;
}
// Up to three games to start from: the one you played last, the one you play most, and another one you play a lot.
// That last one changes every day, so there's something else to look at tomorrow.
function becauseRows(s) {
  const recent = s.played.filter(p => p.days < 60 && p.t.playtimeMinutes >= 120).sort((a, b) => a.days - b.days);
  const most = s.played.filter(p => p.t.playtimeMinutes >= 300), rest = most.slice(1), day = Math.floor(Date.now() / DAY_MS);
  const turn = rest.map((_, i) => rest[(i + day) % rest.length]);
  const seeds = [], rows = [];
  for (const { t } of [...recent.slice(0, 1), ...most.slice(0, 1), ...turn, ...recent]) {
    if (rows.length === 3) break;
    if (seeds.some(x => x === t || seriesKey(x.name) === seriesKey(t.name) || alike(x.tags, t.tags) > .7)) continue;
    const like = s.left().map(sg => [alike(t.tags, sg.tags), sg]).filter(([v, sg]) => v > .3 && !s.older(sg));
    const games = varied(like.sort((a, b) => b[0] * quality(b[1]) - a[0] * quality(a[1])).map(x => x[1]), ROW_MAX, 2);
    if (games.length < 6) continue;
    seeds.push(t);
    rows.push({ title: `Because you played ${t.name}`, games: s.take(games), tile: reviewsNote });
  }
  return rows;
}
function genreRows(s) {
  const rows = [], shown = [], say = ([g, w]) => w * genreSpace().weight(g);
  for (const [g] of [...s.kinds].sort((a, b) => say(b) - say(a))) {
    if (rows.length === 3) break;
    const all = catalogGames().filter(sg => (sg.tags || []).includes(g) && bestDeal(sg) && !hideOwned(sg));
    // Nearly the same games as a row above (Racing and Driving): skip it.
    if (shown.some(ids => all.filter(sg => ids.has(sg.id)).length > .5 * Math.min(all.length, ids.size))) continue;
    const games = varied(bestBy(s.left().filter(sg => sg.tags.slice(0, 5).includes(g)), s.rating), ROW_MAX, 2);
    if (games.length < 6) continue;
    shown.push(new Set(all.map(sg => sg.id)));
    rows.push({ title: `${kindName(g)} for you`, games: s.take(games), all: `genre:${g}`, count: all.length, tile: reviewsNote });
  }
  return rows;
}
// The banner's games: the best matches, spread over the kinds of game you play instead of eight of one kind.
function featuredGames(s) {
  let left = bestBy(s.left().filter(sg => sg.image && sg.score >= 75 && sg.scoreCount >= 500 && !s.older(sg)), s.rating).slice(0, 60);
  const out = [];
  while (out.length < FEATURED && left.length) {
    const next = bestBy(left, sg => s.rating(sg) * (1 - .75 * Math.max(0, ...out.map(x => alike(x.tags, sg.tags)))))[0];
    out.push(next);
    left = left.filter(sg => sg !== next && seriesKey(sg.title) !== seriesKey(next.title));
  }
  return s.take(out).map(sg => ({ id: sg.id, like: closestPlayed(sg, s.played)?.name || '' }));
}

// ---------- drawing it ----------
let featured = [];
function frontTile(sg, r) {
  const d = bestDeal(sg), under = r.tile?.(sg) || '', now = d && (d.price === 0 ? 'Free' : money(d.price));
  const price = d ? `${d.cut > 0 ? `<i>-${d.cut}%</i>` : ''}${d.cut > 0 && r.offer ? `<s>${money(d.regular)}</s>` : ''}${now}` : '';
  const date = r.soon && new Date(sg.released).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `
    <button class="tile land${r.offer ? ' offer' : ''}${ownsOf(sg).length ? ' owned' : ''}" data-price="${esc(sg.id)}" data-sfocus="${esc(sg.id)}"
            aria-label="${esc([sg.title, r.soon && releasedText(sg), now, under].filter(Boolean).join(', '))}">
      <span class="art">${storeImg(sg)}${date ? `<span class="tag date">${esc(date)}</span>` : ''}${price ? `<span class="tag">${price}</span>` : ''}</span>
      <span class="cap">${esc(sg.title)}</span>${under ? `<span class="sub">${esc(under)}</span>` : ''}
    </button>`;
}
function priceTiles(s) {
  let from = 0;  // each shows games from its own price range
  return priceSteps().slice(0, 3).map(v => {
    const games = catalogGames().filter(sg => bestDeal(sg)?.price <= v && !hideOwned(sg));
    const pics = bestBy(games.filter(sg => sg.image && bestDeal(sg).price > from && !s.no.has(sg.id)), s.rating).slice(0, 3);
    from = v;
    const label = `Under ${money(v, store.currency, true)}`;
    return games.length ? `<button class="tile price-tile" data-browse="under:${v}" aria-label="${esc(`${label}: ${games.length} games`)}">
      <span class="art"><span class="pics">${pics.map(storeImg).join('')}</span><b>${esc(label)}</b><small>${games.length} games</small></span></button>` : '';
  }).join('');
}
function featHtml() {
  const i = Math.min(state.sfFeat || 0, featured.length - 1), f = featured[i], sg = store.games[f?.id];
  if (!sg) return '';
  const d = bestDeal(sg), n = featured.length, step = by => (i + by + n) % n;
  const meta = [reviewsNote(sg), releasedText(sg), d && isLow(sg, d) ? 'Lowest price ever' : ''].filter(Boolean).join(' · ');
  return `
      <div class="cl-feat-card" data-sfocus="${esc(sg.id)}">
        <button class="cl-feat-art" data-price="${esc(sg.id)}" aria-label="${esc(sg.title)}"><span class="sf-stage">${stageImg(sg)}</span></button>
        <div class="cl-feat-side">
          <span class="cc-label">${f.like ? 'Featured for you' : 'Featured'}</span>
          <h2>${esc(sg.title)}</h2>
          ${f.like ? `<p class="sf-why">Because you play ${esc(f.like)}</p>` : ''}
          <p class="cl-feat-meta">${esc(meta)}</p>
          <p class="sf-tags">${(sg.tags || []).slice(0, 4).map(t => `<span>${esc(t)}</span>`).join('')}</p>
          ${friendsLine(sg.steamAppId)}
          <div class="sf-shots" aria-hidden="true">${moreShots(sg)}</div>
          ${d ? `<p class="sf-price">${d.cut > 0 ? `<i>-${d.cut}%</i><s>${money(d.regular)}</s>` : ''}<b>${d.price === 0 ? 'Free' : money(d.price)}</b><span>at ${esc(shopName(d.shop))}</span></p>` : ''}
          <div class="cc-btns">
            <button class="pill primary" data-price="${esc(sg.id)}">${ICON.tag}<span>See the game</span></button>
            ${wishBtn(sg.id, `data-sfwish="${esc(sg.id)}"`)}
          </div>
        </div>
      </div>
      ${n > 1 ? `
      <button class="cl-feat-arrow prev" data-sf-feat="${step(-1)}" aria-label="Previous game"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <button class="cl-feat-arrow next" data-sf-feat="${step(1)}" aria-label="Next game"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <div class="cl-dots">${featured.map((g, k) => `<button data-sf-feat="${k}" aria-label="${esc(store.games[g.id]?.title)}"${k === i ? ' aria-current="true"' : ''}></button>`).join('')}</div>` : ''}`;
}
// A screenshot fills the banner sharply; until it's here, the small store picture stands in.
const stageImg = sg => (sg.screenshots?.[0] ? `<img src="${esc(sg.screenshots[0])}" alt="">` : sg.image ? `<img src="${esc(sg.image)}" alt="">` : '');
// Two more screenshots, small, in the room next to the banner's picture.
const moreShots = sg => (sg.screenshots || []).slice(1, 3).map(s => `<img src="${esc(s.replace(/\.jpg/, '.600x338.jpg'))}" alt="">`).join('');
// Screenshots come with the prices for the most popular games only; Steam has the others'. True when there are new ones.
async function loadShots(sg) {
  if (sg.screenshots?.length || !sg.steamAppId || !host.inApp) return false;
  const m = await mediaFor(String(sg.steamAppId));
  if (!m?.screenshots?.length || sg.screenshots?.length) return false;
  sg.screenshots = m.screenshots;
  return true;
}
function sharpenFeature() {
  const i = state.sfFeat || 0, sg = store.games[featured[i]?.id];
  if (!sg) return;
  setBackdrop(sg.image || sg.screenshots?.[0] || '', true);
  loadShots(sg).then(got => {
    const stage = $('#sf-feat .sf-stage');
    if (!got || !stage || store.games[featured[state.sfFeat || 0]?.id] !== sg) return;
    $('#sf-feat .sf-shots').innerHTML = moreShots(sg);
    const img = new Image();
    img.alt = '';
    img.className = 'late';
    img.onload = () => {
      if (!stage.isConnected) return;
      const under = stage.querySelector('img');
      under ? under.after(img) : stage.prepend(img);
      requestAnimationFrame(() => img.classList.add('in'));
    };
    img.src = sg.screenshots[0];
  });
  // The next one is ready when it's its turn.
  const next = store.games[featured[(i + 1) % featured.length]?.id];
  if (next && next !== sg) loadShots(next).then(() => { if (next.screenshots?.[0]) new Image().src = next.screenshots[0]; });
}
// The banner's arrows and dots, and its own turning: only the banner is drawn again, so the page stays where it is.
function showFeature(i) {
  const box = $('#sf-feat');
  if (!box || !featured.length) return;
  state.sfFeat = (i + featured.length) % featured.length;
  const a = document.activeElement, had = a?.closest('#sf-feat') === box;
  const keep = !had ? null : a.matches('.prev') ? '.prev' : a.matches('.next') ? '.next' : a.matches('.cl-dots button') ? '.cl-dots [aria-current]' : '.cl-feat-art';
  queueTrailer(null);
  box.innerHTML = featHtml();
  if (keep) box.querySelector(keep)?.focus({ preventScroll: true });
  sharpenFeature();
}
// It turns by itself while nobody is on it, and only while it can be seen.
const FEATURE_TURN = 9000;
setInterval(() => {
  const box = $('#sf-feat');
  if (!box || state.view.name !== 'store' || featured.length < 2 || lessMotion() || document.hidden || !document.hasFocus()) return;
  if (box.matches(':hover') || box.contains(document.activeElement) || box.getBoundingClientRect().bottom < 120 || $('#ctx') || $('#layer .scrim')) return;
  showFeature((state.sfFeat || 0) + 1);
}, FEATURE_TURN);

// Drawn again (a refresh, back from a game, a section turned off), every row stays where it was scrolled to.
const strips = {};
function keepStrips() {
  for (const el of document.querySelectorAll('.store-front .hrow[data-sec] .tiles')) strips[el.parentNode.dataset.sec] = el.scrollLeft;
}
function renderFront() {
  keepStrips();
  const s = tasteNow(), shown = storeLayout().filter(x => x.on), was = featured[state.sfFeat || 0]?.id;
  featured = shown.some(x => x.id === 'featured') ? featuredGames(s) : [];
  state.sfFeat = Math.max(0, featured.findIndex(f => f.id === was));
  const row = (key, title, note, inner) => `
        <section class="hrow" data-sec="${esc(key)}" aria-label="${esc(title)}">
          <h2>${esc(title)}${note ? ` <i>${esc(note)}</i>` : ''}</h2>
          ${inner}
        </section>`;
  const allTile = r => (r.wishlist ? `<button class="tile all land" data-nav="wishlist" aria-label="Open your wishlist"><span class="art"><b>${wishlistIds().length}</b>Wishlist</span></button>`
    : r.all ? browseTile(r.count || 'All', r.all) : '');
  const html = shown.map(({ id }) => {
    const c = sectionById(id);
    if (id === 'prices') { const t = priceTiles(s); return t && row(id, c.name, '', `<div class="tiles">${t}</div>`); }
    if (id === 'free') return store.free.length ? row(id, c.name, 'Claim it in the store and it’s yours', `<div class="tiles">${store.free.map(freeTile).join('')}</div>`) : '';
    if (id === 'tags') return row(id, c.name, '', `<div class="chips">${topTags(24).map(([t]) => `<button class="line-chip genre" data-browse="genre:${esc(t)}"><i></i>${esc(t)}</button>`).join('')}</div>`);
    return (c.rows?.(s) || []).filter(r => r.games.length >= (r.min || ROW_MIN))
      .map((r, k) => row(k ? `${id}${k}` : id, r.title, r.note, `<div class="tiles">${r.games.map(sg => frontTile(sg, r)).join('')}${allTile(r)}</div>`)).join('');
  }).join('');
  $('#main').innerHTML = `
    <div class="home store-front no-intro">
      <div class="backdrop" id="backdrop" aria-hidden="true"><div class="shade"></div></div>
      <div class="sf-top">
        <div class="store-tools">
          <label class="lsearch">${ICON.search}
            <input id="store-search" type="search" placeholder="Search every store" autocomplete="off" aria-label="Search every store for a game"></label>
          <button class="pill" data-store-tab="browse">Browse all</button>
          <button class="pill" id="edit-store">Choose sections</button>
          <label class="check"><input type="checkbox" id="show-owned" ${prefs.showOwned ? 'checked' : ''}> Show games I own</label>
          <span class="note">${pricesNote()} · ${updatedLabel()}</span>
        </div>
        ${featured.length ? `<section class="cl-feat sf-feat" id="sf-feat" aria-label="Featured">${featHtml()}</section>` : ''}
      </div>
      ${html ? `<div class="rows">${html}</div>` : featured.length ? '' : `<div class="sf-empty">${emptyState(ICON.tag, 'Every section is off', 'Turn some on under Choose sections, or look through everything under Browse all.')}</div>`}
    </div>`;
  for (const el of document.querySelectorAll('.store-front .hrow[data-sec] .tiles')) el.scrollLeft = strips[el.parentNode.dataset.sec] || 0;
  $('#edit-store').onclick = () => storeSectionsDialog();
  sharpenFeature();
}
function redrawStoreFront() {
  if (state.view.name !== 'store' || !store) return;
  const y = $('#main').scrollTop;
  renderFront();
  $('#main').scrollTop = y;
}

// ---------- "Not interested", and the menu on a Store game ----------
// `el` is what the menu was opened on.
function setInterested(sg, yes, el) {
  prefs.notInterested = (prefs.notInterested || []).filter(x => x.id !== sg.id);
  if (!yes) prefs.notInterested.push({ id: sg.id, title: sg.title });
  savePrefs();
  // The selection goes to the game that takes its place in the row, or to the banner's new one.
  const tile = el?.closest('.store-front .tile'), sec = tile?.closest('[data-sec]')?.dataset.sec, at = tile ? [...tile.parentNode.children].indexOf(tile) : -1;
  if (state.view.name === 'store') {
    redrawStoreFront();
    setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const row = sec && document.querySelector(`.store-front [data-sec="${CSS.escape(sec)}"] .tiles`);
      (row?.children[Math.min(at, row.children.length - 1)] || $('#sf-feat .cl-feat-art'))?.focus({ preventScroll: true });
    }, 0);
  } else if (['price', 'home'].includes(state.view.name)) {
    const y = scroller(state.view.name).scrollTop;
    render().then(() => { scroller(state.view.name).scrollTop = y; });
  }
  toast(yes ? `Junction can recommend ${sg.title} again.` : `Junction won’t recommend ${sg.title} anymore. You can undo it in the Store, under Choose sections.`);
}
function wishToggle(sg) {
  const on = !isWished(sg.id);
  setWished(sg.id, on);
  if (state.view.name === 'price') renderPrice(store.games[state.view.id]);
  else if (state.view.name === 'store') showFeature(state.sfFeat || 0);
  else if (['wishlist', 'browse'].includes(state.view.name)) redrawWhenFree($('#main').scrollTop);
  toast(on ? `Added ${sg.title} to your wishlist.` : `Removed ${sg.title} from your wishlist.`);
}
function storeMenu(sg, x, y, el) {
  const mine = libraryTitleFor(sg), no = turnedDown().has(sg.id), genre = (sg.tags || []).find(t => KINDS.has(t));
  popMenu(sg.title, [
    ['Compare prices', () => go({ name: 'price', id: sg.id, from: state.view.name === 'browse' ? 'browse' : sectionOf(state.view) }), 'strong'],
    ...(mine ? [['In your library', () => open(mine.id)]] : ownsOf(sg).length ? [] : [[isWished(sg.id) ? 'Remove from wishlist' : 'Add to wishlist', () => wishToggle(sg)]]),
    ...(genre ? [[`More ${kindName(genre)}`, () => presetBrowse(`genre:${genre}`)]] : []),
    ...(ownsOf(sg).length || sg.dlc ? [] : [[no ? 'Recommend this again' : 'Not interested', () => setInterested(sg, no, el)]]),
  ], x, y);
}

// ---------- Choose sections ----------
function storeSectionsDialog(focusSel) {
  const n = (prefs.notInterested || []).length;
  arrangeDialog({
    title: 'Choose sections', hint: 'Choose what the Store’s front page shows, in your order. A section without games stays hidden.',
    layout: storeLayout, item: sectionById, save: l => { prefs.storeSections = l; savePrefs(); redrawStoreFront(); },
    reset: () => { prefs.storeSections = null; savePrefs(); redrawStoreFront(); toast('The Store shows the sections it started with again.'); },
    extra: n ? { label: `Not interested · ${n}`, run: notInterestedDialog } : null,
    again: storeSectionsDialog,
  }, focusSel);
}
function notInterestedDialog() {
  const list = prefs.notInterested || [];
  if (!list.length) return storeSectionsDialog();
  $('#layer').innerHTML = `
    <div class="scrim" id="scrim">
      <div class="dialog edit-stats" role="dialog" aria-modal="true" aria-labelledby="ni-title">
        <h2 id="ni-title">Not interested</h2>
        <p class="hint">Junction leaves these games out of its recommendations. Browse and search still find them.</p>
        <ul class="es-list">${list.slice().reverse().map(x => `<li><b class="ni-name">${esc(x.title)}</b><span></span><button class="pill small" data-again="${esc(x.id)}" aria-label="Recommend ${esc(x.title)} again">Recommend again</button></li>`).join('')}</ul>
        <div class="row-btns"><button class="btn" id="ni-back">Back</button><button class="btn primary" id="ni-done">Done</button></div>
      </div>
    </div>`;
  closeOnScrim();
  const box = $('.edit-stats');
  $('#ni-done').onclick = () => closeLayer();
  $('#ni-back').onclick = () => storeSectionsDialog();
  box.onkeydown = e => {
    const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
    if (dir) { e.preventDefault(); moveWithin(box, dir); }
  };
  box.onclick = e => {
    const b = e.target.closest('[data-again]');
    if (!b) return;
    prefs.notInterested = list.filter(x => x.id !== b.dataset.again);
    savePrefs(); redrawStoreFront();
    notInterestedDialog();
  };
  box.querySelector('.es-list button').focus();
}

// ---------- More like this, on a Store game's page ----------
function moreLike(sg) {
  if (!sg.tags?.length || sg.dlc) return [];
  const no = turnedDown(), base = editionBase(sg.title);
  const like = catalogGames().filter(x => x.id !== sg.id && !no.has(x.id) && bestDeal(x) && !hideOwned(x) && !isSoon(x) && editionBase(x.title) !== base)
    .map(x => [alike(sg.tags, x.tags), x]).filter(([v]) => v > .25);
  return varied(like.sort((a, b) => b[0] * quality(b[1]) - a[0] * quality(a[1])).map(x => x[1]), 12, 2);
}
function moreLikeHtml(sg) {
  const games = moreLike(sg);
  return games.length < 3 ? '' : `
      <section class="section hrow more-like"><h2>More like this</h2><div class="tiles">${games.map(x => frontTile(x, { tile: reviewsNote })).join('')}</div></section>`;
}
