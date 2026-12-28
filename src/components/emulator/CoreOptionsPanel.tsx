'use client';

import { useId, useState } from 'react';
import { ChipButton } from '@/components/ui/Button';
import { SearchBar } from '@/components/ui/SearchBar';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { stagger } from '@/components/ui/lists';
import type { CoreOption } from '@/lib/ra/core-options';
import { getCoreDisplayName, getCoresForSystem } from '@/lib/ra/cores';
import { prettyLabel, prettyValue } from '@/lib/ra/option-names';

interface CoreOptionsPanelProps {
    getOptions: () => CoreOption[];
    onChange: (key: string, value: string) => void;
    system: string | null;
    libretroCore: string | null;
    onSwitchCore: (libretroName: string) => void;
    /** Changes when the options were changed from outside: they're read again. */
    version: number;
}

/** Past this many options, a filter box appears above them. */
const SEARCH_FROM = 8;

/**
 * The core's options as one list, each a single row: the name on the left and
 * its control lined up on the right. On/off options are switches, a few short
 * choices are chips, and longer lists are drop-downs. An option changed from
 * the core's default says what the default was.
 */
export function CoreOptionsPanel({ getOptions, onChange, system, libretroCore, onSwitchCore, version }: CoreOptionsPanelProps) {
    const [options, setOptions] = useState<CoreOption[]>(getOptions);
    const [readVersion, setReadVersion] = useState(version);
    const [query, setQuery] = useState('');

    if (version !== readVersion) {
        setReadVersion(version);
        setOptions(getOptions());
    }

    const cores = system ? getCoresForSystem(system) : [];

    const set = (key: string, value: string) => {
        // Re-read rather than assume: a change can be refused (hardcore).
        onChange(key, value);
        setOptions(getOptions());
    };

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
}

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
            <Select
                value={current}
                onChange={v => onSet(key, v)}
                options={items.map(v => ({ value: v, label: prettyValue(v) }))}
                aria-labelledby={labelId}
                className="w-full sm:w-56"
            />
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
