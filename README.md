<div align="center">

<img src="public/icons/duck.svg" alt="Joe T Emulator" width="128"/>

<h1>JOE T EMULATOR</h1>

<a href="https://joetemulator.netlify.app">joetemulator.netlify.app</a>

[![Changelog](https://img.shields.io/badge/Changelog-4CAF50?style=for-the-badge)](https://github.com/joethun/joetemulator/wiki/Changelog)
[![EmulatorJS](https://img.shields.io/badge/EmulatorJS-00BFFF?style=for-the-badge)](https://github.com/EmulatorJS/EmulatorJS)

</div>

## Features

- **30+ supported systems**
- **Auto cover art** - Fetched from the [libretro-thumbnails](https://github.com/libretro-thumbnails) GitHub repos based on hashing or the game title as a fallback
- **Completely local** - All ROMs and save states stay in your browser
- **RetroAchievements** - Earn [achievements](https://retroachievements.org) while you play, with an optional hardcore mode

## Supported Systems

| Manufacturer | Systems |
|---|---|
| Nintendo | NES, SNES, N64, GameCube, Wii, Game Boy, GBC, GBA, DS, 3DS, Virtual Boy |
| Sega | Master System, Genesis, Game Gear, CD, 32X, Saturn |
| Sony | PlayStation, PlayStation 2, PSP |
| Atari | 2600, 5200, 7800, Lynx, Jaguar |
| Commodore | Amiga, 64, 128, VIC-20, Plus/4, PET |
| NEC | TurboGrafx-16, PC-FX |
| Arcade | FBNeo, M.A.M.E. |
| Other | 3DO, DOS, ColecoVision, Neo Geo Pocket, WonderSwan, Intellivision |

## Adding Games

1. Click the **+** button at the bottom of the sidebar and choose one or more game files. You can also drag and drop files anywhere on the page.

<img src="docs/readme/addbutton.png" alt="The + button in the sidebar" width="800"/>

2. If the system can't be detected from the file type (for example, a `.bin` disc image), choose the system and click **Done**.

<img src="docs/readme/systempicker.png" alt="Choosing a system for a game" width="800"/>

3. Cover art is added automatically. To use your own image instead, right-click the game and choose **Upload Cover**.

<p>
  <img src="docs/readme/coverart.png" alt="Cover art added automatically" width="395"/>
  <img src="docs/readme/uploadcover.png" alt="Upload Cover in the right-click menu" width="395"/>
</p>

4. Click a game to start playing.

<img src="docs/readme/play.png" alt="Clicking a game in the library to play it" width="800"/>

## BIOS Files

Some systems need the BIOS of the original console, which isn't included. Open **Settings** → **bios**, find the system, click **Import** and choose the file. It can have any name.

| | Systems |
|---|---|
| Needed for every game | Sega CD, PlayStation 2, PC-FX, 3DO, ColecoVision, Intellivision |
| Needed for some games | Famicom Disk System, Saturn (multi-disc), TurboGrafx-CD, Amiga, Arcade (Neo Geo and PolyGame Master) |
| Optional, but games run better with one | PlayStation, Saturn |

## RetroAchievements

1. Open **Settings**, turn on **RetroAchievements**, then click **Log In** and sign in with your [RetroAchievements](https://retroachievements.org) account.

2. Start a game. Achievements unlock automatically as you play.

3. To see a game's achievements, open **Game Settings** while playing and go to the **Achievements** tab, or right-click the game in your library and choose **Achievements**.

**Hardcore Mode** (also in Settings) is for players who want a tougher challenge. While it's on, you can't load save states, pausing is limited, and some core options are blocked.
