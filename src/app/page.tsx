"use client";

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useGameLibrary } from '@/hooks/useGameLibrary';
import { Boxes3D } from '@/lib/boxes';
import { gameSaveName } from '@/lib/utils';
import { accentCss } from '@/lib/theme';
import { useLastPlayed } from '@/lib/recent';
import { usePresence } from '@/hooks/usePresence';
import { useFileHandler } from '@/hooks/useFileHandler';
import { useAppSettings } from '@/hooks/useAppSettings';
import { useGameList } from '@/hooks/useGameList';
import { useEmulator } from '@/hooks/useEmulator';
import { usePageHandlers } from '@/hooks/usePageHandlers';
import { usePlayTimer } from '@/hooks/usePlayTimer';
import { useGameRoute, useHubRoute, type GameTab } from '@/hooks/useGameRoute';
import { HubHeader, AppBar, LIBRARY_SEARCH_ID } from '@/components/HubHeader';
import { DuckVisit } from '@/components/DuckPicker';
import type { RecentGame } from '@/components/dashboard/Dashboard';
import { LibraryHub } from '@/components/LibraryHub';
import { GamePage } from '@/components/GamePage';
import { SettingsPage } from '@/components/SettingsView';
import { AlertHost } from '@/components/Alert';
import { DropOverlay } from '@/components/DropOverlay';
import { EmulatorNotification } from '@/components/EmulatorNotification';
import { SystemPickerModal } from '@/components/SystemPickerModal';
import { EmulatorView } from '@/components/emulator/EmulatorView';
import type { Game, PickerRequest } from '@/types';

export default function Home() {
    const lib = useGameLibrary();
    const settings = useAppSettings();
    const [search, setSearch] = useState('');
    const [pickerRequest, setPickerRequest] = useState<PickerRequest | null>(null);
    const picker = usePresence(pickerRequest);
    const files = useFileHandler(lib.games, lib.addGame, add => setPickerRequest({ add }));
    const view = useGameList(lib.games, files.uploads, search);
    const session = useEmulator();
    const { handlePlay, handleAddGame, ...h } = usePageHandlers({ lib, files, settings, session });
    const route = useGameRoute();
    const hub = useHubRoute();
    const lastPlayed = useLastPlayed();

    const [dragging, setDragging] = useState(false);
    /** The element dragged files were last over. */
    const dragOver = useRef<EventTarget | null>(null);

    /** The game the duck picked, until it has said so on that game's page. */
    const [picked, setPicked] = useState<number | null>(null);
    const lastPicked = useRef<number | null>(null);

    const openGame = route.gameId != null ? lib.games.find(g => g.id === route.gameId) : undefined;

    // Screens in order: library, settings, a game's page. Moving forward slides
    // the new screen in from the right; moving back, from the left. Switching
    // between the library and settings tabs slides only what's under the header.
    const screen = openGame ? `game-${openGame.id}` : hub.view;
    const rank = openGame ? 2 : hub.view === 'settings' ? 1 : 0;
    const [shown, setShown] = useState({ screen, rank });
    const [navDir, setNavDir] = useState<1 | -1>(1);
    const [tabSwitched, setTabSwitched] = useState(false);
    if (screen !== shown.screen) {
        setNavDir(rank >= shown.rank ? 1 : -1);
        setTabSwitched(!openGame && !shown.screen.startsWith('game-'));
        setShown({ screen, rank });
        if (!openGame) setPicked(null);
    }
    const enterStyle = { '--enter-x': `${navDir * 60}px` } as React.CSSProperties;

    // A game's page and settings open at the top (the library restores its own place).
    useEffect(() => { if (shown.screen !== 'library') window.scrollTo(0, 0); }, [shown.screen]);

    useEffect(() => {
        if (shown.screen !== 'library') return;
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
                const input = document.getElementById(LIBRARY_SEARCH_ID);
                if (!(input instanceof HTMLInputElement)) return;
                e.preventDefault();
                input.focus();
                input.select();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [shown.screen]);

    // Esc (and a controller's B, which sends it) steps back toward the library:
    // from a game's page, or from settings. Panels and menus answer it first;
    // while a game runs it's the emulator's.
    const stepBack = useEffectEvent((e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.defaultPrevented || session.status.phase !== 'idle') return;
        if (openGame) { e.preventDefault(); route.closeGame(); }
        else if (hub.view === 'settings') { e.preventDefault(); hub.showLibrary(); }
    });
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => stepBack(e);
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const { game: running, phase, paused } = session.status;
    const runningGame = running ? lib.games.find(g => gameSaveName(g) === running) : undefined;
    usePlayTimer(runningGame?.id, phase === 'running' && !paused);

    if (!settings.isHydrated)
        return <div className="min-h-screen bg-page" />;

    const recent: RecentGame[] = lib.games
        .filter(g => lastPlayed[g.id])
        .map(game => ({ game, at: lastPlayed[game.id] }))
        .sort((a, b) => b.at - a.at);

    // The overlay stays up from when files come over the page until they leave
    // it or are dropped. Going from one element to the next, the new one is
    // entered before the old one is left, so leaving the one entered last means
    // leaving the page. (dragover stopping doesn't: some browsers only send it
    // while the pointer moves.)
    const onDragEnter = (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        dragOver.current = e.target;
        setDragging(true);
    };
    const onDragOver = (e: React.DragEvent) => {
        h.handleDragOver(e);
        onDragEnter(e);
    };
    const endDrag = () => {
        dragOver.current = null;
        setDragging(false);
    };
    const onDragLeave = (e: React.DragEvent) => { if (e.target === dragOver.current) endDrag(); };
    const onDrop = (e: React.DragEvent) => {
        endDrag();
        h.handleDrop(e);
    };

    // Not inline below: tiles only re-render when these change, and an inline
    // function would be a new one on every keystroke in the search box.
    const openTile = (game: Game, tab?: GameTab) => route.openGame(game.id, tab);

    // Any game but the last one picked, unless it's the only one. Not if one was started while the duck was thinking.
    const pickGame = () => {
        if (session.status.phase !== 'idle') return;
        const others = lib.games.filter(g => g.id !== lastPicked.current);
        const choices = others.length ? others : lib.games;
        const { id } = choices[Math.floor(Math.random() * choices.length)];
        lastPicked.current = id;
        setPicked(id);
        route.openGame(id);
    };

    const deleteFromPage = async (game: Game) => {
        if (await h.handleDeleteGame(game)) route.closeGame();
    };

    return (
        <Boxes3D value={settings.boxes3d}>
            <style dangerouslySetInnerHTML={{ __html: accentCss(settings.accent) }} />

            <div
                // The library scrolls with the window; a game's page fits the screen on desktop.
                className={`min-h-dvh flex flex-col bg-page text-fg ${openGame ? 'md:h-dvh md:overflow-hidden' : ''}`}
                onDragEnter={onDragEnter}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                // No pointer events come during a drag, so one means it's over, even if its end was missed.
                onPointerMove={dragging ? endDrag : undefined}
            >
                {openGame ? (
                    <div key={`game-${openGame.id}`} data-pad-back="back" className="flex-1 min-h-0 flex flex-col metro-enter" style={enterStyle}>
                        <GamePage
                            game={openGame}
                            tab={route.tab}
                            onTab={t => route.setTab(openGame.id, t)}
                            onBack={route.closeGame}
                            onPlay={handlePlay}
                            onEdit={edit => setPickerRequest({ edit })}
                            onDelete={deleteFromPage}
                            onUploadCover={h.handleUploadCover}
                            onResetCover={h.handleResetCover}
                            lastPlayedAt={lastPlayed[openGame.id]}
                            raEnabled={settings.raEnabled}
                            raHardcore={settings.raHardcore}
                            saveStatesEnabled={settings.saveStatesEnabled}
                        />
                    </div>
                ) : (
                    <div key="hub" data-pad-back={hub.view === 'settings' ? 'library' : undefined} className="flex-1 flex flex-col metro-enter" style={enterStyle}>
                        <HubHeader
                            view={hub.view}
                            onView={v => (v === 'settings' ? hub.showSettings() : hub.showLibrary())}
                            total={view.total}
                            search={search}
                            onSearch={setSearch}
                            onAddGame={handleAddGame}
                            onPickGame={lib.games.length ? pickGame : undefined}
                        />
                        <main
                            key={hub.view}
                            // A controller starts in the content, not on the header's links.
                            data-pad-default
                            className={`flex-1 pb-28 md:pb-0 ${tabSwitched ? 'metro-enter' : ''}`}
                            style={enterStyle}
                        >
                            {hub.view === 'library' ? (
                                <LibraryHub
                                    total={view.total}
                                    count={view.count}
                                    groups={view.groups}
                                    searchQuery={search}
                                    games={lib.games}
                                    recent={recent}
                                    achievements={{ enabled: settings.raEnabled, hardcore: settings.raHardcore }}
                                    onOpen={openTile}
                                    onPlay={handlePlay}
                                    onAddGame={handleAddGame}
                                />
                            ) : (
                                <SettingsPage settings={settings} section={hub.section} onSection={hub.showSettings} />
                            )}
                        </main>
                        {hub.view === 'library' && <AppBar onAddGame={handleAddGame} />}
                    </div>
                )}
            </div>

            {openGame && openGame.id === picked && <DuckVisit onDone={() => setPicked(null)} />}

            <DropOverlay visible={dragging} />

            <EmulatorView session={session} game={runningGame} />

            <AlertHost />
            <EmulatorNotification autoSaveIcon={settings.autoSaveIcon} autoLoadIcon={settings.autoLoadIcon} />

            {picker.shown && (
                <SystemPickerModal
                    isClosing={picker.isClosing}
                    request={picker.shown}
                    onClose={() => setPickerRequest(null)}
                    onPick={h.handlePickSystem}
                />
            )}
        </Boxes3D>
    );
}
