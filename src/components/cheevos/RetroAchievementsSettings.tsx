'use client';

import { useEffect, useState } from 'react';
import { RetroAchievementsLoginModal } from '@/components/cheevos/RetroAchievementsLoginModal';
import { SettingsCard, SettingItem, SettingRow } from '@/components/settings/SettingsCard';
import { ChipButton } from '@/components/ui/Button';
import { usePresence } from '@/hooks/usePresence';
import { logoutOfRetroAchievements, resumeLogin } from '@/lib/cheevos/login';
import { loadCredentials, useCheevosSelector } from '@/lib/cheevos/store';
import { updateSettings, useSettings } from '@/lib/settings';

/** RetroAchievements setting: account row (login opens a dialog) + Hardcore Mode. */
export function RetroAchievementsSettings() {
    const { raEnabled: enabled, raHardcore: hardcore } = useSettings();
    const user = useCheevosSelector(s => s.user);
    // Username of a stored login we haven't verified yet this page load.
    const [storedUsername, setStoredUsername] = useState(() => loadCredentials()?.username ?? null);
    const [error, setError] = useState<string | null>(null);
    const [loginOpen, setLoginOpen] = useState(false);
    const login = usePresence(loginOpen);

    // Refresh the stored login (display name) once the setting is shown.
    useEffect(() => {
        const creds = loadCredentials();
        if (!enabled || !creds) return;
        let cancelled = false;
        resumeLogin(creds)
            .then(u => {
                if (cancelled || u) return;
                setStoredUsername(null);
                setError('Your login expired. Please log in again.');
            })
            // Network errors: keep the stored login and show it unverified.
            .catch(() => {});
        return () => { cancelled = true; };
    }, [enabled]);

    const handleLogout = () => {
        logoutOfRetroAchievements();
        setStoredUsername(null);
        setError(null);
    };

    const handleLoggedIn = (username: string) => {
        setStoredUsername(username);
        setError(null);
        setLoginOpen(false);
    };

    const loggedInName = user?.displayName || storedUsername;

    return (
        <>
            <SettingsCard
                title="RetroAchievements"
                description="Earn achievements while you play, with your RetroAchievements account."
                checked={enabled} onToggle={() => updateSettings({ raEnabled: !enabled })}
                isExpanded={enabled}
            >
                <SettingRow label={loggedInName ? `Logged in as ${loggedInName}` : 'Not logged in'}>
                    {loggedInName
                        ? <ChipButton onClick={handleLogout}>log out</ChipButton>
                        : <ChipButton onClick={() => setLoginOpen(true)} active>log in</ChipButton>}
                </SettingRow>
                {error && <p className="text-sm text-danger">{error}</p>}
                <SettingItem label="Hardcore mode" checked={hardcore} onToggle={() => updateSettings({ raHardcore: !hardcore })} />
                <p className="text-sm text-subtle -mt-2">
                    No save states, limited pausing and some core options locked, for a tougher challenge.
                </p>
            </SettingsCard>

            {login.shown && (
                <RetroAchievementsLoginModal
                    isClosing={login.isClosing}
                    onClose={() => setLoginOpen(false)}
                    onLoggedIn={handleLoggedIn}
                />
            )}
        </>
    );
}
