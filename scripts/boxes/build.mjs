/**
 * Builds public/boxes, which says where the scans of games' boxes are, from the
 * LaunchBox Games Database (https://gamesdb.launchbox-app.com). Download its
 * Metadata.zip, then, with Node 24 or later:
 *
 *     unzip -p Metadata.zip Metadata.xml | node scripts/boxes/build.mjs
 *
 * In fronts, spines and backs, one file per system in public/dats, with only
 * the games listed there:
 *
 *     { "<titleKey>": { "u": "<scan>", "e": "<scan>", "j": "<scan>", "l": "<logo>" } }
 *
 * u, e and j are of the American, European and Japanese boxes. For fronts each
 * is a list: there are many editions, and the app picks the one whose cover it
 * shows. The logo is for drawing a spine or a back, so it's only there without
 * either of the first two.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { titleKey } from '../../src/lib/titles.ts';

const ROOT = new URL('../../public/', import.meta.url);

/** File in public/dats -> LaunchBox's name for the system. */
const PLATFORMS = {
    'Nintendo - Nintendo Entertainment System': 'Nintendo Entertainment System',
    'Nintendo - Super Nintendo Entertainment System': 'Super Nintendo Entertainment System',
    'Nintendo - Nintendo 64': 'Nintendo 64',
    'Nintendo - GameCube': 'Nintendo GameCube',
    'Nintendo - Wii': 'Nintendo Wii',
    'Nintendo - Game Boy': 'Nintendo Game Boy',
    'Nintendo - Game Boy Color': 'Nintendo Game Boy Color',
    'Nintendo - Game Boy Advance': 'Nintendo Game Boy Advance',
    'Nintendo - Virtual Boy': 'Nintendo Virtual Boy',
    'Nintendo - Nintendo DS': 'Nintendo DS',
    'Nintendo - Nintendo 3DS': 'Nintendo 3DS',
    'Sega - Master System - Mark III': 'Sega Master System',
    'Sega - Mega Drive - Genesis': 'Sega Genesis',
    'Sega - Game Gear': 'Sega Game Gear',
    'Sega - Mega-CD - Sega CD': 'Sega CD',
    'Sega - 32X': 'Sega 32X',
    'Sega - Saturn': 'Sega Saturn',
    'Sega - Dreamcast': 'Sega Dreamcast',
    'Sony - PlayStation': 'Sony Playstation',
    'Sony - PlayStation 2': 'Sony Playstation 2',
    'Sony - PlayStation Portable': 'Sony PSP',
    'Atari - 2600': 'Atari 2600',
    'Atari - 5200': 'Atari 5200',
    'Atari - 7800': 'Atari 7800',
    'Atari - Lynx': 'Atari Lynx',
    'Atari - Jaguar': 'Atari Jaguar',
    'Commodore - Amiga': 'Commodore Amiga',
    'Commodore - 64': 'Commodore 64',
    'Commodore - VIC-20': 'Commodore VIC-20',
    'Commodore - Plus-4': 'Commodore Plus 4',
    'NEC - PC Engine - TurboGrafx 16': 'NEC TurboGrafx-16',
    'NEC - PC-FX': 'NEC PC-FX',
    'Coleco - ColecoVision': 'ColecoVision',
    'Mattel - Intellivision': 'Mattel Intellivision',
    'SNK - Neo Geo Pocket': 'SNK Neo Geo Pocket',
    'Bandai - WonderSwan': 'WonderSwan',
    'DOS': 'MS-DOS',
};

/** LaunchBox's regions that go for each of ours, best first. '' is a scan nobody gave one. */
const REGIONS = {
    u: ['North America', 'United States', 'Canada', 'World', ''],
    e: ['Europe', 'United Kingdom', 'Australia', 'Oceania', 'Germany', 'France', 'Spain', 'Italy', 'The Netherlands'],
    j: ['Japan'],
};

const wanted = new Set(Object.values(PLATFORMS));
/** Platform -> titleKey -> the database's IDs for games of that name, those it's the main name of first. */
const games = new Map([...wanted].map(p => [p, new Map()]));
const platformOf = new Map();
const logos = new Map();
/** Folder in public/boxes -> the scans in it. */
const scans = { fronts: new Map(), spines: new Map(), backs: new Map() };
/** LaunchBox's name for a kind of image -> where to keep it. */
const IMAGES = { 'Box - Front': scans.fronts, 'Box - Spine': scans.spines, 'Box - Back': scans.backs, 'Clear Logo': logos };

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e) => e[0] === '#'
    ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : ENTITIES[e] ?? all);

function addName(platform, name, id) {
    const key = titleKey(name);
    if (!key) return;
    const names = games.get(platform);
    const ids = names.get(key) ?? [];
    if (!ids.includes(id)) names.set(key, [...ids, id]);
}

const push = (map, key, value) => { if (map.has(key)) map.get(key).push(value); else map.set(key, [value]); };

const RECORDS = {
    Game: r => {
        if (!wanted.has(r.Platform)) return;
        platformOf.set(r.DatabaseID, r.Platform);
        addName(r.Platform, r.Name, r.DatabaseID);
    },
    GameAlternateName: r => {
        const platform = platformOf.get(r.DatabaseID);
        if (platform && r.AlternateName) addName(platform, r.AlternateName, r.DatabaseID);
    },
    GameImage: r => {
        const to = IMAGES[r.Type];
        if (to && platformOf.has(r.DatabaseID)) push(to, r.DatabaseID, { file: r.FileName, region: r.Region ?? '' });
    },
};

// Every field is on a line of its own, and a record's fields come between its tags. Games come before the rest.
let kind = null;
let record = {};
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const field = /^\s*<(\w+)>(.*)<\/\1>\s*$/.exec(line);
    if (field) { if (kind) record[field[1]] = text(field[2]); continue; }
    const tag = /^\s*<(\/?)(\w+)>\s*$/.exec(line);
    if (!tag) continue;
    if (!tag[1]) { kind = tag[2] in RECORDS ? tag[2] : null; record = {}; }
    else if (tag[2] === kind) { RECORDS[kind](record); kind = null; }
}
if (!platformOf.size) throw new Error('No games in there. Is it Metadata.xml?');

/** How many fronts to list from a region. */
const MAX_FRONTS = 4;

/** These games' images from a region, best first. */
function pick(images, ids, regions) {
    for (const id of ids) {
        const found = (images.get(id) ?? []).filter(i => regions.includes(i.region));
        if (found.length) return found.sort((a, b) => regions.indexOf(a.region) - regions.indexOf(b.region)).map(i => i.file);
    }
    return [];
}

for (const folder of Object.keys(scans)) mkdirSync(new URL(`boxes/${folder}/`, ROOT), { recursive: true });
for (const [system, platform] of Object.entries(PLATFORMS)) {
    const titles = new Set(Object.values(JSON.parse(readFileSync(new URL(`dats/${encodeURIComponent(system)}.json`, ROOT), 'utf8'))).map(titleKey));
    const counts = Object.entries(scans).map(([folder, images]) => {
        const index = {};
        let scanned = 0;
        for (const key of [...titles].sort()) {
            const ids = games.get(platform).get(key);
            if (!ids) continue;
            const entry = {};
            for (const [region, names] of Object.entries(REGIONS)) {
                const files = pick(images, ids, names);
                if (files.length) entry[region] = folder === 'fronts' ? files.slice(0, MAX_FRONTS) : files[0];
            }
            if (Object.values(entry).some(Boolean)) scanned++;
            if (folder !== 'fronts' && !entry.u && !entry.e) entry.l = pick(logos, ids, [...REGIONS.u, ...REGIONS.e])[0];
            if (Object.values(entry).some(Boolean)) index[key] = entry;
        }
        writeFileSync(new URL(`boxes/${folder}/${encodeURIComponent(system)}.json`, ROOT), JSON.stringify(index));
        return `${scanned} ${folder}`;
    });
    console.log(`${system}: ${titles.size} titles, ${counts.join(', ')}`);
}
