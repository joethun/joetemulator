'use client';

import { memo, useMemo } from 'react';
import { ExternalLink } from 'lucide-react';
import { getCoreDisplayName } from '@/lib/ra/cores';
import { getCachedCoreInfo } from '@/lib/ra/loader';
import { stagger } from '@/components/emulator/shared';

interface LicensePanelProps {
    libretroCore: string | null;
}

const EMULATORJS_SOURCE = 'https://github.com/EmulatorJS/EmulatorJS';
const RETROARCH_SOURCE  = 'https://github.com/EmulatorJS/RetroArch';
const RCHEEVOS_SOURCE   = 'https://github.com/RetroAchievements/rcheevos';
const LIBCHDR_SOURCE    = 'https://github.com/rtissera/libchdr';

export const LicensePanel = memo(({ libretroCore }: LicensePanelProps) => {
    // CoreInfo is populated by the loader at boot, so by the time this panel is
    // visible the cache has the repo URL for the running core.
    const coreSourceUrl = useMemo(() => {
        if (!libretroCore) return null;
        const info = getCachedCoreInfo(libretroCore);
        if (!info?.repo) return null;
        return info.repo.replace(/\/+$/, '');
    }, [libretroCore]);

    const entries: { label: string; description: string; href: string | null }[] = [
        {
            label: libretroCore ? getCoreDisplayName(libretroCore) : 'Emulation core',
            description: libretroCore
                ? `Source for the ${getCoreDisplayName(libretroCore)} core.`
                : 'No core is currently loaded.',
            href: coreSourceUrl,
        },
        {
            label: 'RetroArch',
            description: 'The libretro frontend the cores run in.',
            href: RETROARCH_SOURCE,
        },
        {
            label: 'EmulatorJS',
            description: 'The web builds of RetroArch and its cores.',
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
    ];

    return (
        <div className="start-tile-sm grid sm:grid-cols-2 gap-2 max-w-[48rem]">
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
});

LicensePanel.displayName = 'LicensePanel';
