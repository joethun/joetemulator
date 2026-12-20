'use client';

import { memo, useMemo } from 'react';
import { SearchX } from 'lucide-react';
import { SYSTEM_PICKER } from '@/lib/constants';
import { pendingFileNames, stripExt } from '@/lib/utils';
import { SearchBar } from '@/components/SearchBar';
import { Button } from '@/components/Button';
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/Modal';
import { EmptyState, OptionButton, SectionHeader, OPTION_GRID_CLASS } from '@/components/emulator/shared';
import { Game, PendingFile } from '@/types';

interface SystemPickerProps {
    isClosing: boolean;
    pendingGame: Partial<Game> | null;
    pendingFiles: PendingFile[];
    /** Changing an existing game's system rather than adding new files. */
    isEditing: boolean;
    searchQuery: string;
    onSearchChange: (q: string) => void;
    onClose: () => void;
    onDone: () => void;
    onSelectSystem: (core: string) => void;
    pendingBatchCore: string | null;
}

export const SystemPickerModal = memo(function SystemPickerModal({
    isClosing, pendingGame, pendingFiles, isEditing,
    searchQuery, onSearchChange, onClose, onDone, onSelectSystem,
    pendingBatchCore,
}: SystemPickerProps) {
    const currentCore = pendingFiles.length > 1 ? pendingBatchCore : pendingGame?.core;
    const query = searchQuery.toLowerCase();
    const systemSelected = !!currentCore;
    const firstFileName = pendingFiles[0] ? pendingFileNames(pendingFiles[0])[0] : null;
    const eyebrow = pendingFiles.length > 1
        ? `${pendingFiles.length} games`
        : pendingGame?.title || stripExt(firstFileName ?? 'your game');

    const categories = useMemo(() =>
        Object.entries(SYSTEM_PICKER)
            .map(([cat, systems]) => [cat, Object.entries(systems).filter(([name]) => name.toLowerCase().includes(query))] as const)
            .filter(([, matches]) => matches.length > 0),
    [query]);

    return (
        <Modal isClosing={isClosing} onClose={onClose} labelledBy="system-picker-title" backLabel="cancel">
            <ModalHeader
                eyebrow={eyebrow}
                title={isEditing ? 'change system' : 'choose system'}
                subtitle={isEditing ? undefined : "We couldn't tell which system this is for from the file."}
                id="system-picker-title"
            />

            <div className="px-6 sm:px-8 pb-5 shrink-0">
                <SearchBar value={searchQuery} onChange={onSearchChange} placeholder="Search systems" />
            </div>

            <ModalBody>
                {categories.length === 0 ? (
                    <EmptyState icon={SearchX} title="no systems" text={`Nothing matches "${searchQuery}".`} className="py-10" />
                ) : (
                    <div className="flex flex-col gap-8">
                        {categories.map(([cat, systems]) => (
                            <div key={cat}>
                                <SectionHeader title={cat} />
                                <div className={OPTION_GRID_CLASS}>
                                    {systems.map(([name, core], idx) => (
                                        <OptionButton
                                            key={core}
                                            label={name}
                                            active={currentCore === core}
                                            autoFocus={currentCore === core}
                                            idx={idx}
                                            onClick={() => onSelectSystem(core)}
                                        />
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </ModalBody>

            <ModalFooter align="end">
                <Button onClick={onClose} disabled={isClosing}>cancel</Button>
                <Button variant="primary" onClick={onDone} disabled={isClosing || !systemSelected} data-pad-start={isEditing ? 'save' : 'add'}>
                    {isEditing ? 'save' : 'add'}
                </Button>
            </ModalFooter>
        </Modal>
    );
});
