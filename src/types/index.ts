import type { ZipDirEntry } from '@/lib/zip';

export interface Game {
  id: number;
  title: string;
  genre: string;
  fileName?: string;
  /** All disc file names for multi-disc games, in playlist order (index 0 === fileName). */
  discNames?: string[];
  core?: string;
  coverArt?: string;
  autoCoverArt?: string;
  coverArtFit?: 'cover' | 'contain';
  /** Percent, while it's being added. */
  progress?: number;
  coverLoading?: boolean;
}

/** A disc entry inside a zip, recorded before extraction: the zip directory
 *  record plus the flattened file name it will be stored under. */
export interface ZipDiscRef extends ZipDirEntry {
  name: string;
}

/** A game awaiting system selection: loose files in playlist order (index 0
 *  is the primary disc and becomes `fileName`), or the disc entries of a
 *  zipped set. Zip entries stay unextracted while the picker is open —
 *  extraction is expensive, so it runs during the upload progress phase after
 *  the user confirms. */
export type PendingFile = { title: string } & (
  | { files: File[]; zip?: undefined }
  | { zip: File; discs: ZipDiscRef[]; files?: undefined }
);

/** What the system picker is open for: games being added, or one whose system is to change. */
export type PickerRequest = { add: PendingFile[]; edit?: undefined } | { edit: Game; add?: undefined };

/** The Windows Phone accent colours, in the order the phone listed them. */
export const ACCENTS: Record<string, string> = {
  lime: '#a4c400', green: '#60a917', emerald: '#008a00', teal: '#00aba9',
  cyan: '#1ba1e2', cobalt: '#0050ef', indigo: '#6a00ff', violet: '#aa00ff',
  pink: '#f472d0', magenta: '#d80073', crimson: '#a20025', red: '#e51400',
  orange: '#fa6800', amber: '#f0a30a', yellow: '#e3c800', brown: '#825a2c',
  olive: '#6d8764', steel: '#647687', mauve: '#76608a', taupe: '#87794e',
};

export const DEFAULT_ACCENT = 'cobalt';

/** Theme names saved before the Metro palette, mapped to their nearest accent. */
const LEGACY_ACCENTS: Record<string, string> = { blue: 'cobalt', purple: 'violet' };

/** A stored theme name as one of ACCENTS' keys. */
export const resolveAccent = (name: string): string =>
  name in ACCENTS ? name : LEGACY_ACCENTS[name] ?? DEFAULT_ACCENT;
