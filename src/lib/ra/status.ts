import type { ControllerPort } from '@/lib/ra/controls/devices';
import type { TextRequest } from '@/lib/ra/n3ds/keyboard';

/** 'error' is when the game couldn't start, 'crashed' when it had. */
type EmulatorPhase = 'idle' | 'loading-core' | 'booting' | 'running' | 'error' | 'crashed';

/** What the page shows of a game being played (GameSession). */
export interface SessionStatus {
    phase: EmulatorPhase;
    paused: boolean;
    error: string | null;
    /** The running game's gameBaseName. */
    game: string | null;
    title: string | null;
    system: string | null;
    libretroCore: string | null;
    /** Where that core's source is. Null until it's loaded. */
    coreRepo: string | null;
    /** Save states are on for this session (else Save/Load State are hidden). */
    statesEnabled: boolean;
    /** What the game wants typed in, while it waits for that. */
    textRequest: TextRequest | null;
    controllerPorts: readonly ControllerPort[];
}

export const IDLE_STATUS: SessionStatus = {
    phase: 'idle', paused: false, error: null,
    game: null, title: null, system: null, libretroCore: null, coreRepo: null,
    statesEnabled: true, textRequest: null, controllerPorts: [],
};
