import { useEffect, useState } from 'react';
import { datSystem } from '@/lib/files';
import { gameSaveName, titleKey } from '@/lib/utils';
import type { Game } from '@/types';

/** Scans of games' boxes, from the LaunchBox Games Database. public/boxes says where they are (see scripts/boxes/build.mjs). */
const IMAGES = 'https://images.launchbox-app.com/';

type Region = 'u' | 'e' | 'j';
type Index = Record<string, Partial<Record<Region, string | string[]> & { l: string }>>;

/** Which side of the box: folders in public/boxes. */
type Part = 'fronts' | 'spines' | 'backs';

export interface BoxArt {
    /** Best first. */
    scans: string[];
    /** For a side that has to be drawn. */
    logo: string | null;
}

const NONE: BoxArt = { scans: [], logo: null };

const indexes = new Map<string, Promise<Index>>();

function loadIndex(part: Part, system: string): Promise<Index> {
    const url = `/boxes/${part}/${encodeURIComponent(datSystem(system))}.json`;
    let index = indexes.get(url);
    if (!index) {
        index = fetch(url)
            .then(res => res.ok ? res.json() as Promise<Index> : {})
            .catch(() => { indexes.delete(url); return {}; }); // Offline, say. The next box asks again.
        indexes.set(url, index);
    }
    return index;
}

/** The boxes that go with a cover, from the regions in its name: an American one with a European side passes, not with a Japanese one. */
function regionsOf(name: string): Region[] {
    if (/\([^()]*\b(USA|World|Canada)\b/.test(name)) return ['u', 'e'];
    if (/\([^()]*\bJapan\b/.test(name)) return ['j'];
    if (/\([^()]*\b(Europe|UK|Australia|Germany|France|Spain|Italy|Netherlands|Sweden)\b/.test(name)) return ['e', 'u'];
    return ['u', 'e'];
}

async function findBoxArt(part: Part, system: string, name: string): Promise<BoxArt> {
    const entry = (await loadIndex(part, system))[titleKey(name)];
    if (!entry) return NONE;
    const scans = regionsOf(name).flatMap(r => entry[r] ?? []);
    return { scans: scans.map(file => IMAGES + file), logo: entry.l ? IMAGES + entry.l : null };
}

/** One side of a game's box, by the name its cover was found under, else its file's. Undefined until
 *  that's looked up, and with no `part`, when it isn't. */
export function useBoxArt(game: Game, part: Part | null): BoxArt | undefined {
    const system = game.genre;
    const cover = game.autoCoverArt?.match(/\/Named_Boxarts\/(.+)\.png$/)?.[1];
    const name = cover ? decodeURIComponent(cover) : gameSaveName(game);
    const wanted = `${part}/${system}/${name}`;
    const [found, setFound] = useState<{ wanted: string; art: BoxArt } | null>(null);
    useEffect(() => {
        if (!part) return;
        let current = true;
        void findBoxArt(part, system, name).then(art => { if (current) setFound({ wanted, art }); });
        return () => { current = false; };
    }, [part, system, name, wanted]);
    return found?.wanted === wanted ? found.art : undefined;
}
