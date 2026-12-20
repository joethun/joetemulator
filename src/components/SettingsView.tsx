'use client';

import { memo } from 'react';
import { ExternalLink } from 'lucide-react';
import { ChipButton, SettingsCard, SettingItem, SettingRow } from '@/components/SettingsCard';
import type { AppSettings } from '@/hooks/useAppSettings';
import { RetroAchievementsSettings } from '@/components/cheevos/RetroAchievementsSettings';
import { NavCard } from '@/components/emulator/shared';
import { PixelDuck } from '@/components/PixelDuck';
import { ThemeGrid } from '@/components/ThemeGrid';
import { Pivot } from '@/components/Pivot';
import type { SettingsSection } from '@/hooks/useGameRoute';

const SAVE_INTERVALS = [30, 60, 120, 300, 600] as const;

const LINKS = [
    { title: 'source code', subtitle: 'Joe T Emulator on GitHub.', href: 'https://github.com/joethun/joetemulator' },
    { title: 'changelog', subtitle: "What's new in each release.", href: 'https://github.com/joethun/joetemulator/wiki/Changelog' },
    { title: 'EmulatorJS', subtitle: 'The emulation project this builds on.', href: 'https://github.com/EmulatorJS/EmulatorJS' },
];

const SECTIONS: { key: SettingsSection; label: string }[] = [
    { key: 'theme', label: 'theme' },
    { key: 'saves', label: 'saves' },
    { key: 'achievements', label: 'achievements' },
    { key: 'about', label: 'about' },
];

interface SettingsPageProps {
    settings: AppSettings;
    section: SettingsSection;
    onSection: (section: SettingsSection) => void;
}

/** The settings tab of the home screen, with a pivot across its sections. */
export function SettingsPage({ settings, section, onSection }: SettingsPageProps) {
    return (
        <div className="px-5 md:px-12 pb-10 md:pb-16 max-w-3xl">
            <Pivot items={SECTIONS} active={section} onSelect={onSection} ariaLabel="Settings sections" className="mb-8" />
            <div key={section} className="metro-enter">
                {section === 'theme' && (
                    <ThemeGrid
                        accent={settings.accent}
                        onSelectAccent={settings.setAccent}
                    />
                )}
                {section === 'saves' && <SaveSettings settings={settings} />}
                {section === 'achievements' && (
                    <RetroAchievementsSettings
                        animationDelay="0s"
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

    return (
        <div className="-mt-5">
            <SettingsCard title="what to keep" description="Choose which kinds of save are stored for each game." isExpanded>
                <SettingItem label="Save states" checked={saveStatesEnabled} onToggle={() => setSaveStatesEnabled(!saveStatesEnabled)} />
                <SettingItem label="In-game saves" checked={saveFilesEnabled} onToggle={() => setSaveFilesEnabled(!saveFilesEnabled)} />
            </SettingsCard>

            {saveStatesEnabled && <>
                <SettingsCard
                    title="auto-save" description="Save your place every so often while you play."
                    animationDelay="0.04s"
                    checked={autoSaveState} onToggle={() => setAutoSaveState(!autoSaveState)}
                    isExpanded={autoSaveState}
                >
                    <SettingRow label="Every">
                        <div className="flex flex-wrap gap-1">
                            {SAVE_INTERVALS.map(v => (
                                <ChipButton
                                    key={v}
                                    onClick={() => setAutoSaveInterval(v)}
                                    active={autoSaveInterval === v} aria-pressed={autoSaveInterval === v}
                                    className="min-w-14"
                                >
                                    {v >= 60 ? `${v / 60} min` : `${v} s`}
                                </ChipButton>
                            ))}
                        </div>
                    </SettingRow>
                    <SettingItem label="Show save icon" checked={autoSaveIcon} onToggle={() => setAutoSaveIcon(!autoSaveIcon)} />
                </SettingsCard>

                <SettingsCard
                    title="auto-load" description="Pick up where you left off when you start a game."
                    animationDelay="0.08s"
                    checked={autoLoadState} onToggle={() => setAutoLoadState(!autoLoadState)}
                    isExpanded={autoLoadState}
                >
                    <SettingItem label="Show load icon" checked={autoLoadIcon} onToggle={() => setAutoLoadIcon(!autoLoadIcon)} />
                </SettingsCard>

                <SettingsCard
                    title="save on exit" description="Save your place when you close a game."
                    animationDelay="0.12s"
                    checked={saveOnExit} onToggle={() => setSaveOnExit(!saveOnExit)}
                />
            </>}
        </div>
    );
});
SaveSettings.displayName = 'SaveSettings';

function About() {
    return (
        <div>
            <div className="flex items-center gap-4 pb-6">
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
