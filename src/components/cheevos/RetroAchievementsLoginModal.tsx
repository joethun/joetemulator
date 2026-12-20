'use client';

import { useState } from 'react';
import { KeyRound, User } from 'lucide-react';
import { Modal, ModalFooter, ModalHeader } from '@/components/Modal';
import { Button } from '@/components/Button';
import { TextInput } from '@/components/TextInput';
import { CheevosError } from '@/lib/cheevos/client';
import { loginToRetroAchievements } from '@/lib/cheevos/session';
import { RC_INVALID_CREDENTIALS } from '@/lib/cheevos/types';

interface Props {
    isClosing: boolean;
    onClose: () => void;
    /** Called with the account name once the login succeeded and was saved. */
    onLoggedIn: (username: string) => void;
}

const SIGN_UP_URL = 'https://retroachievements.org/createaccount.php';

/** RetroAchievements login, as a Metro message dialog: a band across the screen. */
export function RetroAchievementsLoginModal({ isClosing, onClose, onLoggedIn }: Props) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleLogin = async () => {
        if (busy) return;
        if (!username.trim() || !password) {
            setError('Enter your username and password.');
            return;
        }
        setBusy(true);
        setError(null);
        try {
            // Only the returned token is kept; the password never leaves this form's state.
            const u = await loginToRetroAchievements(username.trim(), password);
            setPassword('');
            onLoggedIn(u.username);
        } catch (e) {
            setError(e instanceof CheevosError && e.code === RC_INVALID_CREDENTIALS
                ? 'Incorrect username or password.'
                : e instanceof Error ? e.message : 'Login failed.');
        } finally {
            setBusy(false);
        }
    };

    const submitOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') { e.preventDefault(); void handleLogin(); }
    };

    return (
        <Modal isClosing={isClosing} onClose={onClose} labelledBy="ra-login-title" variant="band" backLabel="cancel">
            <ModalHeader eyebrow="RetroAchievements" title="log in" subtitle="Use your RetroAchievements account. Only a login token is kept, never your password." id="ra-login-title" />

            <div className="px-6 sm:px-8 pb-6 flex flex-col gap-2">
                <TextInput
                    value={username} onChange={setUsername} onKeyDown={submitOnEnter}
                    placeholder="Username" ariaLabel="RetroAchievements username" autoComplete="username" autoFocus
                    leftIcon={<User className="w-4 h-4" />}
                />
                <TextInput
                    value={password} onChange={setPassword} onKeyDown={submitOnEnter} type="password"
                    placeholder="Password" ariaLabel="RetroAchievements password" autoComplete="current-password"
                    leftIcon={<KeyRound className="w-4 h-4" />}
                />
                {error && <p className="text-sm text-danger mt-1">{error}</p>}
            </div>

            <ModalFooter>
                <Button onClick={() => window.open(SIGN_UP_URL, '_blank', 'noopener,noreferrer')} disabled={isClosing}>
                    create account
                </Button>
                <div className="flex gap-3">
                    <Button onClick={onClose} disabled={isClosing}>cancel</Button>
                    <Button variant="primary" onClick={() => void handleLogin()} disabled={isClosing || busy} data-pad-start="log in">
                        {busy ? 'logging in…' : 'log in'}
                    </Button>
                </div>
            </ModalFooter>
        </Modal>
    );
}
