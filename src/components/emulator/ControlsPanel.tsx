'use client';

import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { BindingChip } from '@/components/emulator/BindingChip';
import { BindingCard, ControllerLayout, type PadButton } from '@/components/emulator/ControllerLayout';
import { ChipButton } from '@/components/ui/Button';
import { Pivot } from '@/components/ui/Pivot';
import { useBindingCapture, type CaptureTarget } from '@/hooks/useBindingCapture';
import type { InputBindings, KeyHotkey, PadHotkey } from '@/lib/ra/controls/bindings';
import { hasDevicePicker, type ControllerPort } from '@/lib/ra/controls/devices';
import { bindPad, findKey, unassignPad, unbindKey } from '@/lib/ra/controls/edit-bindings';
import { compactKey, padButtonName, padName, shortenGamepadId } from '@/lib/ra/controls/names';
import { buttonsVaryByDevice, getButtonsForCore } from '@/lib/ra/controls/schemes';
import { getControllerShape } from '@/lib/ra/controls/shapes';
import { getMaxPlayers } from '@/lib/ra/cores';

const HOTKEYS: { label: string; key: KeyHotkey; pad: PadHotkey }[] = [
    { label: 'menu', key: 'menuKey', pad: 'menuGamepad' },
    { label: 'fast-forward', key: 'fastForwardKey', pad: 'fastForwardGamepad' },
    { label: 'save state', key: 'saveStateKey', pad: 'saveStateGamepad' },
    { label: 'load state', key: 'loadStateKey', pad: 'loadStateGamepad' },
];

type Mode = 'keyboard' | 'controller' | 'hotkeys';
const MODES = (['keyboard', 'controller', 'hotkeys'] as const).map(key => ({ key, label: key }));

const HELP = {
    keyboard: 'Click a button, then press what you want for it. Right-click to clear it.',
    controller: 'Click a button, then press what you want for it. Right-click to clear it.',
    hotkeys: 'Shortcuts that work in any game. Click one to change it; right-click to clear it. Holding Select and Start together also opens the menu.',
} satisfies Record<Mode, string>;

/** What to do now, for the press that's waited for. */
function prompt(target: CaptureTarget, buttons: readonly PadButton[]): string {
    if (target.kind === 'assign') return 'Press any button on the controller to use. Esc goes back to automatic.';
    if (target.kind === 'hotkey-key' || target.kind === 'hotkey-pad') return 'Press the key or button to use. Esc cancels.';
    const name = buttons.find(b => b.id === target.button)?.label ?? 'that button';
    return target.kind === 'key'
        ? `Press the key for ${name}. Esc cancels.`
        : `Press the controller button for ${name}, or move a stick. Esc cancels.`;
}

const subscribeGamepads = (cb: () => void) => {
    window.addEventListener('gamepadconnected', cb);
    window.addEventListener('gamepaddisconnected', cb);
    return () => {
        window.removeEventListener('gamepadconnected', cb);
        window.removeEventListener('gamepaddisconnected', cb);
    };
};

/** The name of the pad in a slot; null when there's none. */
const useGamepadName = (index: number): string | null =>
    useSyncExternalStore(subscribeGamepads, () => navigator.getGamepads?.()[index]?.id ?? null);

interface ControlsPanelProps {
    bindings: InputBindings;
    onChange: (next: InputBindings) => void;
    core: string;
    controllerPorts: readonly ControllerPort[];
    onControllerDeviceChange: (port: number, deviceId: number) => void;
}

export function ControlsPanel({ bindings, onChange, core, controllerPorts, onControllerDeviceChange }: ControlsPanelProps) {
    const [player, setPlayer] = useState(0);
    const [mode, setMode] = useState<Mode>('keyboard');
    const { target, listen, cancel } = useBindingCapture(bindings, onChange);

    const maxPlayers = getMaxPlayers(core);
    const port = controllerPorts.find(p => p.port === player);
    const device = port?.currentDevice ?? null;
    const buttons = getButtonsForCore(core, device);

    // One button's tile, for whichever of keyboard and controller is showing.
    const tile = ({ id }: PadButton) => {
        const kind = mode === 'keyboard' ? 'key' : 'pad';
        const sources = bindings.gamepadBindings[player]?.[id] ?? [];
        return {
            binding: kind === 'key' ? compactKey(findKey(bindings, player, id)) : sources.map(padName).join('+') || null,
            listening: target?.kind === kind && target.button === id,
            onListen: () => listen({ kind, player, button: id }),
            onClear: () => onChange(kind === 'key' ? unbindKey(bindings, player, id) : bindPad(bindings, player, id, [])),
        };
    };

    return (
        <div className="@container flex flex-col gap-6 min-w-0">
            {/* As tall without the player buttons as with them, so the tabs stay put; and higher by the room that leaves above their text. */}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 min-h-9 -mt-1">
                <Pivot items={MODES} active={mode} onSelect={m => { setMode(m); cancel(); }} ariaLabel="Bindings" />
                {maxPlayers > 1 && mode !== 'hotkeys' && (
                    <div className="flex items-center gap-2" role="group" aria-label="Player">
                        <span className="text-sm text-subtle mr-1">player</span>
                        {Array.from({ length: maxPlayers }, (_, p) => (
                            <ChipButton key={p} onClick={() => { setPlayer(p); cancel(); }} active={player === p} aria-pressed={player === p} className="w-9">
                                {p + 1}
                            </ChipButton>
                        ))}
                    </div>
                )}
            </div>

            <p className={`text-sm min-h-5 ${target ? 'text-fg' : 'text-subtle'}`} aria-live="polite">
                {target ? prompt(target, buttons) : HELP[mode]}
            </p>

            {/* The controller type can decide what the keys do, too. */}
            {(mode === 'controller' || (mode === 'keyboard' && buttonsVaryByDevice(core))) && (
                // One line or two by the panel's width alone, not by what the buttons say, so they don't jump as that changes.
                <div className="flex flex-col @xl:flex-row gap-x-8 gap-y-3">
                    {mode === 'controller' && (
                        <PadPicker
                            player={player}
                            chosen={bindings.gamepadAssignment[player]}
                            listening={target?.kind === 'assign'}
                            onListen={() => listen({ kind: 'assign', player })}
                            onClear={() => onChange(unassignPad(bindings, player))}
                        />
                    )}
                    {port && port.devices.length > 1 && hasDevicePicker(core) && (
                        <DevicePicker port={port} onPick={id => onControllerDeviceChange(port.port, id)} />
                    )}
                </div>
            )}

            {mode === 'hotkeys' ? (
                <div key="hotkeys" className="grid @lg:grid-cols-2 gap-2">
                    {HOTKEYS.map(({ label, key, pad }, idx) => (
                        <BindingCard key={key} title={label} idx={idx}>
                            <div className="flex flex-wrap gap-x-6 gap-y-2">
                                <HotkeyChip
                                    source="keyboard"
                                    binding={compactKey(bindings[key])}
                                    listening={target?.kind === 'hotkey-key' && target.hotkey === key}
                                    onListen={() => listen({ kind: 'hotkey-key', hotkey: key })}
                                    onClear={() => onChange({ ...bindings, [key]: '' })}
                                />
                                <HotkeyChip
                                    source="controller"
                                    binding={padButtonName(bindings[pad])}
                                    listening={target?.kind === 'hotkey-pad' && target.hotkey === pad}
                                    onListen={() => listen({ kind: 'hotkey-pad', hotkey: pad })}
                                    onClear={() => onChange({ ...bindings, [pad]: -1 })}
                                />
                            </div>
                        </BindingCard>
                    ))}
                </div>
            ) : (
                <ControllerLayout key={`${mode}-${player}`} buttons={buttons} shape={getControllerShape(core, device)} tile={tile} />
            )}
        </div>
    );
}

/** A name in front of a choice, the same width as the others where they're under each other. */
function Choice({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm text-subtle w-9 @xl:w-auto shrink-0">{label}</span>
            {children}
        </div>
    );
}

/** Which controller a player uses. */
function PadPicker({ player, chosen, listening, onListen, onClear }: {
    player: number;
    /** The index of the one they chose. */
    chosen: number | undefined;
    listening: boolean;
    onListen: () => void;
    onClear: () => void;
}) {
    const id = useGamepadName(chosen ?? player);
    const name = id ? shortenGamepadId(id) : 'None';
    return (
        <Choice label="using">
            <BindingChip
                label={listening ? 'press a button…' : chosen === undefined ? `Auto · ${name}` : name}
                active={listening}
                onClick={onListen}
                onSecondary={onClear}
                secondaryLabel="automatic"
            />
        </Choice>
    );
}

/** The type of controller plugged into a port: a click goes to the next, a right-click to the one before. */
function DevicePicker({ port: { devices, currentDevice }, onPick }: { port: ControllerPort; onPick: (deviceId: number) => void }) {
    const at = Math.max(0, devices.findIndex(d => d.id === currentDevice));
    const step = (by: number) => onPick(devices[(at + by + devices.length) % devices.length].id);
    return (
        <Choice label="type">
            <BindingChip
                label={devices.find(d => d.id === currentDevice)?.name ?? 'Standard'}
                labels={devices.map(d => d.name)}
                active={false}
                onClick={() => step(1)}
                onSecondary={() => step(-1)}
                secondaryLabel="previous"
            />
        </Choice>
    );
}

function HotkeyChip({ source, binding, listening, onListen, onClear }: {
    source: string;
    binding: string | null;
    listening: boolean;
    onListen: () => void;
    onClear: () => void;
}) {
    return (
        <div className="flex items-center gap-2">
            <span className="text-xs text-subtle w-16">{source}</span>
            <BindingChip label={listening ? 'press…' : binding ?? 'none'} active={listening} onClick={onListen} onSecondary={onClear} />
        </div>
    );
}
