'use client';

import { memo, useState, useEffect, useCallback, type ReactNode } from 'react';
import { Trash2, Download, Play, Save, HardDrive, type LucideIcon } from 'lucide-react';
import {
    fetchStates, removeState, importState, downloadState,
    fmtTime, groupByDay, stampCoverAspect, DEFAULT_COVER_ASPECT,
    SAVE_STATE_THUMBNAIL_EVENT, parseSaveStateThumbnailEvent,
    type SaveState, type SaveKind, type SlotRef,
} from '@/lib/savestates';
import { EmptyState, SectionHeader, stagger } from '@/components/emulator/shared';
import { Pivot } from '@/components/Pivot';
import { SaveStateCover } from '@/components/emulator/SaveStateCover';
import { confirmAction } from '@/components/ConfirmDialog';
import { tilt } from '@/lib/tilt';

interface SaveStatesPanelProps {
    gameName: string;
    gameTitle: string;
    onDuplicateError: (msg: string) => void;
    /** Load a slot: into the running game, or (on a game's page) start the game from it. */
    onLoad?: (slot: SlotRef) => void;
    /** Label on the load action. */
    loadLabel?: string;
    /** Ref forwarded so the parent (menu footer) can trigger the file picker. */
    importRef: React.RefObject<HTMLInputElement | null>;
    /** Tab shown on open. */
    initialTab: SaveKind;
    /** Extra classes for the horizontal padding of the tabs and list. */
    inset?: string;
    /** Shown at the end of the tab row (an import button, say). */
    toolbar?: ReactNode;
    /** Change it to read the list again (after a save is made elsewhere). */
    refreshKey?: number;
}

export const SaveStatesPanel = memo(({
    gameName, gameTitle, onDuplicateError, onLoad, loadLabel = 'Load', importRef, initialTab, inset = '', toolbar, refreshKey = 0,
}: SaveStatesPanelProps) => {
    const [states, setStates] = useState<SaveState[]>([]);
    const [loadedGame, setLoadedGame] = useState<string | null>(null);
    const [pendingCovers, setPendingCovers] = useState<Set<string>>(() => new Set());
    const [reloadKey, setReloadKey] = useState(0);
    // Always opens on the same tab, never one picked earlier or the newest save's.
    const [tab, setTab] = useState<SaveKind>(initialTab);
    const loading = loadedGame !== gameName;
    const shown = states.filter(s => s.kind === tab);

    // Load the game's save states. setState runs only after the await (never a synchronous
    // cascade), guarded against a stale gameName. Bump reloadKey to force a re-fetch.
    useEffect(() => {
        let active = true;
        (async () => {
            let next: SaveState[] = [];
            try { next = await fetchStates(gameName); } catch { next = []; }
            if (active) { setStates(next); setLoadedGame(gameName); }
        })();
        return () => { active = false; };
    }, [gameName, reloadKey, refreshKey]);

    useEffect(() => {
        const onThumbnail = (e: Event) => {
            const detail = parseSaveStateThumbnailEvent(e, gameName);
            if (!detail) return;
            const { key, phase } = detail;
            const isPending = phase === 'pending';
            setPendingCovers(prev => {
                if (prev.has(key) === isPending) return prev;
                const next = new Set(prev);
                if (isPending) next.add(key); else next.delete(key);
                return next;
            });
            if (isPending) return;
            if (detail.thumbnail !== undefined) {
                setStates(prev => prev.map(s => s.key === key
                    ? {
                        ...s,
                        thumbnail: detail.thumbnail ?? null,
                        coverAspect: detail.coverAspect ?? s.coverAspect,
                    }
                    : s,
                ));
            }
        };
        window.addEventListener(SAVE_STATE_THUMBNAIL_EVENT, onThumbnail);
        return () => window.removeEventListener(SAVE_STATE_THUMBNAIL_EVENT, onThumbnail);
    }, [gameName]);

    const gameCoverAspect = states.find(s => s.coverAspect && s.coverAspect > 0)?.coverAspect
        ?? DEFAULT_COVER_ASPECT;

    const handleDelete = useCallback(async (s: SaveState) => {
        const ok = await confirmAction({
            eyebrow: gameTitle,
            title: `delete ${KIND_UI[s.kind].noun}?`,
            message: `The ${KIND_UI[s.kind].noun} from ${fmtTime(s.savedAt)} will be gone for good.`,
            confirmLabel: 'delete',
            danger: true,
        });
        if (!ok) return;
        await removeState(s.key, gameName, s.kind);
        setStates(prev => prev.filter(x => x.key !== s.key));
    }, [gameName, gameTitle]);

    const handleImport = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = '';
        try {
            // Show the tab the import landed in.
            setTab(await importState(gameName, file));
            setReloadKey(k => k + 1);
        } catch (err) {
            if (err instanceof Error && err.message === 'duplicate') onDuplicateError('Already imported');
            else console.error('import failed:', err);
        }
    }, [gameName, onDuplicateError]);

    // Tabs stay put above the scrolling list.
    return (
        <div className="flex flex-col gap-6 flex-1 min-h-0 min-w-0">
            <input ref={importRef} type="file" className="hidden" onChange={handleImport} />

            <div className={`flex items-center justify-between gap-4 shrink-0 ${inset}`}>
                <Pivot
                    items={KINDS.map(kind => ({ key: kind, label: KIND_UI[kind].label }))}
                    active={tab}
                    onSelect={setTab}
                    ariaLabel="Kind of save"
                    className="min-w-0"
                />
                {toolbar}
            </div>

            <div className={`flex-1 overflow-y-auto min-h-0 ${inset}`}>
                <div className="flex flex-col min-w-0 h-full" style={{ minHeight: '240px' }}>
                    {loading ? null : shown.length === 0 ? (
                        <EmptyState icon={KIND_UI[tab].icon} title={KIND_UI[tab].emptyTitle} text={KIND_UI[tab].emptyText} className="py-6" />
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
                                                fallbackAspect={s.coverAspect ?? gameCoverAspect}
                                                coverPending={pendingCovers.has(s.key)}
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
    coverPending: boolean;
    onDelete: (s: SaveState) => void;
    onLoad?: (s: SaveState) => void;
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
        emptyText: "Save from the game's own menu, or import a .sav or .srm file.",
    },
};

/** A save as a tile: its screenshot (click to load), the time, and download / delete along the bottom. */
const StateCard = memo(({
    s, idx, gameName, fallbackAspect, coverPending, onDelete, onLoad, loadLabel,
}: StateCardProps) => (
    <article className="group relative flex flex-col w-full min-w-0 bg-surface metro-enter" style={{ animationDelay: stagger(idx) }}>
        {onLoad ? (
            <button type="button" onClick={() => onLoad(s)} aria-label={`${loadLabel} save from ${fmtTime(s.savedAt)}`} data-pad-a={loadLabel.toLowerCase()} {...tilt} className="pad-hover relative block">
                <SaveStateCover
                    src={s.thumbnail}
                    fallbackAspect={fallbackAspect}
                    showNoImage={!s.thumbnail && !coverPending}
                    onAspectKnown={aspect => { if (!s.coverAspect) stampCoverAspect(s.key, aspect); }}
                />
                <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 group-hover:opacity-100 in-pad-focus:opacity-100 transition-opacity">
                    <span className="w-11 h-11 rounded-full border-2 border-current flex items-center justify-center">
                        <Play className="w-5 h-5 ml-0.5" fill="currentColor" strokeWidth={0} />
                    </span>
                </span>
            </button>
        ) : (
            <SaveStateCover
                src={s.thumbnail}
                fallbackAspect={fallbackAspect}
                showNoImage={!s.thumbnail && !coverPending}
                onAspectKnown={aspect => { if (!s.coverAspect) stampCoverAspect(s.key, aspect); }}
            />
        )}
        <div className="min-h-11 pl-3 flex items-center gap-0.5 shrink-0">
            <span className="text-sm sm:text-[15px] leading-tight whitespace-nowrap flex-1 min-w-0">{fmtTime(s.savedAt)}</span>
            <IconButton icon={Download} label="Download" onClick={() => void downloadState(gameName, s.key, s.savedAt, s.kind)} />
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
