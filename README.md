# Junction

**All your PC games in one place.** Junction is a free game launcher for Windows. It puts the games from all your launchers in one library, starts them for you, and watches prices in the official stores.

**[⬇ Download the latest version](https://github.com/scrabblel/junction-releases/releases/latest)** (the `JunctionSetup-….exe` file under *Assets*, for Windows 10 and 11)

Junction is free and open source, under the GPL-3.0, with no account, no ads and no tracking. The code is in this repository; see [Build it yourself](#build-it-yourself).

![Junction's Home in the Console layout: the game you're on fills the window, with your latest games underneath](docs/images/home.jpg)

## Pick the layout that suits you

**Console**, above, has big covers and is made for a controller. The other two:

| Classic: your games in a list on the left | Big screen: full screen, for your TV |
|---|---|
| ![A game's page in the Classic layout](docs/images/classic.jpg) | ![Home in the Big screen layout](docs/images/big-screen.jpg) |

## A closer look

| Store: official stores only, with the lowest price ever | Stats: what you play, and when |
|---|---|
| ![The Store, with a game picked for you and deals from your wishlist](docs/images/store.jpg) | ![Stats, with hours per day and per month](docs/images/stats.jpg) |
| **100%: Junction celebrates when you unlock everything** | **Your year in games, on a card you can save** |
| ![The celebration for a game with every achievement unlocked](docs/images/celebration.jpg) | ![The last page of the year recap](docs/images/recap.jpg) |

## What it does

- **One library for every launcher.** Steam, Epic Games, GOG Galaxy, Ubisoft Connect, EA app, Battle.net, Rockstar Games and Xbox, plus any game you add yourself. Junction finds them by itself.
- **Play, install and uninstall** from one place. Junction does this through each game's own launcher, so your saves, updates and cloud sync keep working as before. Steam and Epic games with an update waiting get an **Update** badge.
- **Several Steam accounts?** Junction knows which account owns each game and switches Steam over for you when you press Play.
- **Play time and achievements together:** play time from every launcher, and achievements from Steam, GOG, Epic, EA and Ubisoft. A game where you unlocked everything gets a **platinum trophy** on its cover, and Junction celebrates your last achievement once you close the game. The **100%** button on the game's page shows that again, and you can save it as a picture.
- **A store that compares prices** across the official stores for your country, in your currency. It shows a year of price history, the lowest price ever, the free games the launchers are giving away, and a wishlist that tells you when a game goes on sale.
- **Stats** about what you play, with cards you choose, order and set up yourself (**Edit Stats**): your hours this week and this month (and any month before), genres by month, hours per launcher, when you play, streaks, sessions, achievements you almost have, this year against last year, how full each drive is (with a button to uninstall the biggest games), and more. There's also a **year recap**: your hours and most played, your genre, the games new to you, your longest streak, where you played, what you unlocked and your rarest achievement, ending on a card you can save as a picture. In December and January, Junction offers it once when it starts. **Favourites** and your own **collections**, plus **smart collections** that fill themselves (turn them on in Preferences).
- **Three layouts:** Console (big covers, made for a controller), Classic (your games in a list on the left) and Big screen (full screen, for your TV). Plus a few styles, in light or dark.
- **Full controller support**, as well as mouse and keyboard.

## Install

1. Download `JunctionSetup-<version>.exe` from the [latest release](https://github.com/scrabblel/junction-releases/releases/latest).
2. Run it. Windows may say *"Windows protected your PC"*, because Junction isn't signed yet (signing costs money). Click **More info → Run anyway**.
3. Junction installs for your Windows user only and doesn't need administrator rights.

You need Windows 10 or 11 (64-bit). Junction checks for a new version each time it starts and updates itself.

## Getting started

When Junction opens for the first time, a short setup shows which launchers and games it found, and asks:

- **How Junction looks:** Console, Classic or Big screen. You see the layout as soon as you pick it.
- **Where you buy your games.** The Store shows prices for that country, in its currency. Junction picks the region set in Windows; type to choose another.
- **A Steam API key** (optional, only when you use Steam). It's free and you make it on Steam's site; Junction shows you how. With it you see your full Steam library, achievements and friends. Without it, you see your installed Steam games and the ones Steam remembers.
- **Your other launchers** (optional, only the ones you use): sign in to Epic, EA or Ubisoft to see the play time and achievements they keep. You sign in on their own page; Junction never sees your password.
- **Tray and Windows:** whether closing the window keeps Junction in the tray, and whether it starts with Windows.

That's it: your games are ready to play. You can change all of this later under your profile picture.

## Using Junction

- **Home** shows the games you played last, with their news and achievements (in Classic, also the best deals for you). **Library** has all your games, which you can filter, sort and search. **Store**, **Wishlist** and **Stats** are in the bar at the top.
- **Open a game** for its page: Play or Install, play time, achievements, news, screenshots and details. When you own a game on more than one launcher, you choose which copy to start.
- **Your profile picture (top right)** holds everything else:
  - **Accounts and keys:** your Steam accounts and keys, and *Play time from launchers*. Sign in to Epic, EA or Ubisoft there to see the play time (and the achievements) those launchers keep, and the EA games you own.
  - **Preferences:** **Look** (layout, style and theme), **Trailers** (whether they play by themselves, and only while Junction is the window you're using, handy on a second monitor) and **App** (the tray, the **Xbox button**, the **overlay**, starting with Windows, **Back up and restore**) each have a page of their own; smart collections, the country for prices and **Skip Steam's account picker** sit on Preferences itself.
  - **Rescan launchers**, after you install a new launcher or game.
  - **Help:** check for updates, **Report a problem** and **Suggest something**.
- **The overlay, while you play:** press the Xbox button or **Alt+J** in a game from your library, and a panel slides in at the side: how long you've played (this session, today, in total), the game's achievements (the ones you got this session and the next ones most players get), your Steam friends who are online, a note for the game that's there again next time, a reminder to stop after a while, and buttons to open Junction or close the game. Press B, Esc or the same button to go back. It works over games in a window or in borderless full screen; a game in exclusive full screen steps aside while it's open. It's Junction's own window on top, nothing goes into the game, so anti-cheat has no reason to mind.
- **Pick several games** in the Library with Ctrl or Shift and click, to put them in a collection, favourite them or hide them at once.
- **Start a game from outside Junction:** right-click Junction on the taskbar for the games you played last, or make a desktop shortcut from a game's ··· menu.
- **Add a game by hand** (in the Library) for anything Junction doesn't find, like a game you installed without a launcher: click **Browse…** and pick the game's program (.exe). Windows asks once, before it first starts, whether that program may run.
- **Closing the window** can keep Junction in the tray (you choose in the setup). That way it can count play time for launchers that don't keep it themselves. **Start with Windows** (in Preferences) opens Junction when you sign in; turn on **Start in the tray** to keep it out of the way until you need it.

### Shortcuts

| | Keyboard | Controller |
|---|---|---|
| Move around | Arrow keys | D-pad or left stick |
| Open | Enter | A |
| Back | Esc | B |
| Search and commands | Ctrl+K | Y |
| Settings | | ☰ (Menu) |
| Switch tabs | | LB / RB |
| Jump to the next or previous row | | RT / LT |
| Full screen | F11 | |
| Menu for a game | Right-click, or the menu key | X |
| Bring Junction up | | Xbox button |
| The overlay, in a game | Alt+J | Xbox button |

## Your privacy

Junction sends nothing to its maker: there's no account, no tracking and no statistics. Your API keys and launcher sign-ins stay on your PC, encrypted by Windows. Junction only talks to the services it needs: the launchers, Steam, IsThereAnyDeal (for prices), GitHub (to check for updates) and, if you add a key, SteamGridDB (for covers).

The Epic, EA and Ubisoft sign-ins work the same unofficial way as Playnite and Heroic do. If those companies change something, they can stop working until Junction is updated.

## Good to know

- **EA games** you own but haven't installed show up once you sign in to EA (your profile picture → **Accounts and keys**). EA Play games and trials aren't listed. Without signing in, Junction only sees the EA games you have installed.
- **Rockstar Games and Battle.net:** Junction only sees the games you have installed, not the ones you own but haven't downloaded.
- **Your full Steam library, achievements and friends need a free Steam API key** (you make it on Steam's site; Junction shows you how). Without one, you see your installed Steam games and the ones Steam remembers.
- **Achievements** come from Steam, GOG, Epic, EA and Ubisoft. Battle.net, Rockstar and Xbox achievements aren't shown. EA doesn't share pictures or rarity, so EA achievements show a star, and Ubisoft doesn't share rarity.
- **Hours per year and per week:** Steam's come from Steam Replay and Steam's logs on your PC. The other launchers only keep a total, so for their games Junction counts the days itself while it's open or in the tray (from version 1.1 on).
- **Play time:** Battle.net only says when you last played. For launchers that don't share play time, Junction counts it itself while it's running (it can sit in the tray for that).
- **Wishlist:** games you star in Junction stay on your PC; they don't go on your Steam wishlist. Your Steam wishlist shows up if it's public. A game leaves the wishlist once it's in your library.
- **Switching Steam accounts restarts Steam,** which takes about 15 seconds.
- **Steam's "Who's playing?" screen:** if Steam is set to ask it every time it starts, a game from Junction waits until you pick an account, and Junction tells you which one. To skip it, turn on **Skip Steam's account picker** in Preferences: Junction then switches that question off in Steam, also for when you open Steam yourself.
- **Moving to a new PC, or just to be safe:** Preferences → App → **Back up and restore** saves your favourites, collections, covers, notes, settings and the play time Junction counted in one file. Restoring it adds play time and notes to what's there, and puts the rest back as it was. API keys and sign-ins aren't in the file, so you enter those again.
- **Games you add by hand** ask once, in a Windows box, before they first start. That's on purpose.
- **No emulators, plugins or custom themes.**
- **Junction is still young.** It has been tested on few PCs so far, so expect the odd bug, and please report it.

## Found a problem, or have an idea?

**A problem:** click your profile picture → **Help → Report a problem → Copy and open GitHub**. Junction copies a problem report and opens a new [issue](https://github.com/scrabblel/junction-releases/issues): say what you did and what happened, and paste the report in. Junction removes your keys and sign-ins from the report by itself. Screenshots help a lot.

**An idea or a wish:** post it under [Ideas](https://github.com/scrabblel/junction-releases/discussions/categories/ideas) in Discussions (or in Junction: **Help → Suggest something**). Look first whether someone already suggested it; if so, vote for it instead.

Both need a free GitHub account.

## Uninstall

Windows **Settings → Apps → Installed apps → Junction → Uninstall**. Your games stay where they are: Junction never moves or removes them when you uninstall Junction.

## Build it yourself

Junction is written in Python, with the interface as one web page. You only need this to change Junction or build it yourself; to use it, [download the installer](https://github.com/scrabblel/junction-releases/releases/latest).

### Run it from the source

You need Windows 10 or 11 (64-bit) and [Python](https://www.python.org/downloads/). Junction is made with Python 3.14.

```
pip install pywebview pythonnet
python Junction.pyw
```

It uses the same cache (`%LOCALAPPDATA%\Junction`) and settings (`%APPDATA%\Junction`) as an installed Junction, and only one of them can run at a time. To keep a separate copy, with its own settings, set `JUNCTION_HOME` to an empty folder first.

A few things need keys. Junction asks for them in the app, under your profile picture → **Accounts and keys**:

- **Prices:** an [IsThereAnyDeal](https://isthereanydeal.com/apps/my/) API key. Released builds come with one, but it isn't in this repository. Without a key, the Store has no prices.
- **Your full Steam library, achievements and friends:** a [Steam Web API key](https://steamcommunity.com/dev/apikey) per account.
- **Missing covers:** a [SteamGridDB](https://www.steamgriddb.com/profile/preferences/api) API key (optional).

When you run from the source, a `local_settings.json` next to `Junction.pyw` is used instead of the normal settings, if it exists. That keeps a developer's own keys apart from the installed app. Git ignores that file; see `junction/config.py`.

### Build the installer

```
pip install pyinstaller pillow pyflakes
python tools/build.py
```

This checks the code (with pyflakes), builds a new person's Store as a test, makes `dist/Junction/Junction.exe` with PyInstaller, and then `dist/JunctionSetup-<version>.exe` with [Inno Setup 6](https://jrsoftware.org/isinfo.php). The version comes from `VERSION` in `junction/config.py`. Use `--exe-only` to skip the installer and `--skip-store-check` to build offline.

If `JUNCTION_ITAD_KEY` is set (or `itadApiKey` is in `local_settings.json`), the build puts that IsThereAnyDeal key into the app. Without it, the built app asks each person for their own key.

### How it fits together

Junction is a [pywebview](https://pywebview.flowrl.com/) window. The whole interface is one page, `web/index.html`, with its styles in `web/css` and its code in `web/js`. It talks to Python through `window.pywebview.api` (the `Api` class in `junction/app.py`).

| Where | What |
|---|---|
| `junction/app.py` | The window and the API the page calls |
| `junction/launchers.py` | Finds installed games: the launchers' registry entries, manifests and databases |
| `junction/library.py` | Builds the library: installed and owned games, play time, achievements |
| `junction/owned_local.py`, `steam_owned.py` | Games you own but haven't installed |
| `junction/steam_switch.py` | Switches Steam to the account that owns a game |
| `junction/epic_account.py`, `ea_account.py`, `ubisoft_account.py`, `signins.py` | Optional launcher sign-ins, for play time, achievements and the EA games you own |
| `junction/live_store.py`, `stores.py` | Store prices, price history, free games and wishlists |
| `junction/running.py`, `playtime.py` | Which game is running, and play time for games no launcher counts |
| `junction/backup.py` | Saves and restores a backup of what's yours (never keys or sign-ins) |
| `junction/pad.py`, `titlebar.py`, `tray.py`, `startup.py`, `updates.py` | Controller input, the window's title bar, the tray icon, starting with Windows, updates |
| `junction/recap.py`, `shortcuts.py` | The year recap (hours from Steam Replay, Steam's logs and Junction; new games and streaks; what you unlocked; saving its card as a picture); desktop shortcuts and the taskbar's jump list |
| `web/index.html` | The interface's page, which loads the files below in order |
| `web/css/` | Styles: `base` and `console` for every layout, `features` (transitions, the launch screen, the recap, the 100% trophy), then `narrow` (small windows), `classic`, `big` (Big screen) and `looks` (Preferences › Style) |
| `web/js/` | The page's code, one file per part: `host` (the bridge to Python), `home`, `library`, `game`, `store`, `settings`, `events` and so on; `start` runs last |
| `tools/` | The build script, and the exports that feed the page when it runs outside the app |
| `installer/`, `Junction.iss`, `Junction.spec` | The installer's art and settings, and the PyInstaller settings |
| `design/` | Earlier style experiments |

The Epic, EA and Ubisoft sign-ins use the launchers' own unofficial web services, the way [Playnite](https://github.com/JosefNemec/Playnite), [Heroic](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher) and the GOG Galaxy plugins do. API keys and sign-ins are stored encrypted with Windows' per-user protection (DPAPI). Junction never sends them anywhere except to the service they belong to.

## Made with Claude

Junction is made with Claude. I decided what it does and tested every change; Claude wrote most of the code. The app itself doesn't use any AI and sends nothing to Claude.

## License

Junction is free software: you can redistribute it and/or modify it under the terms of the **GNU General Public License, version 3**, as published by the Free Software Foundation. It comes with no warranty. See [LICENSE](LICENSE) for the full text.

Junction isn't affiliated with Valve, Epic Games, GOG, Ubisoft, Electronic Arts, Blizzard, Rockstar Games, Microsoft or IsThereAnyDeal. Their names and logos belong to them.
