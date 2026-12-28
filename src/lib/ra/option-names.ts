// Core options come with names made for programs. These make them readable.

// Shorthands that read better in capitals.
const ACRONYMS = new Set([
    'gb', 'gbc', 'sgb', 'gba', 'nes', 'snes', 'n64', 'psx', 'ps1', 'ntsc', 'pal', 'crt', 'fps', 'cpu', 'gpu',
    'ppu', 'apu', 'spu', 'ram', 'rom', 'vram', 'bios', 'hd', 'dsp', 'msu', 'sms', 'gg', 'md', 'pce', 'cd',
    'fds', 'rdp', 'rsp', 'vi', 'fxaa', 'msaa', 'ssaa', 'pgxp', 'lcd', 'ui', 'osd', 'rgb', 'yuv', 'hle',
    'lle', 'jit', 'dma', 'irq', 'id', 'mt', 'twb64', 'sa1', 'gte', 'mdec', 'cdda', 'xa', 'nds', 'ds',
    'dsi', 'vsync', 'tv', 'av', 'ff', 'smt', 'sram', 'eeprom', 'rtc', 'lr', 'ab', 'xy',
]);

// Shortenings in option names, spelled out.
const ABBREVIATIONS: Record<string, string> = {
    adv: 'advanced', snd: 'sound', aud: 'audio', gfx: 'graphics', res: 'resolution',
    freq: 'frequency', sens: 'sensitivity', msg: 'message', ctrl: 'control', btn: 'button',
    chan: 'channel', transp: 'transparency',
};

const word = (w: string): string => {
    const lower = w.toLowerCase();
    if (ACRONYMS.has(lower)) return w.toUpperCase();
    if (ABBREVIATIONS[lower]) return ABBREVIATIONS[lower];
    // "sndquality": a shortening run into the next word (only ones no real word starts with).
    const glued = /^(snd|gfx)([a-z]{3,})$/.exec(lower);
    if (glued) return `${ABBREVIATIONS[glued[1]]} ${glued[2]}`;
    return lower;
};

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A core option's key-like name, readable: "gb_internal_palette" → "GB internal palette". */
export function prettyLabel(raw: string): string {
    if (/\s/.test(raw) && raw !== raw.toLowerCase()) return raw; // already a proper name
    const words = raw.split(/[_\s]+/).filter(Boolean).map(word);
    if (!words.length) return raw;
    return capitalise(words.join(' '));
}

/**
 * A choice as the core spells it, readable: "01_ms_delay" → "1 ms delay",
 * "nes-classic-fbx" → "NES classic fbx". Values with capitals ("8:7 PAR",
 * "2x-VBlank") are already written for people and are left alone. Only for
 * showing: the core is always sent the value as it gave it.
 */
export function prettyValue(raw: string): string {
    if (/[A-Z]/.test(raw) || !/[a-z]/.test(raw)) return raw;
    const words = raw
        .replace(/(?<=[a-z])-|-(?=[a-z])/g, ' ')
        .split(/[_\s]+/)
        .filter(Boolean)
        .map(w => (/^0\d/.test(w) ? String(Number(w)) : w))
        .map(w => (ACRONYMS.has(w) ? w.toUpperCase() : w));
    return words.length ? capitalise(words.join(' ')) : raw;
}
