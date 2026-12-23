// ---------- host: the same page runs as an artifact (snapshot data) and inside the desktop app ----------
// Errors on the page go to Junction's log, so a problem report includes them. This is the first file the page
// loads, so an error in any later one is caught too; ones from before the app is connected wait for it.
const pageErrors = [];
function logPageError(message) {
  if (host.inApp) host.logError(message);
  else if (pageErrors.length < 20) pageErrors.push(message);
}
addEventListener('error', e => {
  if (e.target instanceof HTMLElement) return;  // a picture that didn't load
  logPageError(`${e.message} (${e.filename?.split('/').pop().split('?')[0]}:${e.lineno})`);
});
addEventListener('unhandledrejection', e => logPageError(`Unhandled: ${e.reason?.stack || e.reason}`));
const host = {
  // Junction's own window (WebView2), not a browser: known from the start, before the app has connected.
  inWindow: location.protocol === 'file:' || !!window.chrome?.webview,
  inApp: false,
  async ready() {
    if (!(window.pywebview && window.pywebview.api)) await new Promise(resolve => {
      const done = () => resolve();
      window.addEventListener('pywebviewready', () => { this.inApp = true; done(); }, { once: true });
      setTimeout(done, this.inWindow ? 15000 : 400);  // in its own window, give the app time to connect
    });
    else this.inApp = true;
    if (this.inApp) pageErrors.splice(0).forEach(m => this.logError(m));
  },
  async library() {
    if (this.inApp) return window.pywebview.api.get_library();
    const res = await fetch('library.json');
    return res.json();
  },
  async play(game, steamId) {
    if (this.inApp) return window.pywebview.api.play(game.id, steamId || null, game.launcher === 'manual' ? game.launch : null);
    return { prototype: true };
  },
  async install(game, steamId) {
    if (this.inApp) return window.pywebview.api.install(game.id, steamId || null, game.launcher === 'manual' ? game.launch : null);
    return { prototype: true };
  },
  async running() {
    if (this.inApp) return window.pywebview.api.get_running();
    return {};
  },
  async focusGame(id) {
    if (this.inApp) return window.pywebview.api.focus_game(id);
    return { prototype: true };
  },
  async stopGame(id) {
    if (this.inApp) return window.pywebview.api.stop_game(id);
    return { prototype: true };
  },
  async openFolder(game) {
    if (this.inApp) return window.pywebview.api.open_folder(game.id, game.launcher === 'manual' ? game.launch : null);
    return { prototype: true };
  },
  async downloads() {
    if (this.inApp) return window.pywebview.api.get_downloads();
    return null;
  },
  async rescan() {
    if (this.inApp) return window.pywebview.api.rescan();
    return null;
  },
  async pickProgram() {
    if (this.inApp) return window.pywebview.api.pick_program();
    return null;
  },
  async achievements(appid) {
    if (this.inApp) return window.pywebview.api.get_achievements(appid ?? null);
    const res = await fetch('achievements.json');
    return res.json();
  },
  async priceHistory(id) {
    if (this.inApp) return window.pywebview.api.get_price_history(id);
    return null;
  },
  async store() {
    if (this.inApp) return window.pywebview.api.get_store();
    const res = await fetch('store.json');
    return res.json();
  },
  // Screenshots and a trailer clip for any Steam game; the artifact only has installed games'.
  async media(appid) {
    if (this.inApp) return window.pywebview.api.get_media(appid);
    return null;
  },
  // Live search across every game IsThereAnyDeal knows, as Store games. The artifact only searches its snapshot.
  async searchPrices(query) {
    if (this.inApp) return window.pywebview.api.search_prices(query);
    return null;
  },
  // A Steam game's DLC with prices at every store, as Store games. The artifact has none.
  async dlcFor(appid) {
    if (this.inApp) return window.pywebview.api.get_dlc(appid);
    return null;
  },
  // Today's prices for Store games outside the snapshot: {itadId: {deals, historyLow}}.
  async prices(ids) {
    if (this.inApp) return window.pywebview.api.get_prices(ids);
    return null;
  },
  async dealAlert(title, text) { return this.inApp ? window.pywebview.api.deal_alert(title, text) : null; },
  // API keys: the app checks and saves them; the page only ever sees their last four characters.
  async settings() {
    return this.inApp ? window.pywebview.api.get_settings() : null;
  },
  async setCountry(code) { return this.inApp ? window.pywebview.api.set_country(code) : { error: 'Only the Junction app can change this.' }; },
  async setKey(kind, steamId, key) {
    if (!this.inApp) return { error: 'Only the Junction app can save keys.' };
    const api = window.pywebview.api;
    return kind === 'steam' ? api.set_steam_key(steamId, key) : kind === 'prices' ? api.set_prices_key(key) : api.set_art_key(key);
  },
  async openUrl(url) {
    if (this.inApp) return window.pywebview.api.open_url(url);
    Window.prototype.open.call(window, url, '_blank', 'noopener');
  },
  // On/off settings (tray, start with Windows, setup done), and the problem report.
  async removeAccount(steamId) { return this.inApp ? window.pywebview.api.remove_steam_account(steamId) : null; },
  async uninstall(game) { return this.inApp ? window.pywebview.api.uninstall(game.id) : { prototype: true }; },
  async updateGame(game, steamId) { return this.inApp ? window.pywebview.api.update_game(game.id, steamId || null) : { prototype: true }; },
  async setEarlierPlaytime(id, hours) { return this.inApp ? window.pywebview.api.set_earlier_playtime(id, hours) : null; },
  // Launcher sign-ins (Epic, EA, Ubisoft) for their play time: the sign-in happens on the store's own page, in a window of its own.
  async signIn(store) { return this.inApp ? window.pywebview.api.sign_in(store) : { error: 'Only the Junction app can sign in.' }; },
  async signOut(store) { return this.inApp ? window.pywebview.api.sign_out(store) : null; },
  async restoreAccount(steamId) { return this.inApp ? window.pywebview.api.restore_steam_account(steamId) : null; },
  async forgetAccount(steamId) { return this.inApp ? window.pywebview.api.forget_steam_account(steamId) : null; },
  async setOption(name, value) {
    return this.inApp ? window.pywebview.api.set_option(name, value) : null;
  },
  async problemReport() { return this.inApp ? window.pywebview.api.problem_report() : ''; },
  async copyReport() { return this.inApp ? window.pywebview.api.copy_report() : null; },
  async showReport() { return this.inApp ? window.pywebview.api.show_report() : null; },
  logError(message) { if (this.inApp) window.pywebview.api.log_error(String(message)).catch?.(() => {}); },
  async showWindow() { return this.inApp ? window.pywebview.api.show_window() : null; },
  async windowInfo() { return this.inApp ? window.pywebview.api.window_info() : null; },
  // Big screen: full screen, and the page zoomed to the screen. `full` switches only full screen (F11).
  async bigScreen(on, full) { return this.inApp ? window.pywebview.api.big_screen(on, full ?? null) : null; },
  async fitBigScreen() { return this.inApp ? window.pywebview.api.fit_big_screen() : null; },
  windowAction(what) { return this.inApp ? window.pywebview.api.window_action(what) : null; },
  async updateInfo() { return this.inApp ? window.pywebview.api.update_info() : null; },
  async whatsNew() { return this.inApp ? window.pywebview.api.whats_new() : null; },
  async checkUpdates() { return this.inApp ? window.pywebview.api.check_updates() : null; },
  async installUpdate() { return this.inApp ? window.pywebview.api.install_update() : null; },
  // The year recap's achievements (Stats), and saving its card as a picture.
  async yearReview(year) { return this.inApp ? window.pywebview.api.year_review(year) : null; },
  // Your note for each game, and saving one.
  async notes() { return this.inApp ? window.pywebview.api.get_notes() : null; },
  async saveNote(ids, text) { return this.inApp ? window.pywebview.api.save_note(ids, text) : null; },
  // A backup of what's yours: saving one, and picking and restoring one (Windows' own file window opens for it).
  async backupSave() { return this.inApp ? window.pywebview.api.backup_save() : null; },
  async backupPick() { return this.inApp ? window.pywebview.api.backup_pick() : null; },
  async backupRestore() { return this.inApp ? window.pywebview.api.backup_restore() : null; },
  async drives() { return this.inApp ? window.pywebview.api.get_drives() : null; },
  async playStats() { return this.inApp ? window.pywebview.api.play_stats() : null; },
  async savePicture(rect, name) { return this.inApp ? window.pywebview.api.save_picture(rect, name) : null; },
  // A game asked for from a desktop shortcut or the taskbar while Junction started; and making such a shortcut.
  async takePlay() { return this.inApp ? window.pywebview.api.take_play() : null; },
  async makeShortcut(id) { return this.inApp ? window.pywebview.api.make_shortcut(id) : null; },
};

const LAUNCH_VIA = {
  steam: 'Steam', epic: 'the Epic Games Launcher', gog: 'GOG Galaxy', ubisoft: 'Ubisoft Connect',
  ea: 'the EA app', battlenet: 'Battle.net', rockstar: 'the Rockstar Games Launcher', xbox: 'the Xbox app', manual: 'its own program',
};
// What INSTALL does per launcher: [game page explanation, toast once started].
const INSTALL_VIA = {
  steam: ['INSTALL asks Steam to download the game.', n => `Steam is opening the download for ${n}.`],
  epic: ['INSTALL opens the Epic Games Launcher on the game, ready to install.', n => `The Epic Games Launcher is opening ${n}.`],
  gog: ["INSTALL opens the game's page in GOG Galaxy. Click Install there.", n => `GOG Galaxy is opening ${n}.`],
  ea: ['INSTALL opens the EA app, ready to install the game.', n => `The EA app is opening the install for ${n}.`],
  ubisoft: ['INSTALL asks Ubisoft Connect to install the game.', n => `Ubisoft Connect is opening the install for ${n}.`],
};

