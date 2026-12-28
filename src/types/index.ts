import type { ZipDirEntry } from '@/lib/files/zip';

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
  /** The user's own images for the other sides of the box. Without one, a side is looked up as it's shown. */
  spineArt?: string;
  backArt?: string;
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
