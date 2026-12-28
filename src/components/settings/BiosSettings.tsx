'use client';

import { useState } from 'react';
import { SettingRow, SettingsCard } from '@/components/settings/SettingsCard';
import { ChipButton } from '@/components/ui/Button';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import {
    BIOS_SYSTEMS, importBios, listBios, removeBios, subscribeBios, type BiosFile, type BiosSystem,
} from '@/lib/bios/bios';
import { selectFile } from '@/lib/files/pick';

type Imported = Awaited<ReturnType<typeof listBios>>;

const readImported = () => listBios().catch((e): Imported => {
    console.error('reading BIOSes failed:', e);
    return new Map();
});

/** The BIOS files games start with, for every system that uses one. */
export function BiosSettings() {
    // The imported files, once they're known.
    const imported = useLiveQuery('bios', readImported, subscribeBios);
    return (
        <div>
            <p className="text-sm text-subtle pt-0.5 pb-3">
                Some games need the BIOS of the machine they were made for, or other files from it, which aren&apos;t included.
                Import the ones you dumped from your own. They stay in this browser.
            </p>
            {BIOS_SYSTEMS.map((system, i) => (
                <SettingsCard
                    key={system.title}
                    title={system.title} description={system.description}
                    animationDelay={`${Math.min(i, 8) * 0.04}s`}
                    isExpanded
                >
                    {system.files.map(file => (
                        <BiosRow key={file.name} system={system} file={file} imported={imported} />
                    ))}
                </SettingsCard>
            ))}
        </div>
    );
}

/** One file: what it is, and buttons to import or remove it. */
function BiosRow({ system, file, imported }: { system: BiosSystem; file: BiosFile; imported: Imported | undefined }) {
    const [problem, setProblem] = useState<string | null>(null);
    const present = imported?.has(file.name) ?? false;
    const name = file.title ?? `${system.title} ${file.label === 'BIOS' ? '' : `${file.label} `}BIOS`;

    const attempt = async (action: () => Promise<string | null>) => {
        setProblem(null);
        try {
            setProblem(await action());
        } catch (e) {
            console.error('BIOS change failed:', e);
            setProblem("The BIOS couldn't be changed in this browser.");
        }
    };

    const importFile = async () => {
        const chosen = await selectFile();
        if (!chosen) return;
        await attempt(async () =>
            await importBios(file, chosen) ? null : `${chosen.name} isn't the ${name}. It should be ${file.expected}.`);
    };

    return (
        <div>
            <SettingRow label={file.label} detail={present ? imported?.get(file.name) ?? 'imported' : file.hint ?? file.name}>
                {imported && (
                    <div className="flex gap-1">
                        <ChipButton onClick={() => void importFile()} aria-label={`${present ? 'Replace' : 'Import'} ${name}`}>
                            {present ? 'Replace' : 'Import'}
                        </ChipButton>
                        {present && (
                            <ChipButton
                                onClick={() => { void attempt(async () => { await removeBios(file); return null; }); }}
                                aria-label={`Remove ${name}`}
                            >
                                Remove
                            </ChipButton>
                        )}
                    </div>
                )}
            </SettingRow>
            {problem && <p role="alert" className="text-sm text-danger mt-1 break-words">{problem}</p>}
        </div>
    );
}
