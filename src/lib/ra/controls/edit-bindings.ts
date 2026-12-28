import { NUM_PLAYERS, type GamepadSource, type InputBindings } from '@/lib/ra/controls/bindings';
import { omit } from '@/lib/utils';

// Changes to the bindings, each giving new ones. `button` is a retropad id.

/** The key bound to a player's button. */
export const findKey = ({ keyMap }: InputBindings, player: number, button: number): string | undefined =>
    Object.keys(keyMap).find(code => keyMap[code].player === player && keyMap[code].button === button);

export function unbindKey(bindings: InputBindings, player: number, button: number): InputBindings {
    const others = Object.entries(bindings.keyMap).filter(([, bind]) => bind.player !== player || bind.button !== button);
    return { ...bindings, keyMap: Object.fromEntries(others) };
}

/** Bind a key to a button, in place of the one it had, and of what the key did. */
export function bindKey(bindings: InputBindings, player: number, button: number, code: string): InputBindings {
    const { keyMap } = unbindKey(bindings, player, button);
    return { ...bindings, keyMap: { ...keyMap, [code]: { player, button } } };
}

/** Bind pad inputs to a button, or with none, clear it. */
export function bindPad(bindings: InputBindings, player: number, button: number, sources: GamepadSource[]): InputBindings {
    const binding = bindings.gamepadBindings[player] ?? {};
    return {
        ...bindings,
        gamepadBindings: {
            ...bindings.gamepadBindings,
            [player]: sources.length ? { ...binding, [button]: sources } : omit(binding, button),
        },
    };
}

/** Have a player use a pad. Whoever used it, by choice or by default, gets the one the player had, so each has their own. */
export function assignPad(bindings: InputBindings, player: number, pad: number): InputBindings {
    const current = bindings.gamepadAssignment;
    const next = { ...current, [player]: pad };
    for (let p = 0; p < NUM_PLAYERS; p++) {
        if (p !== player && (current[p] ?? p) === pad) next[p] = current[player] ?? player;
    }
    return { ...bindings, gamepadAssignment: next };
}

/** Back to the pad a player gets by default. */
export const unassignPad = (bindings: InputBindings, player: number): InputBindings =>
    ({ ...bindings, gamepadAssignment: omit(bindings.gamepadAssignment, player) });
