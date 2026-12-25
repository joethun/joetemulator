'use client';

import { memo, useMemo, useState } from 'react';
import { SearchX } from 'lucide-react';
import { SYSTEM_PICKER } from '@/lib/constants';
import { prewarmDat } from '@/lib/files';
import { SearchBar } from '@/components/SearchBar';
import { Button } from '@/components/Button';
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/Modal';
import { EmptyState, OptionButton, SectionHeader, OPTION_GRID_CLASS } from '@/components/emulator/shared';
import type { PickerRequest } from '@/types';

interface SystemPickerProps {
    isClosing: boolean;
    request: PickerRequest;
    onClose: () => void;
    onPick: (request: PickerRequest, core: string) => void;
}

export const SystemPickerModal = memo(function SystemPickerModal({ isClosing, request, onClose, onPick }: SystemPickerProps) {
    const { add, edit } = request;
    const [core, setCore] = useState(edit?.core);
    const [searchQuery, setSearchQuery] = useState('');
    const query = searchQuery.toLowerCase();
    const eyebrow = edit ? edit.title : add.length > 1 ? `${add.length} games` : add[0].title;

    const select = (picked: string) => {
        setCore(picked);
        prewarmDat(picked);
    };
    const done = () => {
        if (!core) return;
        onPick(request, core);
        onClose();
    };

    const categories = useMemo(() =>
        Object.entries(SYSTEM_PICKER)
            .map(([cat, systems]) => [cat, Object.entries(systems).filter(([name]) => name.toLowerCase().includes(query))] as const)
            .filter(([, matches]) => matches.length > 0),
    [query]);

    return (
        <Modal isClosing={isClosing} onClose={onClose} labelledBy="system-picker-title" backLabel="cancel">
            <ModalHeader
                eyebrow={eyebrow}
                title={edit ? 'change system' : 'choose system'}
                subtitle={edit ? undefined : "We couldn't tell which system this is for from the file."}
                id="system-picker-title"
            />

            <div className="px-6 sm:px-8 pb-5 shrink-0">
                <SearchBar value={searchQuery} onChange={setSearchQuery} placeholder="Search systems" />
            </div>

            <ModalBody>
                {categories.length === 0 ? (
                    <EmptyState icon={SearchX} title="no systems" text={`Nothing matches "${searchQuery}".`} />
                ) : (
                    <div className="flex flex-col gap-8">
                        {categories.map(([cat, systems]) => (
                            <div key={cat}>
                                <SectionHeader title={cat} />
                                <div className={OPTION_GRID_CLASS}>
                                    {systems.map(([name, system], idx) => (
                                        <OptionButton
                                            key={system}
                                            label={name}
                                            active={core === system}
                                            autoFocus={core === system}
                                            idx={idx}
                                            onClick={() => select(system)}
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
                <Button variant="primary" onClick={done} disabled={isClosing || !core} data-pad-start={edit ? 'save' : 'add'}>
                    {edit ? 'save' : 'add'}
                </Button>
            </ModalFooter>
        </Modal>
    );
});
