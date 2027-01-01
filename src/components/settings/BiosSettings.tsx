'use client';

import { useState } from 'react';
import { SettingRow, SettingsCard } from '@/components/settings/SettingsCard';
import { ChipButton } from '@/components/ui/Button';
import { useLiveQuery } from '@/hooks/useLiveQuery';
import {
    BIOS_CATEGORIES, importBios, listBios, removeBios, subscribeBios, type BiosFile, type BiosSystem,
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
            {BIOS_CATEGORIES.map(({ category, systems }, i) => {
                // Arcade is a system of its own, so its files go right under it.
                const own = systems.find(system => system.title === category);
                return (
                    <SettingsCard key={category} title={category} description={own?.description} animationDelay={`${i * 0.04}s`} isExpanded>
                        {own ? <BiosRows system={own} imported={imported} /> : (
                            <div className="space-y-8">
                                {systems.map(system => <SystemEntry key={system.title} system={system} imported={imported} />)}
                            </div>
                        )}
                    </SettingsCard>
                );
            })}
        </div>
    );
}

interface SystemProps { system: BiosSystem; imported: Imported | undefined }

/** A system among its maker's. One that takes a single file has the buttons for it next to its name. */
function SystemEntry({ system, imported }: SystemProps) {
    if (system.files.length === 1) return <BiosRow system={system} file={system.files[0]} imported={imported} single />;
    return (
        <div>
            <SettingRow label={system.title} description={system.description} />
            <div className="mt-4 pl-5 space-y-4"><BiosRows system={system} imported={imported} /></div>
        </div>
    );
}

const BiosRows = ({ system, imported }: SystemProps) =>
    system.files.map(file => <BiosRow key={file.name} system={system} file={file} imported={imported} />);

/** One file: what it is, and buttons to import or remove it. Its system's only one (`single`) goes by the system's name. */
function BiosRow({ system, file, imported, single = false }: SystemProps & { file: BiosFile; single?: boolean }) {
    const [problem, setProblem] = useState<string | null>(null);
    const present = imported?.has(file.name) ?? false;
    const name = file.title ?? `${system.title} ${file.label === 'BIOS' ? '' : `${file.label} `}BIOS`;
    const detail = present ? imported?.get(file.name) ?? 'imported' : file.hint ?? file.name;

    const attempt = async (action: () => Promise<string | null>) => {
        setProblem(null);
        try {
            setProblem(await action());
        } catch (e) {
            console.error('BIOS change failed:', e);
            setProblem("Couldn't update the BIOS file.");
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
            <SettingRow label={single ? system.title : file.label} description={single ? system.description : undefined}>
                {/* The file is next to its buttons, as a switch's "On" is. */}
                <div className="ml-auto flex items-center gap-3">
                    <span className="text-sm text-subtle">{detail}</span>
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
                </div>
            </SettingRow>
            {problem && <p role="alert" className="text-sm text-danger mt-1 break-words">{problem}</p>}
        </div>
    );
}
