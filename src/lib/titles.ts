// Games' names, as files and lists of games spell them. scripts/boxes/build.mjs runs this too, outside the app.

// "(USA)", "(En,Ja,Fr)", "[!]", … but not "(Disc 2)", which tells apart discs added one by one.
const NAME_TAG = /\s*(?:\((?!(?:dis[ck]|cd|side)\s*(?:\d|[a-f]\b))(?:[^()]|\([^()]*\))*\)|\[[^[\]]*\])/gi;

// "Legend of Zelda, The - Ocarina of Time": rom sets put a leading article last, for sorting.
const TRAILING_ARTICLE = /(^| [-+~] )((?:(?! [-+~] ).)+), (The|An?|Les?|La|L'|Der|Die|Das|El|Los|Las|Il|Het)(?= [-+~(]|$)/g;

/** A game's title from its file's name: "Pokemon X (USA) (En,Ja,Fr)" -> "Pokemon X". Cleaning a clean one changes nothing. */
export const cleanTitle = (name: string): string =>
    name.replace(NAME_TAG, '').trim().replace(TRAILING_ARTICLE, (_, before: string, title: string, article: string) =>
        `${before}${article}${article.endsWith("'") ? '' : ' '}${title}`) || name;

/** What every way of writing a game's name has in common, to find it in another list by: no tags, accents, punctuation or "and". */
export const titleKey = (name: string): string =>
    cleanTitle(name).replace(/\([^()]*\)/g, '').normalize('NFD').replace(/\p{M}/gu, '')
        .toLowerCase().replace(/\band\b|[^a-z0-9]+/g, '');

/** A title down to its letters and digits, tags included. */
export const normalizeTitle = (title: string): string => title.toLowerCase().replace(/[^a-z0-9]+/g, '');
