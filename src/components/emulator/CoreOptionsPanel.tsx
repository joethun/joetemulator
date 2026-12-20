'use client';

import { memo, useCallback, useState } from 'react';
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
 * The core's options as a two-column sheet of controls, each sized to its
 * choices: on/off options are switches, a few short choices are chips, and
 * longer lists are drop-downs. Options changed from the default are marked.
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
        <div className="flex flex-col gap-8 min-w-0">
            {libretroCore && (
                <section>
                    <h4 className="text-xs font-semibold uppercase tracking-[0.1em] text-subtle mb-3">Emulation core</h4>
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
                <section className="flex flex-col gap-5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <h4 className="text-xs font-semibold uppercase tracking-[0.1em] text-subtle">
                            Options <span className="ml-1 font-normal normal-case tracking-normal">{options.length}</span>
                        </h4>
                        {options.length > SEARCH_FROM && (
                            <div className="w-full sm:w-72">
                                <SearchBar value={query} onChange={setQuery} placeholder="Find an option" />
                            </div>
                        )}
                    </div>
                    {shown.length === 0 ? (
                        <p className="text-subtle">No options match &ldquo;{query}&rdquo;.</p>
                    ) : (
                        <div className="grid md:grid-cols-2 gap-x-10 gap-y-6">
                            {shown.map((opt, idx) => (
                                <OptionControl key={opt.key} option={opt} idx={idx} onSet={set} />
                            ))}
                        </div>
                    )}
                </section>
            )}
        </div>
    );
});

CoreOptionsPanel.displayName = 'CoreOptionsPanel';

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

function OptionControl({ option, idx, onSet }: { option: CoreOption; idx: number; onSet: (key: string, value: string) => void }) {
    const { key, current, choices, defaultValue } = option;
    const label = prettyLabel(option.label);
    const changed = current !== defaultValue;
    // A value the core reports that isn't in its own list still has to show.
    const items = choices.includes(current) ? choices : [current, ...choices];
    const toggle = toggleValues(items);
    const chips = !toggle && items.length <= 4 && items.every(c => c.length <= 12);

    const name = (
        <span className="text-[15px] leading-snug break-words">
            {label}
            {changed && <span className="inline-block ml-2 w-1.5 h-1.5 bg-accent align-middle" title={`Changed from ${defaultValue}`} aria-label="changed" />}
        </span>
    );

    return (
        <div className="min-w-0 metro-enter" style={{ animationDelay: stagger(Math.min(idx, 20), 0.015) }}>
            {toggle ? (
                <div className="flex items-center justify-between gap-4 min-h-10">
                    {name}
                    <Switch
                        checked={current === toggle.on}
                        onChange={() => onSet(key, current === toggle.on ? toggle.off : toggle.on)}
                        label={label}
                    />
                </div>
            ) : chips ? (
                <div className="flex flex-col gap-2">
                    {name}
                    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={label}>
                        {items.map(v => (
                            <ChipButton key={v} onClick={() => onSet(key, v)} active={v === current} aria-pressed={v === current}>
                                {v}
                            </ChipButton>
                        ))}
                    </div>
                </div>
            ) : (
                // Only the drop-down sits in a <label>: around chips, a click on the
                // name would press the first chip.
                <label className="flex flex-col gap-2">
                    {name}
                    <span className="relative block">
                        <select
                            value={current}
                            onChange={e => onSet(key, e.target.value)}
                            className="appearance-none w-full h-10 pl-3 pr-9 bg-surface border-2 border-transparent hover:border-line focus:border-accent focus:outline-none text-[15px] truncate"
                        >
                            {items.map(v => (
                                <option key={v} value={v}>{v === defaultValue ? `${v} (default)` : v}</option>
                            ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-subtle" strokeWidth={2} />
                    </span>
                </label>
            )}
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

/** A core option's key-like name, readable: "gb_internal_palette" → "GB internal palette". */
function prettyLabel(raw: string): string {
    if (/\s/.test(raw) && raw !== raw.toLowerCase()) return raw; // already a proper name
    const words = raw.split(/[_\s]+/).filter(Boolean).map(w => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w.toLowerCase()));
    if (!words.length) return raw;
    const first = words[0];
    words[0] = first === first.toUpperCase() ? first : first.charAt(0).toUpperCase() + first.slice(1);
    return words.join(' ');
}
