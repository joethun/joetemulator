// The player's RetroAchievements account.

import { cheevos, CheevosError } from '@/lib/cheevos/client';
import { clearProgress } from '@/lib/cheevos/progress';
import { clearCredentials, patchCheevosState, saveCredentials, type RACredentials } from '@/lib/cheevos/store';
import type { RAUser } from '@/lib/cheevos/types';

/** Log in with a username + password, keeping only the returned token. */
export async function loginToRetroAchievements(username: string, password: string): Promise<RAUser> {
    const user = await cheevos.loginWithPassword(username, password);
    saveCredentials({ username: user.username, token: user.token });
    patchCheevosState({ user });
    return user;
}

/** Log in with a stored token (a no-op when already logged in). Resolves
 *  null — and forgets the login — when the token is no longer valid. */
export async function resumeLogin(creds: RACredentials): Promise<RAUser | null> {
    await cheevos.init();
    let user = cheevos.getUser();
    if (!user) {
        try {
            user = await cheevos.loginWithToken(creds.username, creds.token);
        } catch (e) {
            if (!(e instanceof CheevosError) || !e.loginExpired) throw e;
            logoutOfRetroAchievements();
            return null;
        }
    }
    patchCheevosState({ user });
    return user;
}

export function logoutOfRetroAchievements(): void {
    if (cheevos.ready) cheevos.logout();
    clearCredentials();
    clearProgress();
    patchCheevosState({ user: null });
}
