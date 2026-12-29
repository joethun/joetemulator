import { useSettings } from '@/lib/settings';
import { getSystemAspectRatio } from '@/lib/systems';

/** The box a system's games came in. Sizes are for a height of 1. */
export interface BoxKind {
    depth: number;
    /** What it's made of. A shell's colour shows around the cover, which is a sleeve inside it. */
    shell?: string;
    /** How much of the shell shows at the cover's edges, but for the one at the spine, which the sleeve goes around. */
    lip: number;
    /** A jewel case's hinge, left of the cover. */
    hinge: number;
    /** The console's name at the top of the spine: in light type, then in bold. */
    mark: [string, string];
    /** Colours of the part of the spine that's on: behind, and the type. */
    band: [string, string];
    /** The rest of the spine's, where every game had the same. Otherwise it goes with the cover. */
    spine?: [string, string];
}

const BLACK = '#0c0c0e';
const WHITE = '#f1f2f4';
const INK = '#26282c';

type Look = Pick<BoxKind, 'depth' | 'mark' | 'band' | 'spine'>;
const cardboard = (look: Look): BoxKind => ({ ...look, lip: 0, hinge: 0 });
/** A DVD case, or one that opens like it. */
const plastic = (shell: string, look: Look): BoxKind => ({ ...look, shell, lip: 0.016, hinge: 0 });
const jewel = (look: Look): BoxKind => ({ ...look, shell: '#17181b', lip: 0.014, hinge: 0.09 });

/** Measured, roughly, from the American releases, and coloured after them. */
const SYSTEM_BOXES: Record<string, BoxKind> = {
    // Nintendo
    'NES': cardboard({ depth: 0.12, mark: ['Nintendo', 'Entertainment System'], band: [BLACK, '#e4312b'] }),
    'SNES': cardboard({ depth: 0.22, mark: ['SUPER', 'NINTENDO'], band: ['#1b1b1f', '#e0242c'], spine: [BLACK, WHITE] }),
    'N64': cardboard({ depth: 0.22, mark: ['NINTENDO', '64'], band: ['#c8141d', WHITE] }),
    'Virtual Boy': cardboard({ depth: 0.2, mark: ['VIRTUAL', 'BOY'], band: ['#c8141d', WHITE], spine: [BLACK, WHITE] }),
    'Game Boy': cardboard({ depth: 0.17, mark: ['GAME', 'BOY'], band: ['#c9cad0', '#2b2a72'] }),
    'Game Boy Color': cardboard({ depth: 0.17, mark: ['GAME BOY', 'COLOR'], band: ['#3a2a80', WHITE] }),
    'Game Boy Advance': cardboard({ depth: 0.17, mark: ['GAME BOY', 'ADVANCE'], band: ['#b9bcc4', INK] }),
    'GameCube': plastic('#1b1c1f', { depth: 0.075, mark: ['NINTENDO', 'GAMECUBE'], band: [BLACK, WHITE] }),
    'Wii': plastic('#eceef1', { depth: 0.075, mark: ['', 'Wii'], band: [WHITE, '#8b8f96'], spine: [WHITE, INK] }),
    'DS': plastic('#1b1c1f', { depth: 0.15, mark: ['NINTENDO', 'DS'], band: [WHITE, INK] }),
    '3DS': plastic('#eceef1', { depth: 0.11, mark: ['NINTENDO', '3DS'], band: [WHITE, '#c8141d'], spine: [WHITE, INK] }),

    // Sega
    'Master System': plastic('#e6e8ec', { depth: 0.14, mark: ['SEGA', 'MASTER SYSTEM'], band: ['#c8141d', WHITE], spine: [WHITE, INK] }),
    'Genesis': plastic('#1b1c1f', { depth: 0.14, mark: ['SEGA', 'GENESIS'], band: [BLACK, WHITE], spine: [BLACK, WHITE] }),
    'Game Gear': cardboard({ depth: 0.13, mark: ['SEGA', 'GAME GEAR'], band: [BLACK, WHITE] }),
    '32X': cardboard({ depth: 0.14, mark: ['GENESIS', '32X'], band: ['#f0a81c', BLACK], spine: [BLACK, WHITE] }),
    'CD': jewel({ depth: 0.07, mark: ['SEGA', 'CD'], band: ['#2a5fae', WHITE], spine: [BLACK, WHITE] }),
    'Saturn': jewel({ depth: 0.07, mark: ['SEGA', 'SATURN'], band: [WHITE, INK], spine: [BLACK, WHITE] }),
    'Dreamcast': jewel({ depth: 0.083, mark: ['SEGA', 'Dreamcast'], band: [WHITE, '#e8731a'], spine: [WHITE, INK] }),

    // Sony
    'PS1': jewel({ depth: 0.083, mark: ['', 'PlayStation'], band: [BLACK, WHITE], spine: [BLACK, WHITE] }),
    'PS2': plastic('#1b1c1f', { depth: 0.075, mark: ['PlayStation', '2'], band: [BLACK, WHITE] }),
    'PSP': plastic('#d9dce1', { depth: 0.08, mark: ['', 'PSP'], band: [BLACK, WHITE] }),

    // Others whose cases weren't cardboard
    'TurboGrafx-16': jewel({ depth: 0.083, mark: ['TurboGrafx', '16'], band: ['#f07a1c', BLACK], spine: [BLACK, WHITE] }),
    'PC-FX': jewel({ depth: 0.083, mark: ['NEC', 'PC-FX'], band: [BLACK, WHITE], spine: [BLACK, WHITE] }),
};

/** Most of the rest came in cardboard, about this thick. */
export const getSystemBox = (systemName: string): BoxKind =>
    SYSTEM_BOXES[systemName] ?? cardboard({ depth: 0.16, mark: ['', systemName.toUpperCase()], band: [BLACK, WHITE] });

/** What a game without a cover is in: as thick as the others, but a plain block, with nothing of its system's on it. */
export const asBlock = (kind: BoxKind): BoxKind => ({ ...kind, shell: undefined, spine: undefined, lip: 0, hinge: 0 });

/** Width over height of what GameBox draws: a cover, and in 3D, what shows of the box around it. */
export function useBoxAspect(systemName: string): number {
    const cover = getSystemAspectRatio(systemName);
    if (!useSettings().boxes3d) return cover;
    const { lip, hinge } = getSystemBox(systemName);
    return cover * (1 - 2 * lip) + lip + hinge;
}

const SAMPLE = 16;
let sampler: CanvasRenderingContext2D | null = null;

/** An image scaled down to SAMPLE pixels square, or some columns of that. Null if its pixels can't be read. */
function sample(image: HTMLImageElement, columns = SAMPLE): Uint8ClampedArray | null {
    sampler ??= Object.assign(document.createElement('canvas'), { width: SAMPLE, height: SAMPLE })
        .getContext('2d', { willReadFrequently: true });
    if (!sampler) return null;
    try {
        sampler.clearRect(0, 0, SAMPLE, SAMPLE);
        sampler.drawImage(image, 0, 0, SAMPLE, SAMPLE);
        return sampler.getImageData(0, 0, columns, SAMPLE).data;
    } catch { return null; }
}

/**
 * Whether two images are of the same cover. From another scanner, it's off by a tenth on average at most, and by
 * about as much all over. Another edition's, or one that was drawn again, can be as close as that on average, but
 * has parts in other colours, however light or dark: a shirt, say. So the most different 5% has to be close too.
 */
export function isSameCover(a: HTMLImageElement, b: HTMLImageElement): boolean {
    const [p, q] = [sample(a), sample(b)];
    if (!p || !q) return false;
    let sum = 0;
    const colors: number[] = [];
    for (let i = 0; i < p.length; i += 4) {
        const off = [0, 1, 2].map(c => (p[i + c] - q[i + c]) / 255);
        const mean = (off[0] + off[1] + off[2]) / 3;
        sum += (Math.abs(off[0]) + Math.abs(off[1]) + Math.abs(off[2])) / 3;
        colors.push(Math.max(...off.map(v => Math.abs(v - mean))));
    }
    colors.sort((x, y) => y - x);
    return sum / colors.length < 0.12 && colors[Math.floor(colors.length * 0.05)] < 0.15;
}

/**
 * The colour most of a cover's left edge is, for a spine that goes with it,
 * and one for type on it. Null if its pixels can't be read.
 */
export function edgeColors(cover: HTMLImageElement): [string, string] | null {
    const pixels = sample(cover, 2);
    if (!pixels) return null;

    // Alike colours together. An average of all of them would be one that isn't there.
    const groups = new Map<number, number[]>();
    for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = pixels.subarray(i, i + 3);
        const group = groups.get((r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)) ?? [0, 0, 0, 0];
        groups.set((r >> 6) * 16 + (g >> 6) * 4 + (b >> 6), [group[0] + 1, group[1] + r, group[2] + g, group[3] + b]);
    }
    const [n, ...sums] = [...groups.values()].reduce((a, b) => (b[0] > a[0] ? b : a));
    const [r, g, b] = sums.map(sum => Math.round(sum / n));
    return [`rgb(${r} ${g} ${b})`, 0.299 * r + 0.587 * g + 0.114 * b > 150 ? INK : WHITE];
}
