'use client';

import { useEffect, useRef, useState } from 'react';
import { ChipButton, SettingRow, SettingsCard } from '@/components/SettingsCard';
import {
    BIOS_SYSTEMS, importBios, listBios, removeBios, subscribeBios, type BiosFile, type BiosSystem,
} from '@/lib/bios';

type Imported = Awaited<ReturnType<typeof listBios>>;

/** The imported files; undefined until they're known. */
function useImportedBios(): Imported | undefined {
    const [imported, setImported] = useState<Imported>();
    useEffect(() => {
        let current = true;
        const refresh = async () => {
            const found = await listBios().catch(e => {
                console.error('reading BIOSes failed:', e);
                return new Map() as Imported;
            });
            if (current) setImported(found);
        };
        void refresh();
        const unsubscribe = subscribeBios(() => { void refresh(); });
        return () => { current = false; unsubscribe(); };
    }, []);
    return imported;
}

/** The BIOS files games start with, for every system that uses one. */
export function BiosSettings() {
    const imported = useImportedBios();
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
    const input = useRef<HTMLInputElement>(null);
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

    const importFile = (chosen: File | undefined) => chosen && attempt(async () =>
        await importBios(file, chosen) ? null : `${chosen.name} isn't the ${name}. It should be ${file.expected}.`);

    return (
        <div>
            <SettingRow label={file.label} detail={present ? imported?.get(file.name) ?? 'imported' : file.hint ?? file.name}>
                {imported && (
                    <div className="flex gap-1">
                        <ChipButton onClick={() => input.current?.click()} aria-label={`${present ? 'Replace' : 'Import'} ${name}`}>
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
            <input
                ref={input}
                type="file"
                aria-label={`${name} file`}
                hidden
                onChange={e => {
                    void importFile(e.target.files?.[0]);
                    // So that choosing the same file again counts as a change.
                    e.target.value = '';
                }}
            />
        </div>
    );
}
