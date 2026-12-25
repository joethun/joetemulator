/** What a game wants typed in. The 3DS shows its own keyboard for this; here it's for the page to ask. */
export interface TextRequest {
    /** Tells it from the one before. */
    id: number;
    /** What the game says it's for. Often empty. */
    hint: string;
    /** What's there to begin with. */
    text: string;
    /** What it was before the game asked. Some games take the text even from a cancelled keyboard. */
    before: string;
    maxLength: number;
    /** The keyboard's buttons, from the left. The last confirms, and any others leave the text as it was. Empty for the usual names. */
    buttons: string[];
    /** Asked for on a number pad. */
    numeric: boolean;
    password: boolean;
    /** Why the game turned down what was entered last. */
    error?: string;
}

/** What the core says of it. */
type CoreRequest = Omit<TextRequest, 'id' | 'before' | 'error'>;

/** For the core's module, which the patched keyboard applet calls (scripts/cores/azahar/joetemulator.patch). */
interface KeyboardConfig {
    onTextRequest: (request: CoreRequest) => void;
    onTextError: (message: string) => void;
}

export function keyboardConfig(ask: (request: TextRequest) => void, notify: (message: string) => void): KeyboardConfig {
    let error: string | null = null;
    let before = '';
    let id = 0;
    return {
        onTextRequest: request => {
            // Asked again, it starts out with what was turned down.
            if (error === null) before = request.text;
            ask({ ...request, id: ++id, before, error: error ?? undefined });
            error = null;
        },
        // Mostly the game asks again right after. When it doesn't, there's nowhere else to see this.
        onTextError: message => {
            error = message;
            queueMicrotask(() => {
                if (error !== null) notify(error);
                error = null;
            });
        },
    };
}

/** Azahar's Frontend::ValidationError, from 1 (0 is none): what's wrong with a text. */
const REFUSALS = [
    "That button isn't there.",
    'That has too many digits.',
    "The @ sign can't be used here.",
    "The % sign can't be used here.",
    "The \\ sign can't be used here.",
    "That can't be used here.",
    "That can't be used here.",
    "That's too short.",
    "That's too long.",
    "Spaces alone won't do.",
    'Type something first.',
];

export const refusal = (code: number): string | null => code ? REFUSALS[code - 1] ?? "That can't be used here." : null;
