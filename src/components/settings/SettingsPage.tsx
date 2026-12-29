'use client';

import { ExternalLink } from 'lucide-react';
import { RetroAchievementsSettings } from '@/components/cheevos/RetroAchievementsSettings';
import { BiosSettings } from '@/components/settings/BiosSettings';
import { SettingsCard, SettingItem, SettingRow } from '@/components/settings/SettingsCard';
import { ThemeGrid } from '@/components/settings/ThemeGrid';
import { Pivot } from '@/components/ui/Pivot';
import { Select } from '@/components/ui/Select';
import { NavCard } from '@/components/ui/lists';
import { SETTINGS_SECTIONS, type SettingsSection } from '@/hooks/useGameRoute';
import { updateSettings, useSettings } from '@/lib/settings';

/** In seconds. */
const SAVE_INTERVALS = [
    { value: 'off', label: 'Off' },
    { value: '30', label: 'Every 30 seconds' },
    { value: '60', label: 'Every minute' },
    { value: '120', label: 'Every 2 minutes' },
    { value: '300', label: 'Every 5 minutes' },
    { value: '600', label: 'Every 10 minutes' },
];

const REPO = 'https://github.com/joethun/joetemulator';

const LINKS = [
    { title: 'source code', subtitle: 'Joe T Emulator GitHub.', href: REPO },
    { title: 'changelog', subtitle: 'Recent changes.', href: `${REPO}/commits/main/` },
    { title: 'report an issue', subtitle: 'Found a bug? Report it here.', href: `${REPO}/issues/new?template=bug_report.yml` },
    { title: 'EmulatorJS', subtitle: 'The project this is based on.', href: 'https://github.com/EmulatorJS/EmulatorJS' },
];

const SECTIONS = SETTINGS_SECTIONS.map(key => ({ key, label: key }));

interface SettingsPageProps {
    section: SettingsSection;
    onSection: (section: SettingsSection) => void;
}

/** The settings tab of the home screen, with a pivot across its sections. */
export function SettingsPage({ section, onSection }: SettingsPageProps) {
    return (
        <div className="px-5 md:px-12 pb-10 md:pb-16 max-w-3xl">
            <Pivot items={SECTIONS} active={section} onSelect={onSection} ariaLabel="Settings sections" className="mb-6 md:mb-8" />
            <div key={section} className="metro-enter">
                {section === 'appearance' && <AppearanceSettings />}
                {section === 'saves' && <SaveSettings />}
                {section === 'bios' && <BiosSettings />}
                {section === 'achievements' && <RetroAchievementsSettings />}
                {section === 'about' && <About />}
            </div>
        </div>
    );
}

function AppearanceSettings() {
    const { boxes3d } = useSettings();
    return (
        <>
            <SettingsCard
                title="3D boxes"
                description="Show games as 3D boxes instead of flat covers."
                checked={boxes3d} onToggle={() => updateSettings({ boxes3d: !boxes3d })}
            />
            <ThemeGrid />
        </>
    );
}

function SaveSettings() {
    const {
        saveStatesEnabled, saveFilesEnabled, autoSaveState, autoSaveInterval, autoLoadState, saveOnExit, autoSaveIcon, autoLoadIcon,
    } = useSettings();
    // Each is only for what happens by itself, so one switch does for both.
    const showIcons = autoSaveIcon || autoLoadIcon;

    // One card for each kind of save, with all there is to it inside.
    return (
        <div>
            <SettingsCard
                title="save states"
                description="Save and load anywhere in a game."
                checked={saveStatesEnabled} onToggle={() => updateSettings({ saveStatesEnabled: !saveStatesEnabled })}
                isExpanded={saveStatesEnabled}
            >
                <SettingRow label="Auto-save">
                    <Select
                        value={autoSaveState ? String(autoSaveInterval) : 'off'}
                        onChange={v => updateSettings(v === 'off' ? { autoSaveState: false } : { autoSaveState: true, autoSaveInterval: Number(v) })}
                        options={SAVE_INTERVALS}
                        aria-label="Auto-save"
                        className="w-44"
                    />
                </SettingRow>
                <SettingItem label="Save on exit" checked={saveOnExit} onToggle={() => updateSettings({ saveOnExit: !saveOnExit })} />
                <SettingItem label="Load on start" checked={autoLoadState} onToggle={() => updateSettings({ autoLoadState: !autoLoadState })} />
                <SettingItem
                    label="Show save and load icons"
                    checked={showIcons}
                    onToggle={() => updateSettings({ autoSaveIcon: !showIcons, autoLoadIcon: !showIcons })}
                />
            </SettingsCard>

            <SettingsCard
                title="in-game saves"
                description="Keep a copy every time you save in a game. The newest is always kept."
                animationDelay="0.04s"
                checked={saveFilesEnabled} onToggle={() => updateSettings({ saveFilesEnabled: !saveFilesEnabled })}
            />
        </div>
    );
}

function About() {
    return (
        <div>
            <div className="pb-6 metro-enter">
                <p className="text-2xl font-light">Joe T Emulator</p>
                <p className="text-sm text-subtle">Joe T Emulator stands for JavaScript Operated Emulator Tool Emulator.</p>
            </div>
            {LINKS.map((link, i) => (
                <NavCard key={link.href} idx={i + 1} title={link.title} subtitle={link.subtitle} href={link.href} trailingIcon={ExternalLink} />
            ))}
        </div>
    );
}
