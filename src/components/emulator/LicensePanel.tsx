'use client';

import { ExternalLink } from 'lucide-react';
import { stagger } from '@/components/ui/lists';
import { getCoreDisplayName } from '@/lib/ra/cores';

interface LicensePanelProps {
    libretroCore: string | null;
    /** Where that core's source is. */
    coreRepo: string | null;
}

const EMULATORJS_SOURCE = 'https://github.com/EmulatorJS/EmulatorJS';
const RETROARCH_SOURCE  = 'https://github.com/EmulatorJS/RetroArch';
const RCHEEVOS_SOURCE   = 'https://github.com/RetroAchievements/rcheevos';
const LIBCHDR_SOURCE    = 'https://github.com/rtissera/libchdr';
const SEVENZIP_SOURCE   = 'https://github.com/use-strict/7z-wasm';

export function LicensePanel({ libretroCore, coreRepo }: LicensePanelProps) {
    const entries: { label: string; description: string; href: string | null }[] = [
        {
            label: libretroCore ? getCoreDisplayName(libretroCore) : 'Emulation core',
            description: libretroCore
                ? `Source for the ${getCoreDisplayName(libretroCore)} core.`
                : 'No core is currently loaded.',
            href: coreRepo,
        },
        {
            label: 'RetroArch',
            description: 'The libretro frontend that runs the cores.',
            href: RETROARCH_SOURCE,
        },
        {
            label: 'EmulatorJS',
            description: 'Web builds of RetroArch and its cores.',
            href: EMULATORJS_SOURCE,
        },
        {
            label: 'rcheevos',
            description: 'RetroAchievements client library, compiled to WebAssembly.',
            href: RCHEEVOS_SOURCE,
        },
        {
            label: 'libchdr',
            description: 'CHD disc image reader used to identify games for achievements.',
            href: LIBCHDR_SOURCE,
        },
        {
            label: '7-Zip',
            description: 'Archive reader that unpacks the cores, compiled to WebAssembly.',
            href: SEVENZIP_SOURCE,
        },
    ];

    return (
        <div className="start-tile-sm grid grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] gap-2">
            {entries.map((entry, idx) => {
                const body = (
                    <>
                        <span className="flex items-start justify-between gap-3">
                            <span className="text-xl font-light leading-tight">{entry.label}</span>
                            {entry.href && <ExternalLink className="w-4 h-4 shrink-0 mt-1 text-subtle group-hover:text-fg group-pad-focus:text-fg" strokeWidth={1.75} />}
                        </span>
                        <span className="text-sm text-subtle leading-snug">{entry.description}</span>
                    </>
                );
                const look = 'group min-h-28 bg-surface p-4 flex flex-col gap-2 metro-enter';
                const style = { animationDelay: stagger(idx) };
                return entry.href ? (
                    <a key={entry.label} href={entry.href} target="_blank" rel="noopener noreferrer" className={`pad-hover ${look} hover:bg-hover pad-focus:bg-hover transition-colors`} style={style}>
                        {body}
                    </a>
                ) : (
                    <div key={entry.label} className={`${look} opacity-60`} style={style}>{body}</div>
                );
            })}
        </div>
    );
}
