/** A console, computer or arcade board the app runs games of. */
interface System {
    /** What the library files its games under (`game.core`), and the runtime looks its cores up by (ra/cores.ts). */
    core: string;
    /** What it's called in the app. Games keep this too (`game.genre`). */
    name: string;
    /** Width over height of its covers. */
    aspect?: number;
    /** Its name in libretro's databases, which public/dats, public/boxes and the thumbnails go by. */
    dat?: string;
}

/** By maker, in the order the system picker lists them: oldest first, going by when each first came out anywhere. */
const SYSTEMS: Record<string, System[]> = {
    'Nintendo': [
        { core: 'nes', name: 'NES', aspect: 0.700, dat: 'Nintendo - Nintendo Entertainment System' },
        { core: 'gb', name: 'Game Boy', aspect: 1.0, dat: 'Nintendo - Game Boy' },
        { core: 'snes', name: 'SNES', aspect: 1.434, dat: 'Nintendo - Super Nintendo Entertainment System' },
        { core: 'vb', name: 'Virtual Boy', aspect: 1.008, dat: 'Nintendo - Virtual Boy' },
        { core: 'n64', name: 'N64', aspect: 1.434, dat: 'Nintendo - Nintendo 64' },
        { core: 'gbc', name: 'Game Boy Color', aspect: 1.0, dat: 'Nintendo - Game Boy Color' },
        { core: 'gba', name: 'Game Boy Advance', aspect: 1.0, dat: 'Nintendo - Game Boy Advance' },
        { core: 'gamecube', name: 'GameCube', aspect: 0.715, dat: 'Nintendo - GameCube' },
        { core: 'melonds', name: 'DS', aspect: 1.114, dat: 'Nintendo - Nintendo DS' },
        { core: 'wii', name: 'Wii', aspect: 0.711, dat: 'Nintendo - Wii' },
        { core: 'n3ds', name: '3DS', aspect: 1.123, dat: 'Nintendo - Nintendo 3DS' },
    ],
    'Sega': [
        { core: 'segaMS', name: 'Master System', aspect: 0.706, dat: 'Sega - Master System - Mark III' },
        { core: 'segaMD', name: 'Genesis', aspect: 0.700, dat: 'Sega - Mega Drive - Genesis' },
        { core: 'genesis_plus_gx', name: 'Game Gear', aspect: 0.711, dat: 'Sega - Game Gear' },
        { core: 'segaCD', name: 'CD', aspect: 0.592, dat: 'Sega - Mega-CD - Sega CD' },
        { core: 'sega32x', name: '32X', aspect: 0.725, dat: 'Sega - 32X' },
        { core: 'segaSaturn', name: 'Saturn', aspect: 0.623, dat: 'Sega - Saturn' },
        { core: 'dreamcast', name: 'Dreamcast', aspect: 1.0, dat: 'Sega - Dreamcast' },
    ],
    'Sony': [
        { core: 'psx', name: 'PS1', aspect: 1.0, dat: 'Sony - PlayStation' },
        { core: 'ps2', name: 'PS2', aspect: 0.704, dat: 'Sony - PlayStation 2' },
        { core: 'psp', name: 'PSP', aspect: 0.579, dat: 'Sony - PlayStation Portable' },
    ],
    'Atari': [
        { core: 'atari2600', name: '2600', aspect: 0.735, dat: 'Atari - 2600' },
        { core: 'atari5200', name: '5200', aspect: 0.732, dat: 'Atari - 5200' },
        { core: 'atari7800', name: '7800', aspect: 0.714, dat: 'Atari - 7800' },
        { core: 'lynx', name: 'Lynx', aspect: 1.118, dat: 'Atari - Lynx' },
        { core: 'jaguar', name: 'Jaguar', aspect: 0.717, dat: 'Atari - Jaguar' },
    ],
    'Commodore': [
        { core: 'vice_xpet', name: 'PET' },
        { core: 'vice_xvic', name: 'VIC-20', dat: 'Commodore - VIC-20' },
        { core: 'vice_x64', name: '64', dat: 'Commodore - 64' },
        { core: 'vice_xplus4', name: 'Plus/4', dat: 'Commodore - Plus-4' },
        { core: 'vice_x128', name: '128' },
        { core: 'amiga', name: 'Amiga', aspect: 0.833, dat: 'Commodore - Amiga' },
    ],
    'Arcade': [
        { core: 'mame2003_plus', name: 'M.A.M.E', aspect: 0.770, dat: 'MAME' },
        { core: 'arcade', name: 'FBNeo', aspect: 0.753, dat: 'FBNeo - Arcade Games' },
    ],
    'NEC': [
        { core: 'pce', name: 'TurboGrafx-16', aspect: 1.0, dat: 'NEC - PC Engine - TurboGrafx 16' },
        { core: 'pcfx', name: 'PC-FX', dat: 'NEC - PC-FX' },
    ],
    'Other': [
        { core: 'intellivision', name: 'Intellivision', aspect: 0.722, dat: 'Mattel - Intellivision' },
        { core: 'dosbox_pure', name: 'Microsoft DOS', aspect: 0.800, dat: 'DOS' },
        { core: 'coleco', name: 'ColecoVision', aspect: 0.743, dat: 'Coleco - ColecoVision' },
        { core: 'opera', name: 'Panasonic 3DO', dat: 'Panasonic - 3DO' },
        { core: 'ngp', name: 'SNK Neo Geo Pocket', aspect: 0.871, dat: 'SNK - Neo Geo Pocket' },
        { core: 'ws', name: 'Bandai WonderSwan', aspect: 0.804, dat: 'Bandai - WonderSwan' },
    ],
};

const DEFAULT_ASPECT = 0.8;

export const SYSTEM_CATEGORIES: readonly { category: string; systems: readonly System[] }[] =
    Object.entries(SYSTEMS).map(([category, systems]) => ({ category, systems }));

const ALL = SYSTEM_CATEGORIES.flatMap(({ category, systems }) => systems.map(system => ({ ...system, category })));
const BY_CORE = new Map(ALL.map(system => [system.core, system]));
const BY_NAME = new Map(ALL.map(system => [system.name, system]));

export const getSystemNameByCore = (core: string): string => BY_CORE.get(core)?.name ?? 'Unknown System';

export const getSystemCategory = (core = ''): string => BY_CORE.get(core)?.category ?? 'Other';

export const getSystemAspectRatio = (systemName: string): number => BY_NAME.get(systemName)?.aspect ?? DEFAULT_ASPECT;

/** A system's name in libretro's databases, by its name in the app. */
export const datSystem = (systemName: string): string => BY_NAME.get(systemName)?.dat ?? systemName;

// Systems that work differently from the rest.

/** The systems Dolphin runs. */
export type DolphinSystem = 'gamecube' | 'wii';

export const isDolphinSystem = (core: string | undefined): core is DolphinSystem => core === 'gamecube' || core === 'wii';
export const isDreamcast = (core: string | undefined): boolean => core === 'dreamcast';
export const isN3DS = (core: string | undefined): boolean => core === 'n3ds';
export const isPS2 = (core: string | undefined): boolean => core === 'ps2';

/** Systems with games of up to several GB, which are read a part at a time rather than loaded. */
export const hasBigDiscs = (core: string | undefined): boolean =>
    isDolphinSystem(core) || isPS2(core) || isN3DS(core) || isDreamcast(core);

/** Systems whose games only read their in-game saves as they boot, rather than after a reset. */
export const readsSavesAtBoot = (core: string | undefined): boolean => isDolphinSystem(core) || isDreamcast(core);
