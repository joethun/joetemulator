'use client';

import { memo, useRef, useState } from 'react';
import { Play, ZoomIn } from 'lucide-react';
import type { Game } from '@/types';
import { BackButton, Button } from '@/components/Button';
import { Pivot } from '@/components/Pivot';
import { NavCard, SectionHeader } from '@/components/emulator/shared';
import { SaveStatesPanel } from '@/components/emulator/SaveStatesPanel';
import { GameAchievementsPanel } from '@/components/cheevos/GameAchievementsPanel';
import { useBoxAspect } from '@/lib/boxes';
import { consoleIdFor } from '@/lib/cheevos/consoles';
import { useCover } from '@/lib/cover-storage';
import { GameBox } from '@/components/GameBox';
import { BoxViewer } from '@/components/BoxViewer';
import { usePresence } from '@/hooks/usePresence';
import { sideOf, type SideName } from '@/lib/box-motion';
import { gameFileNames, gameSaveName, hasCustomCover } from '@/lib/utils';
import { playedAgo } from '@/lib/recent';
import type { SlotRef } from '@/lib/savestates';
import { GAME_TABS, type GameTab } from '@/hooks/useGameRoute';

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
    lastPlayedAt?: number;
    raEnabled: boolean;
    raHardcore: boolean;
    saveStatesEnabled: boolean;
}

/**
 * A game's own page, the spoke off the library hub: big box art and a play
 * button on the left, and pivots for its saves, achievements and details on
 * the right (stacked on phones).
 */
export const GamePage = memo(function GamePage({
    game, tab, onTab, onBack, onPlay, onEdit, onDelete, onUploadCover, onResetCover,
    lastPlayedAt, raEnabled, raHardcore, saveStatesEnabled,
}: GamePageProps) {
    const cover = useCover(game.coverArt);
    const coverInputRef = useRef<HTMLInputElement>(null);
    const asideRef = useRef<HTMLElement>(null);
    /** The side of the box the viewer opened on, while it's open. */
    const [viewing, setViewing] = useState<SideName | null>(null);
    const viewer = usePresence(viewing);
    const openViewer = () => setViewing(sideOf(asideRef.current?.querySelector<HTMLElement>('[data-box]')));
    const aspect = useBoxAspect(game.genre);
    const hasCheevos = raEnabled && !!game.core && consoleIdFor(game.core, game.fileName ?? '') != null;
    const customCover = hasCustomCover(game);

    const tabs = GAME_TABS.filter(t => t !== 'achievements' || hasCheevos);
    const active: GameTab = tab && tabs.includes(tab) ? tab : 'saves';
    const files = gameFileNames(game);

    return (
        <div className="flex flex-col md:h-full">
            <header className="px-5 md:px-12 pt-5 md:pt-8 flex items-start gap-4 md:gap-6 select-none">
                <BackButton label="Back to library" onClick={onBack} className="md:mt-2.5 w-11 h-11" />
                {/* The margins center the title's first line on the back button. */}
                <h1 className={`${game.title.length <= 40 ? 'text-4xl md:text-6xl mt-1 md:mt-0' : 'text-3xl md:text-5xl mt-1.5 md:mt-2'} min-w-0 font-light tracking-tight leading-[1.05] break-words metro-enter`}>
                    {game.title}
                </h1>
            </header>

            <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-8 md:gap-14 px-5 md:px-12 pt-6 md:pt-10 pb-28 md:pb-10">
                {/* Every cover fits a square as wide as the play button: tall
                    boxes reach its height, wide ones (SNES, N64, DS) its width.
                    So no cover is wider than the button, and the button and
                    the column stay the same size from game to game, lined up
                    with the back button. */}
                <aside ref={asideRef} data-box-near className="md:start-tile flex flex-col gap-4 md:gap-5 shrink-0 [--cover-size:11rem] sm:[--cover-size:14rem] md:[--cover-size:min(48dvh,26rem,25vw)] sm:w-(--cover-size)">
                    <div
                        className={`relative self-center shrink-0 ${aspect > 1 ? 'w-(--cover-size)' : 'h-(--cover-size)'} metro-enter`}
                        style={{ aspectRatio: aspect, animationDelay: '0.05s' }}
                    >
                        {/* Inset, as a thick box takes up more room turned. */}
                        <GameBox place="page" game={game} cover={cover} sizes="(min-width: 768px) 26rem, 14rem" onClick={openViewer} className="absolute inset-[4%] data-flat:inset-0">
                            {cover.src === null && (
                                <div className="absolute inset-0 p-3 flex items-end">
                                    <span className={`${game.title.length <= 28 ? 'text-xl md:text-3xl' : 'text-base md:text-2xl'} font-light leading-tight break-words`}>{game.title}</span>
                                </div>
                            )}
                        </GameBox>
                    </div>
                    <div className="flex flex-col gap-3 metro-enter" style={{ animationDelay: '0.1s' }}>
                        {/* A controller lands here, and Start plays from anywhere on the page. */}
                        <Button variant="primary" onClick={() => onPlay(game)} className="h-14 w-full text-lg" data-autofocus data-pad-a="play" data-pad-start="play">
                            <Play className="w-5 h-5" fill="currentColor" strokeWidth={0} />
                            play
                        </Button>
                        <Button onClick={openViewer} className="w-full">
                            <ZoomIn className="w-4 h-4" strokeWidth={2} />
                            look closer
                        </Button>
                        <p className="text-sm text-subtle">
                            {lastPlayedAt ? `Played ${playedAgo(lastPlayedAt)}` : 'Not played yet'}
                        </p>
                    </div>
                </aside>

                <section className="flex-1 min-w-0 min-h-0 flex flex-col metro-enter" style={{ animationDelay: '0.12s' }}>
                    <Pivot
                        size="section"
                        items={tabs.map(t => ({ key: t, label: t }))}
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
                                onLoad={slot => onPlay(game, slot)}
                                loadLabel="Play from here"
                                initialTab={saveStatesEnabled ? 'state' : 'save'}
                            />
                        )}

                        {active === 'achievements' && (
                            // Rows light up a little wider than their text; the margin leaves them room.
                            <div className="md:overflow-y-auto min-h-0 pb-2 -mx-2 px-2">
                                <GameAchievementsPanel key={game.id} game={game} hardcore={raHardcore} />
                            </div>
                        )}

                        {active === 'details' && (
                            // Padded so the ring Tab draws isn't cut off at the edges.
                            <div className="md:overflow-y-auto min-h-0 max-w-2xl -mx-1 px-1 pb-1">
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
                                    <dd>{customCover ? 'Your own image' : game.coverArt ? 'Found automatically' : 'None found'}</dd>
                                </dl>
                                <SectionHeader title="Manage" />
                                <NavCard idx={0} title="upload cover" subtitle="Use your own image for this game's tile." onClick={() => coverInputRef.current?.click()} />
                                {customCover && game.autoCoverArt && (
                                    <NavCard idx={1} title="use automatic cover" subtitle="Go back to the box art found for this game." onClick={() => onResetCover(game.id)} />
                                )}
                                <NavCard idx={2} title="change system" subtitle="Run this game on a different system." onClick={() => onEdit(game)} />
                                <NavCard idx={3} title="delete" subtitle="Remove the game and its saves from this browser." onClick={() => onDelete(game)} danger />
                            </div>
                        )}
                    </div>
                </section>
            </div>

            {viewer.shown && (
                <BoxViewer game={game} cover={cover} side={viewer.shown} isClosing={viewer.isClosing} onClose={() => setViewing(null)} />
            )}
        </div>
    );
});
