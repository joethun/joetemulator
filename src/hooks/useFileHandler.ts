import { useState } from 'react';
import { showAlert } from '@/components/Alert';
import { Game, PendingFile } from '@/types';
import { saveGameFile } from '@/lib/rom-storage';
import { findCover } from '@/lib/cover-storage';
import { getSystemNameByCore } from '@/lib/constants';
import { prewarmDat } from '@/lib/files';
import { detectDiscSet, listZippedDiscs, zippedDiscSources, type DiscSet, type DiscSource } from '@/lib/discs';
import { detectPendingCore } from '@/lib/detect';
import { autoCoverPatch, cleanTitle, gameFileNames, stripExt } from '@/lib/utils';
import { useUnloadWarning } from '@/hooks/useUnloadWarning';

const PROGRESS_THROTTLE_MS = 100;

let idCounter = 0;
const uniqueId = () => Date.now() * 1000 + (idCounter++ % 1000);

/** Adds files to the library. `pickSystem` is called with those whose system can't be told. */
export function useFileHandler(games: Game[], addGame: (game: Game) => void, pickSystem: (files: PendingFile[]) => void) {
    const [uploads, setUploads] = useState<Record<number, Game>>({});

    // Warn before the tab closes/refreshes while uploads are in flight so a
    // half-written game file isn't abandoned.
    useUnloadWarning(Object.keys(uploads).length > 0);

    /** Store a game's discs, find its cover, and put it in the library. */
    const upload = async (game: Game, discs: DiscSource[]) => {
        const setProgress = (progress: number) => setUploads(prev => ({ ...prev, [game.id]: { ...game, progress } }));
        setProgress(0);

        let lastUpdate = 0;
        const reportProgress = (progress: number) => {
            const now = Date.now();
            if (now - lastUpdate <= PROGRESS_THROTTLE_MS && progress < 100) return;
            setProgress(progress);
            lastUpdate = now;
        };
        // Overall progress spans every disc, weighted by file size. A Blob
        // source reports through the chunked OPFS write; a deflating zip
        // entry streams through the write in a single pass and reports as
        // it inflates.
        const totalBytes = discs.reduce((sum, d) => sum + d.size, 0) || 1;
        let doneBytes = 0;
        for (const [disc, d] of discs.entries()) {
            const discProgress = (percent: number) =>
                reportProgress(Math.round(((doneBytes + (d.size * percent) / 100) / totalBytes) * 100));
            const data = await d.open(discProgress);
            await saveGameFile(game.id, data, data instanceof Blob ? discProgress : undefined, disc);
            doneBytes += d.size;
        }

        // Progress sits at 100% while the file is hashed.
        setProgress(100);
        const cover = await findCover(game);
        addGame(cover ? { ...game, ...autoCoverPatch(game, cover) } : game);
    };

    const processGameFile = async (item: PendingFile, core: string) => {
        // Zipped discs are extracted here, inside the visible upload — doing it
        // at drop time is what made the system picker slow to appear.
        const discs: DiscSource[] = item.zip
            ? zippedDiscSources(item.zip, item.discs)
            : item.files.map(f => ({ name: f.name, size: f.size, open: async () => f }));
        const id = uniqueId();
        const game: Game = {
            id,
            title: item.title,
            genre: getSystemNameByCore(core),
            fileName: discs[0].name,
            discNames: discs.length > 1 ? discs.map(d => d.name) : undefined,
            core,
        };
        await upload(game, discs).catch(err => {
            console.error('upload failed:', err);
            showAlert(`${game.title} couldn't be added`);
        });
        setUploads(prev => { const next = { ...prev }; delete next[id]; return next; });
    };

    const handleIncomingFiles = async (files: File[]) => {
        if (!files.length) return;
        // In-flight uploads count as existing too, so re-adding a file mid-upload
        // can't produce two library entries.
        const existing = new Set(
            [...games, ...Object.values(uploads)].flatMap(gameFileNames),
        );

        const add = async <T extends { name: string }>(
            incoming: T[], zipSet: DiscSet<T> | null, toPending: (group: T[], title: string) => PendingFile,
        ) => {
            const fresh = incoming.filter(f => !existing.has(f.name));
            if (!fresh.length) {
                showAlert(files.length === 1 ? 'File already in library' : 'Selected files are duplicates');
                return;
            }

            // A loose multi-file selection only groups when it looks like one
            // multi-disc set (or one cue/bin disc); a zip set is taken as-is
            // unless dedupe dropped part of it.
            const discSet = zipSet && fresh.length === incoming.length ? zipSet : detectDiscSet(fresh);
            const pending = discSet
                ? [toPending(discSet.files, cleanTitle(discSet.title))]
                : fresh.map(f => toPending([f], cleanTitle(stripExt(f.name))));

            // Auto-detect a system per game from its file extension (and, for a
            // lone zip, its contents). Anything that resolves unambiguously is
            // added straight away; the rest fall through to the picker.
            const cores = await Promise.all(pending.map(detectPendingCore));
            const manual: PendingFile[] = [];
            cores.forEach((core, i) => {
                if (core) { prewarmDat(core); void processGameFile(pending[i], core); }
                else manual.push(pending[i]);
            });
            if (manual.length) pickSystem(manual);
        };

        // A single zip of disc images unpacks into one game: the zip is an
        // explicit container, so its discs group regardless of how the entries
        // are named, titled after the zip itself. Only the entry list is read
        // here — extraction waits until the user confirms, so the system picker
        // opens without paying for the decompression. A zip already in the
        // library by its own name is a known duplicate and skips even the
        // listing.
        const [zip] = files;
        const zipSet = files.length === 1 && !existing.has(zip.name) ? await listZippedDiscs(zip) : null;
        if (zipSet) await add(zipSet.files, zipSet, (discs, title) => ({ title, zip, discs }));
        else await add(files, null, (group, title) => ({ title, files: group }));
    };

    return { uploads, processGameFile, handleIncomingFiles };
}
