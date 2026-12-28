'use client';

import { SettingRow } from '@/components/settings/SettingsCard';
import { showAlert } from '@/components/ui/Alert';
import { ChipButton } from '@/components/ui/Button';
import { SectionHeader } from '@/components/ui/lists';
import { useBoxArt, type BoxArt } from '@/lib/boxes/art';
import { selectFile } from '@/lib/files/pick';
import { ART_FIELDS, isCustomArtRef, type ArtSide } from '@/lib/library/custom-art';
import { hasCustomCover } from '@/lib/library/game';
import { resetArt, uploadArt } from '@/lib/library/library';
import { useSettings } from '@/lib/settings';
import type { Game } from '@/types';

/** What's on each side of a game's box, and buttons to put the user's own image there or take it off again. */
export function BoxArtSettings({ game }: { game: Game }) {
    const solid = useSettings().boxes3d;
    const spine = useBoxArt(game, solid && game.coverArt ? 'spines' : null);
    const back = useBoxArt(game, solid && game.coverArt ? 'backs' : null);

    const upload = async (side: ArtSide) => {
        const image = await selectFile('image/*');
        if (!image) return;
        await uploadArt(game, side, image).catch(e => {
            console.error(`Failed to save ${side} image:`, e);
            showAlert('Could not save the image');
        });
    };
    const row = (side: ArtSide, label: string, original: string | undefined) => (
        <ArtRow
            key={side}
            label={label}
            custom={side === 'cover' ? hasCustomCover(game) : isCustomArtRef(game[ART_FIELDS[side]])}
            original={original}
            onUpload={() => void upload(side)}
            onReset={() => resetArt(game, side)}
        />
    );
    const found = (yes: boolean) => (yes ? 'found automatically' : 'none found');
    // Without a cover, the box is left plain (see GameBox.tsx).
    const sideFound = (art: BoxArt | undefined) => (game.coverArt ? art && found(art.scans.length > 0) : 'plain, without a cover');

    return (
        <section className="mb-8">
            <SectionHeader title="Box art" />
            <div className="space-y-3">
                {row('cover', 'Front cover', found(!!game.coverArt))}
                {/* Flat covers have no other sides. */}
                {solid && row('spine', 'Spine', sideFound(spine))}
                {solid && row('back', 'Back cover', sideFound(back))}
            </div>
        </section>
    );
}

interface ArtRowProps {
    label: string;
    /** It has the user's own image. */
    custom: boolean;
    /** What's there otherwise, once that's known. */
    original: string | undefined;
    onUpload: () => void;
    onReset: () => void;
}

function ArtRow({ label, custom, original, onUpload, onReset }: ArtRowProps) {
    const name = label.toLowerCase();
    return (
        <SettingRow label={label} detail={custom ? 'your own image' : original}>
            <div className="flex gap-1">
                <ChipButton onClick={onUpload} aria-label={`${custom ? 'Replace' : 'Upload'} ${name}`}>
                    {custom ? 'Replace' : 'Upload'}
                </ChipButton>
                {custom && <ChipButton onClick={onReset} aria-label={`Reset ${name}`}>Reset</ChipButton>}
            </div>
        </SettingRow>
    );
}
