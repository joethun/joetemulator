'use client';

import { useState } from 'react';
import type { EmulatorSession } from '@/hooks/useEmulator';
import { getCoreDisplayName } from '@/lib/ra/cores';
import { getStoredShader, SHADER_OPTIONS } from '@/lib/ra/shaders';
import { BackButton, Button } from '@/components/Button';
import { ControlsPanel } from '@/components/emulator/ControlsPanel';
import { CoreOptionsPanel } from '@/components/emulator/CoreOptionsPanel';
import { DiscsPanel } from '@/components/emulator/DiscsPanel';
import { LicensePanel } from '@/components/emulator/LicensePanel';
import { ShaderPanel } from '@/components/emulator/ShaderPanel';
import { NavCard } from '@/components/emulator/shared';

export type MenuSection = 'discs' | 'controls' | 'options' | 'shader' | 'license';

const TITLES: Record<MenuSection, string> = {
    discs: 'discs', controls: 'controls', options: 'core options', shader: 'shader', license: 'credits',
};

interface MenuSettingsProps {
    session: EmulatorSession;
    /** The one that's open; null shows the list of them. */
    section: MenuSection | null;
    onSection: (section: MenuSection | null) => void;
}

/** The running game's settings, a list of sections that open in its place. */
export function MenuSettings({ session, section, onSection }: MenuSettingsProps) {
    const { status, bindings, actions } = session;
    // Going back, focus is on the one that was open.
    const [last, setLast] = useState(section);
    if (section && section !== last) setLast(section);
    const [optionsVersion, setOptionsVersion] = useState(0);

    if (!section) return <SectionList session={session} from={last} onPick={onSection} />;

    const reset = {
        controls: actions.resetBindings,
        options: () => { actions.resetCoreOptions(); setOptionsVersion(v => v + 1); },
        discs: undefined, shader: undefined, license: undefined,
    }[section];

    return (
        <div key={section} className="flex-1 min-h-0 flex flex-col metro-enter">
            <div className="shrink-0 flex items-center gap-4 pt-4 md:pt-5 pb-4 [@media(height<30rem)]:py-2">
                <BackButton onClick={() => onSection(null)} className="w-10 h-10" />
                <h3 className="flex-1 min-w-0 text-2xl md:text-4xl font-light leading-none tracking-tight">{TITLES[section]}</h3>
                {reset && <Button onClick={reset} data-pad-nodefault>reset</Button>}
            </div>
            {/* Room for the ring around what's focused, which would be cut off at the edges. */}
            <div className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1 pt-1 pb-5 md:pb-7">
                {section === 'discs' && <DiscsPanel getDiscInfo={actions.getDiscInfo} onSetDisc={actions.setDisc} />}
                {section === 'controls' && (
                    <ControlsPanel
                        bindings={bindings}
                        onChange={actions.setBindings}
                        core={status.system ?? ''}
                        controllerPorts={status.controllerPorts}
                        onControllerDeviceChange={actions.setControllerDevice}
                    />
                )}
                {section === 'options' && (
                    <CoreOptionsPanel
                        getOptions={actions.getCoreOptions}
                        onChange={actions.setCoreOption}
                        system={status.system}
                        libretroCore={status.libretroCore}
                        onSwitchCore={actions.switchCore}
                        refreshKey={optionsVersion}
                    />
                )}
                {section === 'shader' && <ShaderPanel libretroCore={status.libretroCore} onShaderChange={actions.setShader} />}
                {section === 'license' && <LicensePanel libretroCore={status.libretroCore} coreRepo={status.coreRepo} />}
            </div>
        </div>
    );
}

function SectionList({ session: { status, actions }, from, onPick }: {
    session: EmulatorSession;
    from: MenuSection | null;
    onPick: (section: MenuSection) => void;
}) {
    // Read once, when the list opens: it's a call into the running core.
    const [disc] = useState(actions.getDiscInfo);
    const core = status.libretroCore;
    const shader = core && SHADER_OPTIONS.find(o => o.key === getStoredShader(core))?.label;
    const items: { key: MenuSection; subtitle: string }[] = [
        ...(disc.count > 1 ? [{ key: 'discs' as const, subtitle: `Disc ${disc.current + 1} of ${disc.count} is in the drive.` }] : []),
        { key: 'controls', subtitle: 'What each key and controller button does.' },
        { key: 'options', subtitle: core ? `Settings for ${getCoreDisplayName(core)}, which runs this game.` : 'Settings for what runs this game.' },
        { key: 'shader', subtitle: shader ? `A filter over the picture: ${shader}.` : 'A filter over the picture. None right now.' },
        { key: 'license', subtitle: 'Source for the emulation core, RetroArch, EmulatorJS and more.' },
    ];
    return (
        <div className="flex-1 min-h-0 overflow-y-auto -m-1 px-1 pt-1 pb-5 md:pb-7">
            {items.map(({ key, subtitle }, i) => (
                <NavCard
                    key={key}
                    idx={i}
                    title={TITLES[key]}
                    subtitle={subtitle}
                    autoFocus={from ? key === from : i === 0}
                    onClick={() => onPick(key)}
                />
            ))}
        </div>
    );
}
