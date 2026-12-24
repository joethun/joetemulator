'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { Modal, ModalFooter, ModalHeader } from '@/components/Modal';
import { TextInput } from '@/components/TextInput';
import type { TextRequest } from '@/lib/ra/n3ds-keyboard';

interface Props {
    request: TextRequest;
    /** The game that's asking. */
    game: string;
    isClosing: boolean;
    /** Returns why the game can't take that, if so. */
    onAnswer: (text: string, button: number) => string | null;
}

/** The buttons' usual names, by how many there are. */
const BUTTONS = [[], ['ok'], ['cancel', 'ok'], ['cancel', 'i forgot', 'ok']];

/** What a game wants typed in, in place of the console's own keyboard. */
export function TextPrompt({ request, game, isClosing, onAnswer }: Props) {
    const { hint, maxLength, numeric, password } = request;
    const buttons = request.buttons.map((label, i) => label || BUTTONS[request.buttons.length][i]);
    const [text, setText] = useState(request.text);
    const [error, setError] = useState(request.error ?? null);
    const fieldRef = useRef<HTMLDivElement>(null);
    const ok = buttons.length - 1;

    // Ready to add to what's already there, or to delete from it.
    useEffect(() => {
        const field = fieldRef.current?.querySelector('input');
        field?.setSelectionRange(field.value.length, field.value.length);
    }, []);

    const press = (button: number) => {
        if (!isClosing) setError(onAnswer(button === ok ? text : request.before, button));
    };

    return (
        <Modal
            isClosing={isClosing}
            // Clicking beside it isn't a way out: what's typed would be lost, and not every keyboard has one.
            onClose={() => {}}
            onEscape={() => { if (ok > 0) press(0); }}
            labelledBy="text-prompt-title"
            variant="band"
            z={60}
            backLabel={ok > 0 ? buttons[0] : ''}
        >
            <ModalHeader
                eyebrow={game}
                title={hint || 'type something'}
                subtitle={`Up to ${maxLength} ${numeric ? 'digits' : 'characters'}.`}
                id="text-prompt-title"
            />
            <div ref={fieldRef} className="px-6 sm:px-8 pb-6 flex flex-col gap-2">
                <TextInput
                    value={text}
                    onChange={value => { setText(value); setError(null); }}
                    onKeyDown={e => {
                        // Not the Enter that picks a word while writing Japanese, say.
                        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                        e.preventDefault();
                        press(ok);
                    }}
                    type={password ? 'password' : 'text'}
                    inputMode={numeric ? 'numeric' : 'text'}
                    maxLength={maxLength}
                    ariaLabel={hint || 'text'}
                    autoComplete="off"
                    autoFocus
                />
                {error && <p role="alert" className="text-sm text-danger mt-1">{error}</p>}
            </div>
            <ModalFooter align="end">
                {buttons.map((label, i) => (
                    <Button
                        key={i}
                        variant={i === ok ? 'primary' : 'default'}
                        onClick={() => press(i)}
                        disabled={isClosing}
                        data-pad-start={i === ok ? label : undefined}
                    >
                        {label}
                    </Button>
                ))}
            </ModalFooter>
        </Modal>
    );
}
