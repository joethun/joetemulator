import { useLocalStorage, useHydrated } from '@/hooks/useLocalStorage';
import { DEFAULT_ACCENT, resolveAccent } from '@/types';

export type AppSettings = ReturnType<typeof useAppSettings>;

export function useAppSettings() {
    // Stored under 'theme' so a colour picked before the Metro palette carries over.
    const [storedAccent, setAccent] = useLocalStorage('theme', DEFAULT_ACCENT);
    const [boxes3d, setBoxes3d] = useLocalStorage('boxes3d', true);
    const [autoLoadState, setAutoLoadState] = useLocalStorage('autoLoadState', true);
    const [autoLoadIcon, setAutoLoadIcon] = useLocalStorage('autoLoadIcon', true);
    const [autoSaveState, setAutoSaveState] = useLocalStorage('autoSaveState', false);
    const [autoSaveInterval, setAutoSaveInterval] = useLocalStorage('autoSaveInterval', 300);
    const [autoSaveIcon, setAutoSaveIcon] = useLocalStorage('autoSaveIcon', true);
    const [saveOnExit, setSaveOnExit] = useLocalStorage('saveOnExit', false);
    const [saveStatesEnabled, setSaveStatesEnabled] = useLocalStorage('saveStatesEnabled', true);
    const [saveFilesEnabled, setSaveFilesEnabled] = useLocalStorage('saveFilesEnabled', true);
    const [raEnabled, setRaEnabled] = useLocalStorage('raEnabled', false);
    const [raHardcore, setRaHardcore] = useLocalStorage('raHardcore', false);

    return {
        accent: resolveAccent(storedAccent), setAccent,
        boxes3d, setBoxes3d,
        autoLoadState, setAutoLoadState,
        autoLoadIcon, setAutoLoadIcon,
        autoSaveState, setAutoSaveState,
        autoSaveInterval, setAutoSaveInterval,
        autoSaveIcon, setAutoSaveIcon,
        saveOnExit, setSaveOnExit,
        saveStatesEnabled, setSaveStatesEnabled,
        saveFilesEnabled, setSaveFilesEnabled,
        raEnabled, setRaEnabled,
        raHardcore, setRaHardcore,
        isHydrated: useHydrated(),
    };
}
