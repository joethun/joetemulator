'use client';

import { use, useEffect, useState } from 'react';
import { browser } from 'react-dom';
import { EmulatorView } from '@/components/emulator/EmulatorView';
import { SaveNotice } from '@/components/emulator/SaveNotice';
import { GamePage } from '@/components/game/GamePage';
import { DropOverlay } from '@/components/library/DropOverlay';
import { DuckVisit } from '@/components/library/DuckPicker';
import { AppBar, HubHeader, LIBRARY_SEARCH_ID } from '@/components/library/HubHeader';
import { LibraryHub } from '@/components/library/LibraryHub';
import { SystemPickerModal } from '@/components/library/SystemPickerModal';
import { SettingsPage } from '@/components/settings/SettingsPage';
import { AlertHost } from '@/components/ui/Alert';
import { confirmAction } from '@/components/ui/ConfirmDialog';
import { useEmulator } from '@/hooks/useEmulator';
import { useFileDrop } from '@/hooks/useFileDrop';
import { useGameList } from '@/hooks/useGameList';
import { useGamePick } from '@/hooks/useGamePick';
import { useGameRoute, useHubRoute, type GameTab } from '@/hooks/useGameRoute';
import { usePlayTimer } from '@/hooks/usePlayTimer';
import { usePresence } from '@/hooks/usePresence';
import { useScreenMotion } from '@/hooks/useScreenMotion';
import { useUploads } from '@/hooks/useUploads';
import { useWindowEvent } from '@/hooks/useWindowEvent';
import { selectFiles } from '@/lib/files/pick';
import { gameSaveName } from '@/lib/library/game';
import { changeSystem, deleteGame, upgradeLibrary, useGames } from '@/lib/library/library';
import { toGameSpec } from '@/lib/library/play';
import type { SlotRef } from '@/lib/saves/store';
import { useSettings } from '@/lib/settings';
import { accentCss } from '@/lib/theme';
import type { Game, PickerRequest } from '@/types';

export function App() {
    use(browser("The library and the settings are in the browser's storage."));

    const { accent } = useSettings();
    const games = useGames();
    useEffect(() => { void upgradeLibrary(); }, []);

    const [search, setSearch] = useState('');
    const [pickerRequest, setPickerRequest] = useState<PickerRequest | null>(null);
    const picker = usePresence(pickerRequest);
    const { uploads, addFiles, upload } = useUploads(add => setPickerRequest({ add }));
    const drop = useFileDrop(addFiles);
    const list = useGameList(games, uploads, search);

    const session = useEmulator();
    const { game: running, phase, paused } = session.status;
    const runningGame = running ? games.find(g => gameSaveName(g) === running) : undefined;
    usePlayTimer(runningGame?.id, phase === 'running' && !paused);

    const route = useGameRoute();
    const hub = useHubRoute();
    const openGame = games.find(g => g.id === route.gameId);
    const duck = useGamePick(openGame?.id);
    const { enterStyle, tabSwitched } = useScreenMotion(openGame?.id, hub.view);
    const inLibrary = !openGame && hub.view === 'library';

    useWindowEvent('keydown', e => {
        if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return;
        const input = document.getElementById(LIBRARY_SEARCH_ID);
        if (!(input instanceof HTMLInputElement)) return;
        e.preventDefault();
        input.focus();
        input.select();
    }, inLibrary);

    // Esc (and a controller's B, which sends it) steps back toward the library:
    // from a game's page, or from settings. Panels and menus answer it first;
    // while a game runs it's the emulator's.
    useWindowEvent('keydown', e => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        if (openGame) route.closeGame();
        else hub.showLibrary();
    }, !inLibrary && phase === 'idle');

    const chooseFiles = async () => {
        try { await addFiles(await selectFiles()); }
        catch (e) { console.error('adding files failed:', e); }
    };

    const play = (game: Game, slot?: SlotRef) => session.start(() => toGameSpec(game, slot));

    // Not inline below: tiles only re-render when these change, and an inline
    // function would be a new one on every keystroke in the search box.
    const openTile = (game: Game, tab?: GameTab) => route.openGame(game.id, tab);

    // Not if a game was started while the duck was thinking.
    const pickGame = () => { if (phase === 'idle') route.openGame(duck.pick()); };

    const deleteFromPage = async (game: Game) => {
        const ok = await confirmAction({
            eyebrow: game.title,
            title: 'delete this game?',
            message: 'The game and its saves will be removed from this browser.',
            confirmLabel: 'delete',
            danger: true,
        });
        if (!ok) return;
        await deleteGame(game);
        route.closeGame();
    };

    /** The system picker's answer. */
    const pickSystem = ({ add, edit }: PickerRequest, core: string) => {
        if (!edit) for (const item of add) void upload(item, core);
        else if (edit.core !== core) void changeSystem(edit, core);
    };

    return (
        <>
            <style dangerouslySetInnerHTML={{ __html: accentCss(accent) }} />

            <div
                // The library scrolls with the window; a game's page fits the screen on desktop.
                // Clipped, or what slides in would make the page wider than a phone's screen.
                className={`min-h-dvh flex flex-col overflow-x-clip bg-page text-fg ${openGame ? 'md:h-dvh md:overflow-hidden' : ''}`}
                {...drop.props}
            >
                {openGame ? (
                    <div key={`game-${openGame.id}`} data-pad-back="back" className="flex-1 min-h-0 flex flex-col metro-enter" style={enterStyle}>
                        <GamePage
                            game={openGame}
                            tab={route.tab}
                            onTab={t => route.setTab(openGame.id, t)}
                            onBack={route.closeGame}
                            onPlay={play}
                            onEdit={edit => setPickerRequest({ edit })}
                            onDelete={deleteFromPage}
                        />
                    </div>
                ) : (
                    <div key="hub" data-pad-back={hub.view === 'settings' ? 'library' : undefined} className="flex-1 flex flex-col metro-enter" style={enterStyle}>
                        <HubHeader
                            view={hub.view}
                            onView={v => (v === 'settings' ? hub.showSettings() : hub.showLibrary())}
                            total={list.total}
                            search={search}
                            onSearch={setSearch}
                            onAddGame={chooseFiles}
                            onPickGame={games.length ? pickGame : undefined}
                        />
                        <main
                            key={hub.view}
                            // A controller starts in the content, not on the header's links.
                            data-pad-default
                            className={`flex-1 pb-28 md:pb-0 ${tabSwitched ? 'metro-enter' : ''}`}
                            style={enterStyle}
                        >
                            {hub.view === 'library'
                                ? <LibraryHub {...list} games={games} searchQuery={search} onOpen={openTile} onPlay={play} onAddGame={chooseFiles} />
                                : <SettingsPage section={hub.section} onSection={hub.showSettings} />}
                        </main>
                    </div>
                )}
                {/* Not in the screen that slides in: while it moves, the bar would be fixed to it instead of the window. */}
                {inLibrary && <AppBar onAddGame={chooseFiles} />}
            </div>

            {openGame && openGame.id === duck.picked && <DuckVisit onDone={duck.done} />}

            <DropOverlay visible={drop.dragging} />

            <EmulatorView session={session} game={runningGame} />

            <AlertHost />
            <SaveNotice />

            {picker.shown && (
                <SystemPickerModal
                    isClosing={picker.isClosing}
                    request={picker.shown}
                    onClose={() => setPickerRequest(null)}
                    onPick={pickSystem}
                />
            )}
        </>
    );
}
