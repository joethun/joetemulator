'use client';

import { memo, useState } from 'react';
import { Code2, Disc3, GamepadDirectional, Monitor, Settings2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { EmulatorSession } from '@/hooks/useEmulator';
import type { DiscInfo } from '@/lib/ra/runtime';
import { useDelayedUnmount } from '@/hooks/useDelayedUnmount';
import { Modal, ModalHeader, ModalBody, ModalFooter } from '@/components/Modal';
import { Button } from '@/components/Button';
import { NavCard } from '@/components/emulator/shared';
import { ControlsPanel } from '@/components/emulator/ControlsPanel';
import { CoreOptionsPanel } from '@/components/emulator/CoreOptionsPanel';
import { DiscsPanel } from '@/components/emulator/DiscsPanel';
import { LicensePanel } from '@/components/emulator/LicensePanel';
import { ShaderPanel } from '@/components/emulator/ShaderPanel';

type SettingsTab = 'discs' | 'controls' | 'options' | 'shader' | 'license';

interface EmulatorMenuProps {
    open: boolean;
    onClose: () => void;
    session: EmulatorSession;
}

const TAB_META: Record<SettingsTab, { title: string; subtitle: string; icon: LucideIcon }> = {
    discs:    { title: 'discs',        subtitle: 'Swap which disc is in the drive.',                        icon: Disc3 },
    controls: { title: 'controls',     subtitle: 'Click a binding to change it. Right-click to clear.',     icon: GamepadDirectional },
    options:  { title: 'core options', subtitle: 'RetroArch core settings. Some may need a restart to apply.', icon: Settings2 },
    shader:   { title: 'shader',       subtitle: 'Apply a visual filter to the game output.',               icon: Monitor },
    license:  { title: 'credits',      subtitle: 'Source for the emulation core, RetroArch, EmulatorJS and more.', icon: Code2 },
};

export const EmulatorMenu = memo(function EmulatorMenu({
    open, onClose, session,
}: EmulatorMenuProps) {
    const { shouldRender, isClosing } = useDelayedUnmount(open);
    const [tab, setTab] = useState<SettingsTab | null>(null);
    const [optionsVersion, setOptionsVersion] = useState(0);
    // why: useDelayedUnmount keeps the panel mounted across the close animation, so
    // local state survives a round-trip — we reset `tab` on every open transition so
    // the user lands on the hub instead of restoring the last sub-tab they navigated to.
    const [prevOpen, setPrevOpen] = useState(open);
    if (open !== prevOpen) {
        setPrevOpen(open);
        if (open) setTab(null);
    }

    if (!shouldRender) return null;

    const handleBack = () => {
        if (tab) { setTab(null); return; }
        onClose();
    };

    // Per-tab reset action for the footer; null when the hub is showing.
    const resetActions: Partial<Record<SettingsTab, () => void>> = {
        controls: session.actions.resetBindings,
        options: () => { session.actions.resetCoreOptions(); setOptionsVersion(v => v + 1); },
    };
    const onReset = tab ? resetActions[tab] : undefined;

    return (
        // The list of sections is a narrow panel; a section opens it out a
        // little, enough for the controller diagram at full size.
        // Esc (a controller's B) steps back out of a section before closing.
        <Modal isClosing={isClosing} onClose={onClose} onEscape={handleBack} backLabel={tab ? 'back' : 'close'} z={60} ariaLabel="Game settings" wide={!!tab}>
            <ModalHeader
                eyebrow={session.currentTitle ?? undefined}
                title={!tab ? 'game settings' : TAB_META[tab].title}
                // Controls explains itself on the page, where the hint changes while it listens.
                subtitle={tab && tab !== 'controls' ? TAB_META[tab].subtitle : undefined}
                onBack={tab ? handleBack : undefined}
            />

            <ModalBody>
                {!tab && (
                    <SettingsHub onPick={setTab} getDiscInfo={session.actions.getDiscInfo} />
                )}
                {tab === 'discs' && (
                    <DiscsPanel
                        getDiscInfo={session.actions.getDiscInfo}
                        onSetDisc={session.actions.setDisc}
                    />
                )}
                {tab === 'controls' && (
                    <ControlsPanel
                        key={session.currentCore ?? 'none'}
                        bindings={session.bindings}
                        onChange={session.actions.setBindings}
                        core={session.currentCore ?? ''}
                        controllerPorts={session.actions.getControllerPorts()}
                        onControllerDeviceChange={session.actions.setControllerDevice}
                    />
                )}
                {tab === 'options' && (
                    <CoreOptionsPanel
                        key={session.currentLibretroCore ?? 'none'}
                        getOptions={session.actions.getCoreOptions}
                        onChange={session.actions.setCoreOption}
                        system={session.currentCore}
                        libretroCore={session.currentLibretroCore}
                        onSwitchCore={session.actions.switchCore}
                        refreshKey={optionsVersion}
                    />
                )}
                {tab === 'shader' && (
                    <ShaderPanel
                        key={session.currentLibretroCore ?? 'none'}
                        libretroCore={session.currentLibretroCore}
                        onShaderChange={session.actions.setShader}
                    />
                )}
                {tab === 'license' && <LicensePanel libretroCore={session.currentLibretroCore} />}
            </ModalBody>

            <ModalFooter>
                <div className="flex gap-3">
                    {onReset && <Button onClick={onReset}>reset</Button>}
                </div>
                <Button variant="primary" onClick={onClose} data-pad-start="done">done</Button>
            </ModalFooter>
        </Modal>
    );
});

const SETTINGS_TABS: SettingsTab[] = ['controls', 'options', 'shader', 'license'];

function SettingsHub({ onPick, getDiscInfo }: { onPick: (tab: SettingsTab) => void; getDiscInfo: () => DiscInfo }) {
    // The disc count is fixed for the session — read it once per mount instead
    // of calling into the running core on every render.
    const [discCount] = useState(() => getDiscInfo().count);
    const tabs: SettingsTab[] = [
        ...(discCount > 1 ? ['discs' as const] : []),
        ...SETTINGS_TABS,
    ];
    return (
        <div className="start-tile-sm flex flex-col gap-1">
            {tabs.map((key, idx) => {
                const { title, subtitle, icon } = TAB_META[key];
                return (
                    <NavCard
                        key={key}
                        title={title}
                        subtitle={subtitle}
                        idx={idx}
                        leadingIcon={icon}
                        padId={`game-settings-${key}`}
                        onClick={() => onPick(key)}
                    />
                );
            })}
        </div>
    );
}
