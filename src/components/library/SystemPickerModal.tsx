'use client';

import { useState } from 'react';
import { SearchX } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/Modal';
import { SearchBar } from '@/components/ui/SearchBar';
import { EmptyState, OptionButton, SectionHeader, OPTION_GRID_CLASS } from '@/components/ui/lists';
import { prewarmDat } from '@/lib/library/cover-match';
import { SYSTEM_CATEGORIES } from '@/lib/systems';
import type { PickerRequest } from '@/types';

interface SystemPickerProps {
    isClosing: boolean;
    request: PickerRequest;
    onClose: () => void;
    onPick: (request: PickerRequest, core: string) => void;
}

export function SystemPickerModal({ isClosing, request, onClose, onPick }: SystemPickerProps) {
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

    const matches = SYSTEM_CATEGORIES
        .map(({ category, systems }) => ({ category, systems: systems.filter(s => s.name.toLowerCase().includes(query)) }))
        .filter(({ systems }) => systems.length > 0);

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
                {matches.length === 0 ? (
                    <EmptyState icon={SearchX} title="no systems" text={`Nothing matches "${searchQuery}".`} />
                ) : (
                    <div className="flex flex-col gap-8">
                        {matches.map(({ category, systems }) => (
                            <div key={category}>
                                <SectionHeader title={category} />
                                <div className={OPTION_GRID_CLASS}>
                                    {systems.map((system, idx) => (
                                        <OptionButton
                                            key={system.core}
                                            label={system.name}
                                            active={core === system.core}
                                            autoFocus={core === system.core}
                                            idx={idx}
                                            onClick={() => select(system.core)}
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
}
