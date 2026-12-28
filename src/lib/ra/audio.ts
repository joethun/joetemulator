import { isObject } from '@/lib/storage/local-storage';
import { createPersisted } from '@/lib/storage/persisted';

interface Sound { volume: number; muted: boolean }

const DEFAULT_VOLUME = 0.5;

const sound = createPersisted<Sound>('ra_volume_v1', stored => {
    const { volume, muted } = isObject(stored) ? stored : {};
    return { volume: typeof volume === 'number' ? Math.max(0, Math.min(1, volume)) : DEFAULT_VOLUME, muted: muted === true };
});

const gainOf = ({ volume, muted }: Sound) => (muted ? 0 : volume);

const gainNodes = new Set<GainNode>();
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
            gain.gain.value = gainOf(sound.get());
            gain.connect(this.destination);
            gainNodes.add(gain);
            // From here on, what's connected to the speakers goes through it.
            Object.defineProperty(this, 'destination', { value: gain });
        }
    };
}

export const useSoundOn = (): boolean => gainOf(sound.use()) > 0;

export function setSoundOn(on: boolean): void {
    const { volume } = sound.get();
    sound.set({ volume: on ? volume || DEFAULT_VOLUME : volume, muted: !on });
    for (const node of gainNodes) node.gain.value = gainOf(sound.get());
}
