'use client';

import { memo, useEffect, useState } from 'react';
import { ChipButton, SettingsCard, SettingItem, SettingRow } from '@/components/SettingsCard';
import { RetroAchievementsLoginModal } from '@/components/cheevos/RetroAchievementsLoginModal';
import { useDelayedUnmount } from '@/hooks/useDelayedUnmount';
import { logoutOfRetroAchievements, resumeLogin } from '@/lib/cheevos/session';
import { loadCredentials, useCheevosSelector } from '@/lib/cheevos/store';

interface Props {
    enabled: boolean;
    onToggleEnabled: () => void;
    hardcore: boolean;
    onToggleHardcore: () => void;
    /** Fade-in delay, continuing the settings list's stagger. */
    animationDelay: string;
}

/** RetroAchievements setting: account row (login opens a dialog) + Hardcore Mode. */
export const RetroAchievementsSettings = memo(({
    enabled, onToggleEnabled, hardcore, onToggleHardcore, animationDelay,
}: Props) => {
    const user = useCheevosSelector(s => s.user);
    // Username of a stored login we haven't verified yet this page load.
    const [storedUsername, setStoredUsername] = useState(() => loadCredentials()?.username ?? null);
    const [error, setError] = useState<string | null>(null);
    const [loginOpen, setLoginOpen] = useState(false);
    const login = useDelayedUnmount(loginOpen);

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
                animationDelay={animationDelay}
                checked={enabled} onToggle={onToggleEnabled}
                isExpanded={enabled}
            >
                <SettingRow label={loggedInName ? `Logged in as ${loggedInName}` : 'Not logged in'}>
                    {loggedInName
                        ? <ChipButton onClick={handleLogout}>log out</ChipButton>
                        : <ChipButton onClick={() => setLoginOpen(true)} active>log in</ChipButton>}
                </SettingRow>
                {error && <p className="text-sm text-danger">{error}</p>}
                <SettingItem label="Hardcore mode" checked={hardcore} onToggle={onToggleHardcore} />
                <p className="text-sm text-subtle -mt-2">
                    No save states, limited pausing and some core options locked, for a tougher challenge.
                </p>
            </SettingsCard>

            {login.shouldRender && (
                <RetroAchievementsLoginModal
                    isClosing={login.isClosing}
                    onClose={() => setLoginOpen(false)}
                    onLoggedIn={handleLoggedIn}
                />
            )}
        </>
    );
});

RetroAchievementsSettings.displayName = 'RetroAchievementsSettings';
