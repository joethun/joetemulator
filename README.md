<div align="center">

<img src="public/icons/duck.svg" alt="Joe T Emulator" width="128"/>

<h1>JOE T EMULATOR</h1>

<a href="https://joetemulator.netlify.app">joetemulator.netlify.app</a>

[![Changelog](https://img.shields.io/badge/Changelog-4CAF50?style=for-the-badge)](https://github.com/joethun/joetemulator/wiki/Changelog)
[![EmulatorJS](https://img.shields.io/badge/EmulatorJS-00BFFF?style=for-the-badge)](https://github.com/EmulatorJS/EmulatorJS)

</div>

## Features

- **41 supported systems** - From the Atari 2600 to the Wii and 3DS
- **Automatic cover art** - Matched to your games from [libretro-thumbnails](https://github.com/libretro-thumbnails)
- **Local storage** - Your games, saves and BIOS files stay in your browser
- **RetroAchievements** - Earn [achievements](https://retroachievements.org) while you play, with an optional hardcore mode

## Supported Systems

| Manufacturer | Systems |
|---|---|
| Nintendo | NES, SNES, N64, GameCube, Wii, Game Boy, Game Boy Color, Game Boy Advance, DS, 3DS, Virtual Boy |
| Sega | Master System, Genesis, Game Gear, CD, 32X, Saturn, Dreamcast |
| Sony | PlayStation, PlayStation 2, PSP |
| Atari | 2600, 5200, 7800, Lynx, Jaguar |
| Commodore | Amiga, 64, 128, VIC-20, Plus/4, PET |
| NEC | TurboGrafx-16, PC-FX |
| Arcade | FBNeo, MAME |
| Other | 3DO, DOS, ColecoVision, Intellivision, Neo Geo Pocket, WonderSwan |

## Enabling WebGPU

GameCube, Wii and PlayStation 2 games run slowly without WebGPU. If it's off, you'll see a "Slow graphics" message when the game starts.

Use an up-to-date version of Chrome or Edge, then follow the steps for your computer:

- **Windows, Mac and ChromeOS:** WebGPU is on by default. If you still see the message, open `chrome://settings/system`, turn on **Use graphics acceleration when available**, and relaunch the browser.
- **Linux:** Open `chrome://flags`, set **Unsafe WebGPU Support** and **Override software rendering list** to **Enabled**, and relaunch the browser.

In Edge, type `edge://` instead of `chrome://`.

## Adding Games

1. Click **add** and choose one or more game files, or drop them anywhere on the page.

<img src="docs/readme/addbutton.png" alt="The two add buttons in an empty library" width="800"/>

2. If the system can't be detected from the file (a PlayStation 2 `.chd`, for example), choose it and click **add**.

<img src="docs/readme/systempicker.png" alt="Choosing the system for a game" width="800"/>

3. Click a game to play it. On a touchscreen, tap it twice.

<img src="docs/readme/play.png" alt="Clicking a game in the library to play it" width="800"/>

4. Cover art is added automatically if there's a match. To use your own image, right-click the game (or press and hold it), then choose **details** and press **Upload** next to the front cover. The spine and back cover can have your own images too, and **Reset** puts back what was there before.

<img src="docs/readme/uploadcover.png" alt="The box art upload buttons on a game's details page" width="800"/>

## BIOS Files

Some systems need a BIOS file from the original console, which isn't included. Go to **settings** → **bios**, find the system, and click **Import**. The file can have any name.

<img src="docs/readme/bios.png" alt="The BIOS files in the settings" width="800"/>

| | Systems |
|---|---|
| Needed for every game | Sega CD, PlayStation 2, PC-FX, 3DO, ColecoVision, Intellivision |
| Needed for some games | Famicom Disk System (all `.fds` games), Saturn (multi-disc), TurboGrafx-CD (all CD games), Amiga, Arcade (Neo Geo and PolyGame Master) |
| Optional | PlayStation and Saturn (games run better), 3DS (Mii data, so Miis show correctly) |

## RetroAchievements

1. Go to **settings** → **achievements**, turn on **retroachievements**, then click **log in** and use your [RetroAchievements](https://retroachievements.org) account.

<img src="docs/readme/achievements.png" alt="Turning on RetroAchievements and logging in" width="800"/>

2. Play a game. Achievements unlock as you play.

3. To see a game's achievements, pause the game and choose **achievements**, or right-click the game in your library and open its **achievements** tab.

**Hardcore mode** is an optional challenge. You can't load save states, pausing is limited, and some core options are locked.

Achievements aren't available for 3DS, Commodore 128, Plus/4 or PET.
