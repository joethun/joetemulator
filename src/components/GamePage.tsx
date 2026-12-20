'use client';

import { memo, useRef, useState } from 'react';
import Image from 'next/image';
import { ArrowLeft, Play } from 'lucide-react';
import type { Game } from '@/types';
import { Button } from '@/components/Button';
import { Pivot } from '@/components/Pivot';
import { NavCard, SectionHeader } from '@/components/emulator/shared';
import { SaveStatesPanel } from '@/components/emulator/SaveStatesPanel';
import { GameAchievementsPanel } from '@/components/cheevos/GameAchievementsPanel';
import { getSystemAspectRatio, getSystemCategory } from '@/lib/constants';
import { consoleIdFor } from '@/lib/cheevos/consoles';
import { useCoverSrc } from '@/lib/cover-storage';
import { gameSaveName } from '@/lib/utils';
import { playedAgo } from '@/lib/recent';
import { tilt } from '@/lib/tilt';
import type { SlotRef } from '@/lib/savestates';
import type { GameTab } from '@/hooks/useGameRoute';

interface GamePageProps {
    game: Game;
    tab: GameTab | null;
    onTab: (tab: GameTab) => void;
    onBack: () => void;
    onPlay: (game: Game, slot?: SlotRef) => void;
    onEdit: (game: Game) => void;
    onDelete: (game: Game) => void;
    onUploadCover: (gameId: number, image: File) => void;
    onResetCover: (gameId: number) => void;
    onDuplicateError: (msg: string) => void;
    lastPlayedAt?: number;
    raEnabled: boolean;
    raHardcore: boolean;
    saveStatesEnabled: boolean;
}

const TAB_LABEL: Record<GameTab, string> = { saves: 'saves', achievements: 'achievements', details: 'details' };

/**
 * A game's own page, the spoke off the library hub: big box art and a play
 * button on the left, and pivots for its saves, achievements and details on
 * the right (stacked on phones).
 */
export const GamePage = memo(function GamePage({
    game, tab, onTab, onBack, onPlay, onEdit, onDelete, onUploadCover, onResetCover, onDuplicateError,
    lastPlayedAt, raEnabled, raHardcore, saveStatesEnabled,
}: GamePageProps) {
    const coverSrc = useCoverSrc(game.coverArt);
    const [erroredSrc, setErroredSrc] = useState<string>();
    const importRef = useRef<HTMLInputElement>(null);
    const coverInputRef = useRef<HTMLInputElement>(null);
    const aspect = getSystemAspectRatio(game.genre);
    const hasArt = !!coverSrc && erroredSrc !== coverSrc;
    const hasCheevos = raEnabled && !!game.core && consoleIdFor(game.core, game.fileName ?? '') != null;
    const hasCustomCover = !!game.autoCoverArt && !!game.coverArt && game.coverArt !== game.autoCoverArt;

    const tabs: GameTab[] = ['saves', ...(hasCheevos ? ['achievements' as const] : []), 'details'];
    const active: GameTab = tab && tabs.includes(tab) ? tab : 'saves';
    const category = getSystemCategory(game.core);
    const files = game.discNames ?? (game.fileName ? [game.fileName] : []);

    return (
        <div className="flex flex-col md:h-full">
            <header className="px-5 md:px-12 pt-5 md:pt-8 flex items-start gap-4 md:gap-6 select-none">
                <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back to library"
                    data-pad-nodefault
                    {...tilt}
                    className="pad-hover mt-1 md:mt-3 w-11 h-11 shrink-0 rounded-full border-2 border-fg flex items-center justify-center hover:bg-fg/10 pad-focus:bg-fg/10 active:bg-fg active:text-page"
                >
                    <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
                </button>
                <div className="min-w-0 metro-enter">
                    <p className="text-xs font-semibold uppercase tracking-[0.1em] break-words">
                        {category === 'Other' ? game.genre : `${category} · ${game.genre}`}
                    </p>
                    <h1 className={`${game.title.length <= 40 ? 'text-4xl md:text-6xl' : 'text-3xl md:text-5xl'} font-light tracking-tight leading-[1.05] mt-1 break-words`}>
                        {game.title}
                    </h1>
                </div>
            </header>

            <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-8 md:gap-14 px-5 md:px-12 pt-6 md:pt-10 pb-28 md:pb-10">
                {/* Every cover fits a square as wide as the play button: tall
                    boxes reach its height, wide ones (SNES, N64, DS) its width.
                    So no cover is wider than the button, and the button and
                    the column stay the same size from game to game, lined up
                    with the back button. */}
                <aside className="flex flex-col gap-4 md:gap-5 shrink-0 [--cover-size:11rem] sm:[--cover-size:14rem] md:[--cover-size:min(48dvh,26rem,25vw)] sm:w-(--cover-size)">
                    <div
                        className={`relative self-center shrink-0 ${aspect > 1 ? 'w-(--cover-size)' : 'h-(--cover-size)'} bg-surface metro-enter overflow-hidden`}
                        style={{ aspectRatio: aspect, animationDelay: '0.05s' }}
                    >
                        {hasArt ? (
                            <Image
                                src={coverSrc}
                                alt=""
                                fill
                                sizes="(min-width: 768px) 26rem, 14rem"
                                priority
                                draggable={false}
                                onError={() => setErroredSrc(coverSrc)}
                                style={{ objectFit: game.coverArtFit || 'cover' }}
                            />
                        ) : (
                            <div className="absolute inset-0 bg-accent text-on-accent p-3 flex items-end">
                                <span className={`${game.title.length <= 28 ? 'text-xl md:text-3xl' : 'text-base md:text-2xl'} font-light leading-tight break-words`}>{game.title}</span>
                            </div>
                        )}
                    </div>
                    <div className="flex flex-col gap-3 metro-enter" style={{ animationDelay: '0.1s' }}>
                        {/* A controller lands here, and Start plays from anywhere on the page. */}
                        <Button variant="primary" onClick={() => onPlay(game)} className="h-14 w-full text-lg" data-autofocus data-pad-a="play" data-pad-start="play">
                            <Play className="w-5 h-5" fill="currentColor" strokeWidth={0} />
                            play
                        </Button>
                        <p className="text-sm text-subtle">
                            {lastPlayedAt ? `Played ${playedAgo(lastPlayedAt)}` : 'Not played yet'}
                        </p>
                    </div>
                </aside>

                <section className="flex-1 min-w-0 min-h-0 flex flex-col metro-enter" style={{ animationDelay: '0.12s' }}>
                    <Pivot
                        size="section"
                        items={tabs.map(t => ({ key: t, label: TAB_LABEL[t] }))}
                        active={active}
                        onSelect={onTab}
                        ariaLabel={`${game.title} sections`}
                        className="shrink-0"
                    />

                    <div key={active} className="flex-1 min-h-0 flex flex-col mt-6 md:mt-8 metro-enter" role="tabpanel">
                        {active === 'saves' && (
                            <SaveStatesPanel
                                gameName={gameSaveName(game)}
                                gameTitle={game.title}
                                onDuplicateError={onDuplicateError}
                                importRef={importRef}
                                onLoad={slot => onPlay(game, slot)}
                                loadLabel="Play from here"
                                initialTab={saveStatesEnabled ? 'state' : 'save'}
                                toolbar={<Button onClick={() => importRef.current?.click()} className="shrink-0">import</Button>}
                            />
                        )}

                        {active === 'achievements' && (
                            <div className="md:overflow-y-auto min-h-0 pb-2">
                                <GameAchievementsPanel key={game.id} game={game} hardcore={raHardcore} />
                            </div>
                        )}

                        {active === 'details' && (
                            <div className="md:overflow-y-auto min-h-0 max-w-2xl">
                                <input ref={coverInputRef} type="file" accept="image/*" className="hidden"
                                    onChange={e => {
                                        const file = e.target.files?.[0];
                                        e.target.value = '';
                                        if (file) onUploadCover(game.id, file);
                                    }}
                                />
                                <dl className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-3 mb-8 text-[15px]">
                                    <dt className="text-subtle">System</dt>
                                    <dd>{game.genre}</dd>
                                    <dt className="text-subtle">{files.length > 1 ? 'Discs' : 'File'}</dt>
                                    <dd className="min-w-0">
                                        {files.map(f => <span key={f} className="block break-all">{f}</span>)}
                                    </dd>
                                    <dt className="text-subtle">Cover</dt>
                                    <dd>{hasCustomCover ? 'Your own image' : game.coverArt ? 'Found automatically' : 'None found'}</dd>
                                </dl>
                                <SectionHeader title="Manage" />
                                <NavCard idx={0} title="upload cover" subtitle="Use your own image for this game's tile." onClick={() => coverInputRef.current?.click()} />
                                {hasCustomCover && (
                                    <NavCard idx={1} title="use automatic cover" subtitle="Go back to the box art found for this game." onClick={() => onResetCover(game.id)} />
                                )}
                                <NavCard idx={2} title="change system" subtitle="Run this game on a different system." onClick={() => onEdit(game)} />
                                <NavCard idx={3} title="delete" subtitle="Remove the game and its saves from this browser." onClick={() => onDelete(game)} danger />
                            </div>
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
});
