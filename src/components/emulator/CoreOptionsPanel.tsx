'use client';

import { memo, useCallback, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { CoreOption } from '@/lib/ra/core-options';
import { getCoreDisplayName, getCoresForSystem } from '@/lib/ra/cores';
import { ChipButton } from '@/components/SettingsCard';
import { Switch } from '@/components/Switch';
import { SearchBar } from '@/components/SearchBar';
import { stagger } from '@/components/emulator/shared';

interface CoreOptionsPanelProps {
    getOptions: () => CoreOption[];
    onChange: (key: string, value: string) => void;
    system: string | null;
    libretroCore: string | null;
    onSwitchCore: (libretroName: string) => void;
    refreshKey: number;
}

/** Past this many options, a filter box appears above them. */
const SEARCH_FROM = 8;

/**
 * The core's options as one list, each a single row: the name on the left and
 * its control lined up on the right. On/off options are switches, a few short
 * choices are chips, and longer lists are drop-downs. An option changed from
 * the core's default says what the default was.
 */
export const CoreOptionsPanel = memo(({
    getOptions, onChange, system, libretroCore, onSwitchCore, refreshKey,
}: CoreOptionsPanelProps) => {
    const [options, setOptions] = useState<CoreOption[]>(getOptions);
    const [seenRefreshKey, setSeenRefreshKey] = useState(refreshKey);
    const [query, setQuery] = useState('');

    // Re-pull options whenever the refresh signal bumps (the initial mount value is skipped).
    if (refreshKey !== seenRefreshKey) {
        setSeenRefreshKey(refreshKey);
        setOptions(getOptions());
    }

    const cores = system ? getCoresForSystem(system) : [];

    const set = useCallback((key: string, value: string) => {
        // Re-read rather than assume: a change can be refused (hardcore).
        onChange(key, value);
        setOptions(getOptions());
    }, [onChange, getOptions]);

    const q = query.trim().toLowerCase();
    const shown = q
        ? options.filter(o => prettyLabel(o.label).toLowerCase().includes(q) || o.key.toLowerCase().includes(q))
        : options;

    return (
        <div className="flex flex-col gap-10 min-w-0">
            {libretroCore && (
                <section>
                    <h4 className={HEADING}>Emulation core</h4>
                    {cores.length > 1 ? (
                        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Emulation core">
                            {cores.map(c => (
                                <ChipButton
                                    key={c}
                                    onClick={() => { if (c !== libretroCore) onSwitchCore(c); }}
                                    active={c === libretroCore}
                                    aria-pressed={c === libretroCore}
                                >
                                    {getCoreDisplayName(c)}
                                </ChipButton>
                            ))}
                        </div>
                    ) : (
                        <p className="text-[15px]">{getCoreDisplayName(libretroCore)} <span className="text-subtle">· the only core for this system</span></p>
                    )}
                </section>
            )}

            {options.length === 0 ? (
                <p className="text-subtle">This core has no options to change.</p>
            ) : (
                <section>
                    <h4 className={HEADING}>
                        Options <span className="ml-1 font-normal normal-case tracking-normal">{options.length}</span>
                    </h4>
                    {options.length > SEARCH_FROM && (
                        <div className="mb-2">
                            <SearchBar value={query} onChange={setQuery} placeholder="Find an option" />
                        </div>
                    )}
                    {shown.length === 0 ? (
                        <p className="text-subtle py-4">No options match &ldquo;{query}&rdquo;.</p>
                    ) : (
                        <div className="flex flex-col">
                            {shown.map((opt, idx) => (
                                <OptionRow key={opt.key} option={opt} idx={idx} onSet={set} />
                            ))}
                        </div>
                    )}
                </section>
            )}
        </div>
    );
});

CoreOptionsPanel.displayName = 'CoreOptionsPanel';

const HEADING = 'text-xs font-semibold uppercase tracking-[0.1em] text-subtle mb-3';

/** At most this many characters across all of an option's choices for them to show as chips. */
const CHIPS_MAX_CHARS = 24;

const TOGGLES: [string, string][] = [['enabled', 'disabled'], ['on', 'off'], ['true', 'false'], ['yes', 'no']];

/** The on and off values when an option is a plain switch, else null. */
function toggleValues(choices: readonly string[]): { on: string; off: string } | null {
    if (choices.length !== 2) return null;
    const lower = choices.map(c => c.toLowerCase());
    for (const [on, off] of TOGGLES) {
        const i = lower.indexOf(on);
        const j = lower.indexOf(off);
        if (i >= 0 && j >= 0) return { on: choices[i], off: choices[j] };
    }
    return null;
}

function OptionRow({ option, idx, onSet }: { option: CoreOption; idx: number; onSet: (key: string, value: string) => void }) {
    const { key, current, choices, defaultValue } = option;
    const label = prettyLabel(option.label);
    const changed = current !== defaultValue;
    // A value the core reports that isn't in its own list still has to show.
    const items = choices.includes(current) ? choices : [current, ...choices];
    const toggle = toggleValues(items);
    const chips = !toggle && items.length <= 4 && items.reduce((n, v) => n + prettyValue(v).length, 0) <= CHIPS_MAX_CHARS;
    const defaultText = toggle ? (defaultValue === toggle.on ? 'on' : 'off') : prettyValue(defaultValue);
    const labelId = useId();

    let control: React.ReactNode;
    if (toggle) {
        control = (
            <Switch
                checked={current === toggle.on}
                onChange={() => onSet(key, current === toggle.on ? toggle.off : toggle.on)}
                label={label}
            />
        );
    } else if (chips) {
        control = (
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-labelledby={labelId}>
                {items.map(v => (
                    <ChipButton key={v} onClick={() => onSet(key, v)} active={v === current} aria-pressed={v === current} className="min-w-12">
                        {prettyValue(v)}
                    </ChipButton>
                ))}
            </div>
        );
    } else {
        control = (
            <span className="relative block w-full sm:w-56">
                <select
                    value={current}
                    onChange={e => onSet(key, e.target.value)}
                    aria-labelledby={labelId}
                    className="pad-hover appearance-none w-full h-9 pl-3 pr-9 bg-page text-fg border-2 border-line hover:border-fg focus:border-accent pad-focus:border-accent focus:outline-none text-sm font-semibold truncate transition-colors duration-150"
                >
                    {items.map(v => <option key={v} value={v}>{prettyValue(v)}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4" strokeWidth={2} />
            </span>
        );
    }

    return (
        <div
            className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 min-h-14 py-2.5 border-t border-line/40 metro-enter"
            style={{ animationDelay: stagger(Math.min(idx, 20), 0.015) }}
        >
            <div className="flex-1 min-w-[10rem]">
                <span id={labelId} className="block text-[15px] leading-snug break-words">{label}</span>
                {changed && <span className="block text-xs text-subtle mt-0.5">Changed from {defaultText}</span>}
            </div>
            {control}
        </div>
    );
}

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
function prettyLabel(raw: string): string {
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
function prettyValue(raw: string): string {
    if (/[A-Z]/.test(raw) || !/[a-z]/.test(raw)) return raw;
    const words = raw
        .replace(/(?<=[a-z])-|-(?=[a-z])/g, ' ')
        .split(/[_\s]+/)
        .filter(Boolean)
        .map(w => (/^0\d/.test(w) ? String(Number(w)) : w))
        .map(w => (ACRONYMS.has(w) ? w.toUpperCase() : w));
    return words.length ? capitalise(words.join(' ')) : raw;
}
