'use client';

import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
    NUM_PLAYERS, isPressed, sourceKey,
    type GamepadSource, type InputBindings, type KeyMap,
} from '@/lib/ra/input';
import { buttonsVaryByDevice, getButtonsForCore } from '@/lib/ra/control-schemes';
import { getMaxPlayers } from '@/lib/ra/cores';
import { hasDevicePicker, type ControllerPort } from '@/lib/ra/controllers';
import { Pivot } from '@/components/Pivot';
import { ChipButton } from '@/components/SettingsCard';
import { BindingChip } from '@/components/emulator/BindingRow';
import {
    BindingCard, ControllerLayout, compactKey, padButtonName, padName, type PadButton,
} from '@/components/emulator/ControllerLayout';
import { useSuspendPadNav } from '@/lib/gamepad/state';
import { readPads, type PadView } from '@/lib/gamepad/layout';

interface ControlsPanelProps {
    bindings: InputBindings;
    onChange: (next: InputBindings) => void;
    core: string;
    controllerPorts?: readonly ControllerPort[];
    onControllerDeviceChange?: (port: number, deviceId: number) => void;
}

type HotkeyKey = 'menuKey' | 'fastForwardKey' | 'saveStateKey' | 'loadStateKey';
type HotkeyGamepadKey = 'menuGamepad' | 'fastForwardGamepad' | 'saveStateGamepad' | 'loadStateGamepad';

interface SystemHotkey {
    keyboard: HotkeyKey;
    gamepad: HotkeyGamepadKey;
    label: string;
}

const SYSTEM_HOTKEYS: SystemHotkey[] = [
    { keyboard: 'menuKey',        gamepad: 'menuGamepad',        label: 'pause menu' },
    { keyboard: 'fastForwardKey', gamepad: 'fastForwardGamepad', label: 'fast-forward' },
    { keyboard: 'saveStateKey',   gamepad: 'saveStateGamepad',   label: 'save state' },
    { keyboard: 'loadStateKey',   gamepad: 'loadStateGamepad',   label: 'load state' },
];

type Mode = 'keyboard' | 'controller' | 'hotkeys';
const MODES: { key: Mode; label: string }[] = [
    { key: 'keyboard', label: 'keyboard' },
    { key: 'controller', label: 'controller' },
    { key: 'hotkeys', label: 'hotkeys' },
];

/** Threshold a stick axis must cross (from its capture baseline) to be added to a binding. */
const CAPTURE_AXIS_TRIGGER = 0.6;

function findKeyForButton(keyMap: KeyMap, retroId: number, player: number): string | null {
    for (const [code, bind] of Object.entries(keyMap)) {
        if (bind.player === player && bind.button === retroId) return code;
    }
    return null;
}

/** keyMap without the key bound to (player, retroId), and without `alsoCode`. */
function unbindKey(keyMap: KeyMap, player: number, retroId: number, alsoCode?: string): KeyMap {
    const next = { ...keyMap };
    for (const [c, bind] of Object.entries(next)) {
        if (c === alsoCode || (bind.player === player && bind.button === retroId)) delete next[c];
    }
    return next;
}

/** Bindings with player's gamepad sources for retroId replaced (or cleared when null). */
function withGamepadSources(
    bindings: InputBindings, player: number, retroId: number, sources: GamepadSource[] | null,
): InputBindings {
    const inner = { ...(bindings.gamepadBindings?.[player] ?? {}) };
    if (sources) inner[retroId] = sources;
    else delete inner[retroId];
    return { ...bindings, gamepadBindings: { ...(bindings.gamepadBindings ?? {}), [player]: inner } };
}

function shortenGamepadId(id: string): string {
    const cleaned = id.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    return cleaned.length > 32 ? cleaned.slice(0, 31) + '…' : cleaned;
}

function gamepadAssignmentLabel(
    assignment: Record<number, number> | undefined,
    player: number,
    pads: (Gamepad | null)[],
): string {
    const explicit = assignment?.[player];
    const pad = pads[explicit ?? player];
    if (pad) {
        const name = shortenGamepadId(pad.id);
        return explicit === undefined ? `Auto · ${name}` : name;
    }
    return explicit === undefined ? 'Auto · None' : 'None';
}

// When user assigns player P to gamepad N, swap any player who currently uses N
// (explicitly or by default) into P's previous slot, so each player owns one pad.
function applyAssignmentSwap(
    current: Record<number, number>,
    player: number,
    newIdx: number,
): Record<number, number> {
    const next = { ...current };
    const previous = current[player] ?? player;
    for (let p = 0; p < NUM_PLAYERS; p++) {
        if (p === player) continue;
        if ((current[p] ?? p) === newIdx) next[p] = previous;
    }
    next[player] = newIdx;
    return next;
}

export const ControlsPanel = memo(({
    bindings, onChange, core, controllerPorts, onControllerDeviceChange,
}: ControlsPanelProps) => {
    const [selectedPlayer, setSelectedPlayer] = useState(0);
    const [mode, setMode] = useState<Mode>('keyboard');

    const [gamepads, setGamepads] = useState<(Gamepad | null)[]>([]);
    useEffect(() => {
        const refresh = () => setGamepads(Array.from(navigator.getGamepads?.() ?? []));
        refresh();
        window.addEventListener('gamepadconnected', refresh);
        window.addEventListener('gamepaddisconnected', refresh);
        return () => {
            window.removeEventListener('gamepadconnected', refresh);
            window.removeEventListener('gamepaddisconnected', refresh);
        };
    }, []);

    const [listening, setListening] = useState<
        | { kind: 'pad'; retroId: number; player: number }
        | { kind: 'gamepad'; retroId: number; player: number }
        | { kind: 'hotkey'; key: HotkeyKey }
        | { kind: 'hotkey-gamepad'; key: HotkeyGamepadKey }
        | { kind: 'assign'; player: number }
        | null
    >(null);

    // Listening for a controller button: the next press is the binding, so it
    // mustn't also move around the panel.
    const capturingPad = listening?.kind === 'gamepad' || listening?.kind === 'hotkey-gamepad' || listening?.kind === 'assign';
    useSuspendPadNav(capturingPad);

    const selectPlayer = (p: number) => {
        setSelectedPlayer(p);
        setListening(null);
    };

    const maxPlayers = getMaxPlayers(core);

    const handleClearAssignment = useCallback((player: number) => {
        const nextAssignment = { ...(bindings.gamepadAssignment ?? {}) };
        delete nextAssignment[player];
        onChange({ ...bindings, gamepadAssignment: nextAssignment });
    }, [bindings, onChange]);

    // Keyboard listener — pad / hotkey kinds; Esc cancels (or resets to Auto for 'assign').
    useEffect(() => {
        if (!listening) return;

        const onKey = (e: KeyboardEvent) => {
            const target = listening;
            const code = e.code;

            if (code === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                if (target.kind === 'assign') handleClearAssignment(target.player);
                setListening(null);
                return;
            }
            if (target.kind === 'gamepad' || target.kind === 'assign' || target.kind === 'hotkey-gamepad') return;

            e.preventDefault();
            e.stopPropagation();

            if (target.kind === 'pad') {
                const keyMap = unbindKey(bindings.keyMap, target.player, target.retroId, code);
                keyMap[code] = { player: target.player, button: target.retroId };
                onChange({ ...bindings, keyMap });
            } else {
                onChange({ ...bindings, [target.key]: code });
            }
            setListening(null);
        };

        window.addEventListener('keydown', onKey, { capture: true });
        return () => window.removeEventListener('keydown', onKey, { capture: true });
    }, [listening, bindings, onChange, handleClearAssignment]);

    useEffect(() => {
        if (!listening) return;
        const kind = listening.kind;
        if (kind !== 'gamepad' && kind !== 'hotkey-gamepad' && kind !== 'assign') return;

        let raf = 0;
        let baseline: ({ buttons: boolean[]; axes: number[] } | null)[] | null = null;
        let chord: { pad: number; sources: Map<string, GamepadSource> } | null = null;

        const sourceActive = (pad: PadView, s: GamepadSource): boolean =>
            s.kind === 'button'
                ? isPressed(pad, s.index)
                : (pad.axes[s.axis] ?? 0) * s.sign >= CAPTURE_AXIS_TRIGGER;

        const addToChord = (padIdx: number, src: GamepadSource): void => {
            if (!chord) chord = { pad: padIdx, sources: new Map() };
            if (chord.pad === padIdx) chord.sources.set(sourceKey(src), src);
        };

        const tick = () => {
            // Captured in the standard layout the game reads pads in (and names them by).
            const pads = readPads();
            if (!baseline) {
                baseline = pads.map(pad => pad ? {
                    buttons: pad.buttons.map(b => b.pressed || b.value > 0.5),
                    axes: Array.from(pad.axes),
                } : null);
            }

            const target = listening;

            for (let p = 0; p < pads.length; p++) {
                const pad = pads[p];
                if (!pad) continue;
                const base = baseline[p] ?? (baseline[p] = {
                    buttons: pad.buttons.map(() => false),
                    axes: Array.from(pad.axes),
                });

                for (let i = 0; i < pad.buttons.length; i++) {
                    const pressed = isPressed(pad, i);
                    if (pressed && !base.buttons[i]) {
                        if (target.kind === 'hotkey-gamepad') {
                            onChange({ ...bindings, [target.key]: i });
                            setListening(null);
                            return;
                        }
                        if (target.kind === 'assign') {
                            onChange({
                                ...bindings,
                                gamepadAssignment: applyAssignmentSwap(
                                    bindings.gamepadAssignment ?? {}, target.player, p,
                                ),
                            });
                            setListening(null);
                            return;
                        }
                        addToChord(p, { kind: 'button', index: i });
                    }
                    base.buttons[i] = pressed;
                }

                if (target.kind !== 'gamepad') continue;

                for (let i = 0; i < pad.axes.length; i++) {
                    const delta = pad.axes[i] - base.axes[i];
                    if (delta >=  CAPTURE_AXIS_TRIGGER) addToChord(p, { kind: 'axis', axis: i, sign:  1 });
                    if (-delta >= CAPTURE_AXIS_TRIGGER) addToChord(p, { kind: 'axis', axis: i, sign: -1 });
                }
            }

            // Commit once every source in the chord has been released.
            if (target.kind === 'gamepad' && chord && chord.sources.size > 0) {
                const pad = pads[chord.pad];
                const stillHeld = !!pad && Array.from(chord.sources.values()).some(s => sourceActive(pad, s));
                if (!stillHeld) {
                    onChange(withGamepadSources(bindings, target.player, target.retroId, [...chord.sources.values()]));
                    setListening(null);
                    return;
                }
            }

            raf = requestAnimationFrame(tick);
        };

        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [listening, bindings, onChange]);

    const assignListening = listening?.kind === 'assign' && listening.player === selectedPlayer;

    const portForPlayer = controllerPorts?.find(p => p.port === selectedPlayer);
    // Mirror the runtime's current device locally so the chip label updates
    // immediately on click — the runtime stores the choice but doesn't push
    // back into React state.
    const [deviceOverride, setDeviceOverride] = useState<Record<number, number>>({});
    const currentDeviceId = portForPlayer
        ? deviceOverride[portForPlayer.port] ?? portForPlayer.currentDevice
        : null;
    const currentDevice = portForPlayer?.devices.find(d => d.id === currentDeviceId);
    const availableButtons = useMemo(() => getButtonsForCore(core, currentDeviceId), [core, currentDeviceId]);
    const cycleDevice = (step: 1 | -1) => {
        if (!portForPlayer || !onControllerDeviceChange) return;
        const { devices, port } = portForPlayer;
        if (devices.length < 2) return;
        const idx = devices.findIndex(d => d.id === currentDeviceId);
        const nextIdx = ((idx < 0 ? 0 : idx) + step + devices.length) % devices.length;
        const nextId = devices[nextIdx].id;
        onControllerDeviceChange(port, nextId);
        setDeviceOverride(prev => ({ ...prev, [port]: nextId }));
    };

    const changeMode = (m: Mode) => {
        setMode(m);
        setListening(null);
    };

    // One button's tile, for whichever of keyboard and controller is showing.
    const tileFor = (b: PadButton) => {
        if (mode === 'keyboard') {
            const listeningHere = listening?.kind === 'pad' && listening.retroId === b.id && listening.player === selectedPlayer;
            return {
                binding: compactKey(findKeyForButton(bindings.keyMap, b.id, selectedPlayer) ?? undefined),
                listening: listeningHere,
                onListen: () => setListening({ kind: 'pad', retroId: b.id, player: selectedPlayer }),
                onClear: () => onChange({ ...bindings, keyMap: unbindKey(bindings.keyMap, selectedPlayer, b.id) }),
            };
        }
        const sources = bindings.gamepadBindings?.[selectedPlayer]?.[b.id] ?? [];
        const listeningHere = listening?.kind === 'gamepad' && listening.retroId === b.id && listening.player === selectedPlayer;
        return {
            binding: sources.length ? sources.map(padName).join('+') : null,
            listening: listeningHere,
            onListen: () => setListening({ kind: 'gamepad', retroId: b.id, player: selectedPlayer }),
            onClear: () => onChange(withGamepadSources(bindings, selectedPlayer, b.id, null)),
        };
    };

    const listeningLabel = (() => {
        if (!listening) return null;
        if (listening.kind === 'pad' || listening.kind === 'gamepad') {
            const name = availableButtons.find(b => b.id === listening.retroId)?.label ?? 'that button';
            return listening.kind === 'pad'
                ? `Press the key for ${name}. Esc cancels.`
                : `Press the controller button for ${name}, or move a stick. Esc cancels.`;
        }
        if (listening.kind === 'assign') return 'Press any button on the controller to use. Esc goes back to automatic.';
        return 'Press the key or button to use. Esc cancels.';
    })();

    return (
        <div className="flex flex-col gap-6 min-w-0">
            {/* As tall without the player buttons as with them, so the tabs stay put; and higher by the room that leaves above their text. */}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 min-h-9 -mt-1">
                <Pivot items={MODES} active={mode} onSelect={changeMode} ariaLabel="Bindings" />
                {maxPlayers > 1 && mode !== 'hotkeys' && (
                    <div className="flex items-center gap-2" role="group" aria-label="Player">
                        <span className="text-sm text-subtle mr-1">player</span>
                        {Array.from({ length: maxPlayers }, (_, p) => (
                            <ChipButton key={p} onClick={() => selectPlayer(p)} active={selectedPlayer === p} aria-pressed={selectedPlayer === p} className="w-9">
                                {p + 1}
                            </ChipButton>
                        ))}
                    </div>
                )}
            </div>

            <p className={`text-sm min-h-5 ${listeningLabel ? 'text-fg' : 'text-subtle'}`} aria-live="polite">
                {listeningLabel ?? (mode === 'hotkeys'
                    ? 'Shortcuts that work in any game. Click one to change it; right-click to clear it. Holding Select and Start together also opens the pause menu.'
                    : 'Click a button, then press what you want for it. Right-click to clear it.')}
            </p>

            {/* The controller type can decide what the keys do, too. */}
            {(mode === 'controller' || (mode === 'keyboard' && buttonsVaryByDevice(core))) && (
                // One line or two by the panel's width alone, not by what the buttons say, so they don't jump as that changes.
                <div className="@container"><div className="flex flex-col @xl:flex-row gap-x-8 gap-y-3">
                    {mode === 'controller' && <div className="flex items-center gap-3 min-w-0">
                        <span className="text-sm text-subtle w-9 @xl:w-auto shrink-0">using</span>
                        <BindingChip
                            label={assignListening
                                ? 'press a button…'
                                : gamepadAssignmentLabel(bindings.gamepadAssignment, selectedPlayer, gamepads)}
                            active={assignListening}
                            onClick={() => setListening({ kind: 'assign', player: selectedPlayer })}
                            onContextMenu={e => { e.preventDefault(); handleClearAssignment(selectedPlayer); }}
                            secondaryLabel="automatic"
                        />
                    </div>}
                    {portForPlayer && portForPlayer.devices.length > 1 && hasDevicePicker(core) && (
                        <div className="flex items-center gap-3 @xl:shrink-0">
                            <span className="text-sm text-subtle w-9 @xl:w-auto shrink-0">type</span>
                            <BindingChip
                                label={currentDevice?.name ?? 'Standard'}
                                labels={portForPlayer.devices.map(d => d.name)}
                                active={false}
                                onClick={() => cycleDevice(1)}
                                onContextMenu={e => { e.preventDefault(); cycleDevice(-1); }}
                                secondaryLabel="previous"
                            />
                        </div>
                    )}
                </div></div>
            )}

            {mode === 'hotkeys' ? (
                <div key="hotkeys" className="grid sm:grid-cols-2 gap-2 max-w-[38rem]">
                    {SYSTEM_HOTKEYS.map((hk, idx) => {
                        const kbActive = listening?.kind === 'hotkey' && listening.key === hk.keyboard;
                        const gpActive = listening?.kind === 'hotkey-gamepad' && listening.key === hk.gamepad;
                        return (
                            <BindingCard key={hk.keyboard} title={hk.label} idx={idx}>
                                <div className="flex flex-wrap gap-x-6 gap-y-2">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs text-subtle w-16">keyboard</span>
                                        <BindingChip
                                            label={kbActive ? 'press…' : compactKey(bindings[hk.keyboard]) ?? 'none'}
                                            active={kbActive}
                                            onClick={() => setListening({ kind: 'hotkey', key: hk.keyboard })}
                                            // Store the cleared state as '' rather than deleting the key:
                                            // loadStoredBindings falls back to the default for a missing key,
                                            // so a deleted hotkey would come back on the next reload.
                                            onContextMenu={e => { e.preventDefault(); onChange({ ...bindings, [hk.keyboard]: '' }); }}
                                        />
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs text-subtle w-16">controller</span>
                                        <BindingChip
                                            label={gpActive ? 'press…' : padButtonName(bindings[hk.gamepad]) ?? 'none'}
                                            active={gpActive}
                                            onClick={() => setListening({ kind: 'hotkey-gamepad', key: hk.gamepad })}
                                            onContextMenu={e => { e.preventDefault(); onChange({ ...bindings, [hk.gamepad]: -1 }); }}
                                        />
                                    </div>
                                </div>
                            </BindingCard>
                        );
                    })}
                </div>
            ) : (
                <ControllerLayout key={`${mode}-${selectedPlayer}`} buttons={availableButtons} tile={tileFor} />
            )}
        </div>
    );
});

ControlsPanel.displayName = 'ControlsPanel';
