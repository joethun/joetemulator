'use client';

import { memo } from 'react';
import { ExternalLink } from 'lucide-react';
import { Select } from '@/components/Select';
import { SettingsCard, SettingItem, SettingRow } from '@/components/SettingsCard';
import type { AppSettings } from '@/hooks/useAppSettings';
import { BiosSettings } from '@/components/BiosSettings';
import { RetroAchievementsSettings } from '@/components/cheevos/RetroAchievementsSettings';
import { NavCard } from '@/components/emulator/shared';
import { PixelDuck } from '@/components/PixelDuck';
import { ThemeGrid } from '@/components/ThemeGrid';
import { Pivot } from '@/components/Pivot';
import { SETTINGS_SECTIONS, type SettingsSection } from '@/hooks/useGameRoute';

/** In seconds. */
const SAVE_INTERVALS = [
    { value: 'off', label: 'Off' },
    { value: '30', label: 'Every 30 seconds' },
    { value: '60', label: 'Every minute' },
    { value: '120', label: 'Every 2 minutes' },
    { value: '300', label: 'Every 5 minutes' },
    { value: '600', label: 'Every 10 minutes' },
];

const LINKS = [
    { title: 'source code', subtitle: 'Joe T Emulator on GitHub.', href: 'https://github.com/joethun/joetemulator' },
    { title: 'changelog', subtitle: "What's new in each release.", href: 'https://github.com/joethun/joetemulator/wiki/Changelog' },
    { title: 'EmulatorJS', subtitle: 'The emulation project this builds on.', href: 'https://github.com/EmulatorJS/EmulatorJS' },
];

const SECTIONS = SETTINGS_SECTIONS.map(key => ({ key, label: key }));

interface SettingsPageProps {
    settings: AppSettings;
    section: SettingsSection;
    onSection: (section: SettingsSection) => void;
}

/** The settings tab of the home screen, with a pivot across its sections. */
export function SettingsPage({ settings, section, onSection }: SettingsPageProps) {
    return (
        <div className="px-5 md:px-12 pb-10 md:pb-16 max-w-3xl">
            <Pivot items={SECTIONS} active={section} onSelect={onSection} ariaLabel="Settings sections" className="mb-6 md:mb-8" />
            <div key={section} className="metro-enter">
                {section === 'theme' && (
                    <ThemeGrid
                        accent={settings.accent}
                        onSelectAccent={settings.setAccent}
                    />
                )}
                {section === 'saves' && <SaveSettings settings={settings} />}
                {section === 'bios' && <BiosSettings />}
                {section === 'achievements' && (
                    <RetroAchievementsSettings
                        enabled={settings.raEnabled} onToggleEnabled={() => settings.setRaEnabled(!settings.raEnabled)}
                        hardcore={settings.raHardcore} onToggleHardcore={() => settings.setRaHardcore(!settings.raHardcore)}
                    />
                )}
                {section === 'about' && <About />}
            </div>
        </div>
    );
}

const SaveSettings = memo(({ settings }: { settings: AppSettings }) => {
    const {
        autoLoadState, setAutoLoadState,
        autoSaveState, setAutoSaveState, autoSaveInterval, setAutoSaveInterval,
        autoSaveIcon, setAutoSaveIcon, autoLoadIcon, setAutoLoadIcon,
        saveOnExit, setSaveOnExit,
        saveStatesEnabled, setSaveStatesEnabled,
        saveFilesEnabled, setSaveFilesEnabled,
    } = settings;

    // Each is only for what happens by itself, so one switch does for both.
    const showIcons = autoSaveIcon || autoLoadIcon;
    const toggleIcons = () => {
        setAutoSaveIcon(!showIcons);
        setAutoLoadIcon(!showIcons);
    };

    // One card for each kind of save, with all there is to it inside.
    return (
        <div>
            <SettingsCard
                title="save states"
                description="Snapshots of a game at any moment, to come back to that exact spot."
                checked={saveStatesEnabled} onToggle={() => setSaveStatesEnabled(!saveStatesEnabled)}
                isExpanded={saveStatesEnabled}
            >
                <SettingRow label="Auto-save">
                    <Select
                        value={autoSaveState ? String(autoSaveInterval) : 'off'}
                        onChange={v => {
                            setAutoSaveState(v !== 'off');
                            if (v !== 'off') setAutoSaveInterval(Number(v));
                        }}
                        options={SAVE_INTERVALS}
                        aria-label="Auto-save"
                        className="w-44"
                    />
                </SettingRow>
                <SettingItem label="Save on exit" checked={saveOnExit} onToggle={() => setSaveOnExit(!saveOnExit)} />
                <SettingItem label="Load on start" checked={autoLoadState} onToggle={() => setAutoLoadState(!autoLoadState)} />
                <SettingItem label="Show save and load icons" checked={showIcons} onToggle={toggleIcons} />
            </SettingsCard>

            <SettingsCard
                title="in-game saves"
                description="Keep a copy each time you save from a game's own menu. Its latest save is always kept."
                animationDelay="0.04s"
                checked={saveFilesEnabled} onToggle={() => setSaveFilesEnabled(!saveFilesEnabled)}
            />
        </div>
    );
});
SaveSettings.displayName = 'SaveSettings';

function About() {
    return (
        <div className="start-tile">
            <div className="flex items-start sm:items-center gap-4 pb-6">
                <span className="w-16 h-16 bg-accent flex items-center justify-center shrink-0 duck-hover">
                    <PixelDuck scale={3} />
                </span>
                <div>
                    <p className="text-2xl font-light">Joe T Emulator</p>
                    <p className="text-sm text-subtle">Games, covers and saves never leave your browser.</p>
                </div>
            </div>
            {LINKS.map((link, i) => (
                <NavCard key={link.href} idx={i + 1} title={link.title} subtitle={link.subtitle} href={link.href} trailingIcon={ExternalLink} />
            ))}
        </div>
    );
}
