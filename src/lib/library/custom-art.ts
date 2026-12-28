import { useEffect, useState } from 'react';
import { readDreamcastTrack } from '@/lib/discs/dreamcast';
import { calculateAutoCoverArt } from '@/lib/library/cover-match';
import { getGameFile } from '@/lib/library/rom-storage';
import { opfsDir, removeByPrefix, writeFile } from '@/lib/storage/opfs';
import { isDreamcast } from '@/lib/systems';
import type { Game } from '@/types';

// Images the user uploads for a game's box live in OPFS beside the ROMs. The
// library record (localStorage, ~5 MB quota) keeps only a reference, like
// `custom-cover:<gameId>:<version>` — a base64 data URL there filled the quota
// after a few images and the library silently stopped persisting.

/** The sides of a box that can have the user's own image, and where a game's record keeps the reference to it. */
export const ART_FIELDS = { cover: 'coverArt', spine: 'spineArt', back: 'backArt' } as const satisfies Record<string, keyof Game>;
export type ArtSide = keyof typeof ART_FIELDS;
export const ART_SIDES = Object.keys(ART_FIELDS) as ArtSide[];

const REF = /^custom-(cover|spine|back):([^:]+):([^:]+)$/;
const refPrefix = (side: ArtSide, gameId: number | string) => `custom-${side}:${gameId}:`;
/** Covers came first, so their files don't say which side they are. */
const filePrefix = (side: ArtSide, gameId: number | string) => `${side === 'cover' ? '' : `${side}-`}${gameId}-`;

const getDir = opfsDir('covers');

export const isCustomArtRef = (src: string | undefined): src is string => !!src && REF.test(src);

// `custom-cover:12:1700000000000` ↔ `12-1700000000000`, and for a spine,
// `spine-12-1700000000000`. The version changes on every upload, so a replaced
// image gets a new src and a new object URL.
function fileNameForRef(ref: string): string {
    const [, side, gameId, version] = REF.exec(ref) ?? [];
    return filePrefix(side as ArtSide, gameId) + version;
}

// Object URLs by ref. Settled URLs are also kept synchronously so a remounted
// card renders its cover on the first frame instead of flashing a placeholder.
const pending = new Map<string, Promise<string | null>>();
const settled = new Map<string, string | null>();

function resolveCustomArt(ref: string): Promise<string | null> {
    let p = pending.get(ref);
    if (!p) {
        p = getDir()
            .then(dir => dir.getFileHandle(fileNameForRef(ref)))
            .then(handle => handle.getFile())
            .then(file => URL.createObjectURL(file))
            .catch(e => { console.warn('custom image unavailable:', ref, e); return null; })
            .then(url => { settled.set(ref, url); return url; });
        pending.set(ref, p);
    }
    return p;
}

function forgetArt(side: ArtSide, gameId: number): void {
    const prefix = refPrefix(side, gameId);
    for (const [ref, url] of settled) {
        if (!ref.startsWith(prefix)) continue;
        if (url) URL.revokeObjectURL(url);
        settled.delete(ref);
    }
    for (const ref of pending.keys()) {
        if (ref.startsWith(prefix)) pending.delete(ref);
    }
}

const removeArtFiles = async (side: ArtSide, gameId: number, keep?: string) =>
    removeByPrefix(await getDir(), filePrefix(side, gameId), keep);

/** Remove every image the user stored for a side of a game's box. */
export async function deleteCustomArt(side: ArtSide, gameId: number): Promise<void> {
    forgetArt(side, gameId);
    await removeArtFiles(side, gameId);
}

async function writeArt(side: ArtSide, gameId: number, version: number, image: Blob): Promise<string> {
    const ref = refPrefix(side, gameId) + version;
    await writeFile(await getDir(), fileNameForRef(ref), image);
    return ref;
}

/** Store `image` as the user's own for a side of the game's box, replacing any
 *  previous one, and return the reference to keep in its field (ART_FIELDS). */
export async function saveCustomArt(side: ArtSide, gameId: number, image: Blob): Promise<string> {
    const ref = await writeArt(side, gameId, Date.now(), image);
    forgetArt(side, gameId);
    // The new image already landed; a leftover old file only wastes space.
    await removeArtFiles(side, gameId, fileNameForRef(ref))
        .catch(e => console.warn('failed to remove old images:', e));
    return ref;
}

/**
 * Display URL for a `Game.coverArt` value (or `spineArt`, or `backArt`): remote
 * URLs pass through, references to the user's own images resolve to an object
 * URL. `undefined` while a reference is still resolving, `null` when there is
 * no image or its file is missing.
 */
function useCoverSrc(src: string | undefined): string | null | undefined {
    const [resolved, setResolved] = useState<{ ref: string; url: string | null } | null>(null);

    useEffect(() => {
        if (!isCustomArtRef(src) || settled.has(src)) return;
        let live = true;
        void resolveCustomArt(src).then(url => { if (live) setResolved({ ref: src, url }); });
        return () => { live = false; };
    }, [src]);

    if (!isCustomArtRef(src)) return src ?? null;
    if (settled.has(src)) return settled.get(src);
    return resolved?.ref === src ? resolved.url : undefined;
}

/** An image to render. */
export interface Cover {
    /** Null when there's none, or it failed to load, and undefined while that's still being found out. */
    src: string | null | undefined;
    /** For the image's error handler. */
    onError: () => void;
}

/** A `Game.coverArt` value, or another side's, as something to render. */
export function useCover(coverArt: string | undefined): Cover {
    const src = useCoverSrc(coverArt);
    const [failed, setFailed] = useState<string | null>();
    return { src: src && src === failed ? null : src, onError: () => setFailed(src) };
}

/** The first file of a Dreamcast game that says which it is. Its discs are often a file for each track, after one that lists them. */
async function findIdentifyingTrack(gameId: number, files: number): Promise<File | null> {
    for (let i = 0; i < files; i++) {
        const track = await getGameFile(gameId, i);
        if (track && await readDreamcastTrack(track)) return track;
    }
    return null;
}

/** The box art that goes with a stored game's file. Null when nothing matches. */
export async function findCover({ id, fileName, discNames, core }: Game): Promise<string | null> {
    const rom = core && (isDreamcast(core) && await findIdentifyingTrack(id, discNames?.length ?? 1) || await getGameFile(id));
    return rom ? calculateAutoCoverArt(rom, fileName || rom.name, core) : null;
}

/** Store a cover kept in the record as a data URL, as the first versions did. Returns its new reference. */
export const storeDataUrlCover = async (gameId: number, dataUrl: string): Promise<string> =>
    writeArt('cover', gameId, 0, await (await fetch(dataUrl)).blob());
