<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/header-dark.svg"/>
    <img src="docs/readme/header-light.svg" alt="Joe T Emulator: A web-based game library frontend for all of your retro titles." width="500"/>
  </picture>
  <a href="https://joetemulator.netlify.app"><img src="docs/readme/play.svg" alt="joetemulator.netlify.app" width="160" align="right"/></a>
  <br clear="right"/>
</p>

----

<p>
  <img src="docs/readme/carousel.webp" alt="Screenshots of Joe T Emulator" width="100%"/>
</p>

## Features

- **Nothing to install** - Simply drag your games onto the page and click one to play
- **Automatic Covers** - Front covers, spines and backs are found for you (you can add your own as well)
- **RetroAchievements** - Earn [achievements](https://retroachievements.org) while you play, with an optional hardcore mode
- **Local storage** - Games, saves and BIOS files stay in your browser

## Systems Supported

| Manufacturer | Systems |
|---|---|
| **Nintendo** | NES, SNES, N64, GameCube, Wii, Game Boy, Game Boy Color, Game Boy Advance, DS, 3DS, Virtual Boy |
| **Sega** | Master System, Genesis, Game Gear, CD, 32X, Saturn, Dreamcast |
| **Sony** | PlayStation, PlayStation 2, PlayStation Portable |
| **Atari** | 2600, 5200, 7800, Lynx, Jaguar |
| **Commodore** | Amiga, 64, 128, VIC-20, Plus/4, PET |
| **NEC** | TurboGrafx-16, PC-FX |
| **Arcade** | FBNeo, MAME |
| **Other** | 3DO, DOS, ColecoVision, Intellivision, Neo Geo Pocket, WonderSwan |

## Good to Know

- Right-click a game to see its saves, achievements and box art.
- Clearing your browser data deletes your games and saves, so download any saves you want to keep.
- Some systems need BIOS files, which aren't included. **settings > bios** shows which ones.
- GameCube, Wii and PS2 games need an up-to-date Chrome or Edge with graphics acceleration turned on, or they'll be slow.
- You'll need a controller to play on phones and tablets.

## Running It Locally

With [Node.js](https://nodejs.org) 26:

```bash
git clone https://github.com/joethun/joetemulator.git
cd joetemulator
npm install
npm run dev
```

## License

[GPL-3.0](LICENSE) © 2025-2027 Joe Thundercheeks. The cores, libraries and shaders have their own licenses, and some cores (like Snes9x and MAME 2003) can't be used commercially. Game names and box art belong to their owners.
