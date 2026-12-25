import { loadJSON, saveJSON } from '@/lib/local-storage';
import { createListeners } from '@/lib/utils';

const STORAGE_KEY = 'ra_volume_v1';

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** The player's volume. Read from storage when it's first needed, as there's none on the server. */
let sound: { volume: number; muted: boolean } | null = null;

function getSound() {
    if (sound) return sound;
    const { volume, muted } = loadJSON<{ volume?: number; muted?: boolean }>(STORAGE_KEY, {});
    return sound = { volume: typeof volume === 'number' ? clamp01(volume) : 0.5, muted: muted === true };
}

const gainOf = ({ volume, muted }: { volume: number; muted: boolean }) => muted ? 0 : volume;

const gainNodes = new Set<GainNode>();
const listeners = createListeners();
export const { subscribe } = listeners;

let patched = false;

/**
 * Have the volume apply to every core, though none knows of it: each makes an
 * AudioContext of its own, whose sound then goes through a gain node of ours.
 */
export function ensureAudioPatch(): void {
    if (patched) return;
    patched = true;
    window.AudioContext = class extends AudioContext {
        constructor(options?: AudioContextOptions) {
            super(options);
            const gain = this.createGain();
            gain.gain.value = gainOf(getSound());
            gain.connect(this.destination);
            gainNodes.add(gain);
            // From here on, what's connected to the speakers goes through it.
            Object.defineProperty(this, 'destination', { value: gain });
        }
    };
}

export const getVolume = (): number => getSound().volume;
export const isMuted = (): boolean => getSound().muted;

function setSound(next: { volume: number; muted: boolean }): void {
    sound = next;
    for (const node of gainNodes) node.gain.value = gainOf(next);
    saveJSON(STORAGE_KEY, next);
    listeners.emit();
}

/** Turning it up also unmutes. */
export function setVolume(v: number): void {
    const volume = clamp01(v);
    setSound({ volume, muted: volume > 0 ? false : isMuted() });
}

export const setMuted = (muted: boolean): void => setSound({ volume: getVolume(), muted });
