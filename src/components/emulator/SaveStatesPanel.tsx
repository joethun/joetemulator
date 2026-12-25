'use client';

import { memo, useState, useRef } from 'react';
import { Trash2, Download, Play, Save, HardDrive, type LucideIcon } from 'lucide-react';
import {
    removeState, importState, downloadState, fmtTime, groupByDay, type SaveState, type SaveKind, type SlotRef,
} from '@/lib/savestates';
import { DEFAULT_COVER_ASPECT } from '@/lib/snapshot';
import { useSaveStates } from '@/hooks/useSaveStates';
import { EmptyState, SectionHeader, stagger } from '@/components/emulator/shared';
import { showAlert } from '@/components/Alert';
import { Button } from '@/components/Button';
import { Pivot } from '@/components/Pivot';
import { SaveStateCover } from '@/components/emulator/SaveStateCover';
import { confirmAction } from '@/components/ConfirmDialog';
import { tilt } from '@/lib/tilt';

interface SaveStatesPanelProps {
    gameName: string;
    gameTitle: string;
    /** Load a slot: into the running game, or (on a game's page) start the game from it. */
    onLoad: (slot: SlotRef) => void;
    /** Label on the load action. */
    loadLabel?: string;
    /** Tab shown on open. */
    initialTab: SaveKind;
}

export const SaveStatesPanel = memo(({
    gameName, gameTitle, onLoad, loadLabel = 'Load', initialTab,
}: SaveStatesPanelProps) => {
    const importRef = useRef<HTMLInputElement>(null);
    const saves = useSaveStates(gameName);
    // Always opens on the same tab, never one picked earlier or the newest save's.
    const [tab, setTab] = useState<SaveKind>(initialTab);
    const shown = saves?.filter(s => s.kind === tab);
    // A save without a picture of its own most likely has the shape of the others.
    const usualAspect = saves?.find(s => s.coverAspect)?.coverAspect ?? DEFAULT_COVER_ASPECT;

    const handleDelete = async (s: SaveState) => {
        const ok = await confirmAction({
            eyebrow: gameTitle,
            title: `delete ${KIND_UI[s.kind].noun}?`,
            message: `The ${KIND_UI[s.kind].noun} from ${fmtTime(s.savedAt)} will be gone for good.`,
            confirmLabel: 'delete',
            danger: true,
        });
        if (ok) await removeState(gameName, s);
    };

    const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = '';
        try {
            const kind = await importState(gameName, file);
            // Show the tab the import landed in.
            if (kind) setTab(kind);
            else showAlert('Already imported');
        } catch (err) {
            console.error('import failed:', err);
            showAlert("This file couldn't be imported");
        }
    };

    // Tabs stay put above the scrolling list.
    return (
        <div className="flex flex-col gap-6 flex-1 min-h-0 min-w-0">
            <input ref={importRef} type="file" className="hidden" onChange={handleImport} />

            {/* The button makes this row taller than its text, so it starts a little higher to keep the text in place. */}
            <div className="flex items-center justify-between gap-4 shrink-0 -mt-1">
                <Pivot
                    items={KINDS.map(kind => ({ key: kind, label: KIND_UI[kind].label }))}
                    active={tab}
                    onSelect={setTab}
                    ariaLabel="Kind of save"
                    className="min-w-0"
                />
                <Button onClick={() => importRef.current?.click()} data-pad-nodefault className="shrink-0">import</Button>
            </div>

            <div className="flex-1 overflow-y-auto min-h-0">
                <div className="flex flex-col min-w-0 h-full" style={{ minHeight: '240px' }}>
                    {!shown ? null : shown.length === 0 ? (
                        <EmptyState icon={KIND_UI[tab].icon} title={KIND_UI[tab].emptyTitle} text={KIND_UI[tab].emptyText} />
                    ) : (
                        <div key={tab} className="flex flex-col gap-8 pb-2">
                            {groupByDay(shown).map(({ label, items }) => (
                                <div key={label}>
                                    <SectionHeader title={label} detail={String(items.length)} />
                                    <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2 items-start">
                                        {items.map((s, idx) => (
                                            <StateCard
                                                key={s.key}
                                                s={s}
                                                idx={idx}
                                                gameName={gameName}
                                                fallbackAspect={s.coverAspect ?? usualAspect}
                                                onDelete={handleDelete}
                                                onLoad={onLoad}
                                                loadLabel={loadLabel}
                                            />
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
});

SaveStatesPanel.displayName = 'SaveStatesPanel';

interface StateCardProps {
    s: SaveState;
    idx: number;
    gameName: string;
    fallbackAspect: number;
    onDelete: (s: SaveState) => void;
    onLoad: (s: SaveState) => void;
    loadLabel: string;
}

/** Tab order. */
const KINDS: SaveKind[] = ['state', 'save'];

const KIND_UI: Record<SaveKind, { label: string; noun: string; icon: LucideIcon; emptyTitle: string; emptyText: string }> = {
    state: {
        label: 'states', noun: 'save state', icon: Save, emptyTitle: 'no save states',
        emptyText: 'Save a state with the hotkey or the save button while you play, or import one.',
    },
    save: {
        label: 'in-game', noun: 'in-game save', icon: HardDrive, emptyTitle: 'no in-game saves',
        emptyText: "Save from the game's own menu, or import a save file (.sav, .srm or .gci).",
    },
};

/** A save as a tile: its screenshot (click to load), the time, and download / delete along the bottom. */
const StateCard = memo(({
    s, idx, gameName, fallbackAspect, onDelete, onLoad, loadLabel,
}: StateCardProps) => (
    <article className="group relative flex flex-col w-full min-w-0 bg-surface metro-enter" style={{ animationDelay: stagger(idx) }}>
        <button type="button" onClick={() => onLoad(s)} aria-label={`${loadLabel} save from ${fmtTime(s.savedAt)}`} data-pad-a={loadLabel.toLowerCase()} {...tilt} className="pad-hover relative block">
            <SaveStateCover
                src={s.thumbnail}
                fallbackAspect={fallbackAspect}
                showNoImage={!s.coverPending}
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 group-hover:opacity-100 in-pad-focus:opacity-100 transition-opacity">
                <span className="w-11 h-11 rounded-full border-2 border-current flex items-center justify-center">
                    <Play className="w-5 h-5 ml-0.5" fill="currentColor" strokeWidth={0} />
                </span>
            </span>
        </button>
        <div className="min-h-11 pl-3 flex items-center gap-0.5 shrink-0">
            <span className="text-sm sm:text-[15px] leading-tight whitespace-nowrap flex-1 min-w-0">{fmtTime(s.savedAt)}</span>
            <IconButton icon={Download} label="Download" onClick={() => void downloadState(gameName, s)} />
            <IconButton icon={Trash2} label="Delete" danger onClick={() => onDelete(s)} />
        </div>
    </article>
));
StateCard.displayName = 'StateCard';

function IconButton({ icon: Icon, label, danger, onClick }: {
    icon: LucideIcon; label: string; danger?: boolean; onClick: () => void;
}) {
    return (
        <button onClick={onClick} aria-label={label} title={label}
            className={`pad-hover w-9 sm:w-10 h-11 shrink-0 flex items-center justify-center transition-colors ${danger ? 'hover:bg-danger hover:text-white pad-focus:bg-danger pad-focus:text-white' : 'hover:bg-hover pad-focus:bg-hover'}`}>
            <Icon className="w-4 h-4" strokeWidth={1.75} />
        </button>
    );
}
