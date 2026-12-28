// Plays the emulated Wii Remotes from the app's controls. Dolphin emulates the
// remotes itself, motion included, from any gamepad its input system knows; the
// core offers it one per player whose inputs we set (PagePad in
// joetemulator.patch), mapped by the WiimoteNew.ini written here.

import { ANALOG_BASE, ANALOG_MAX, NUM_PLAYERS } from '@/lib/ra/controls/bindings';
import { resolveDeviceForPort, type ControllerPort } from '@/lib/ra/controls/devices';
import { USER_DIR } from '@/lib/ra/dolphin/saves';
import { writeFile } from '@/lib/ra/fs';
import type { DolphinModule } from '@/lib/ra/types';

const CONFIG_PATH = `${USER_DIR}/Config/WiimoteNew.ini`;

/** Ways to play, stored per game. */
export const WII_DEVICE = { NUNCHUK: 1, SIDEWAYS: 2, REMOTE: 3, CLASSIC: 4, GAMECUBE: 5 } as const;

/** The first is what a game starts with. */
const DEVICES = [
    { id: WII_DEVICE.NUNCHUK,  name: 'Wii Remote + Nunchuk' },
    { id: WII_DEVICE.SIDEWAYS, name: 'Wii Remote, sideways' },
    { id: WII_DEVICE.REMOTE,   name: 'Wii Remote' },
    { id: WII_DEVICE.CLASSIC,  name: 'Classic Controller' },
    { id: WII_DEVICE.GAMECUBE, name: 'GameCube controller' },
];

// Inputs of a player's pad in the core. The first 24 are the retropad's own ids
// (see controls/schemes.ts), the rest what the pointer and mouse add.
const INPUTS = 32;
const POINTER = { LEFT: 24, RIGHT: 25, UP: 26, DOWN: 27 } as const;
const MOUSE = { A: 28, B: 29 } as const;
const RIGHT_STICK = { RIGHT: 20, LEFT: 21, DOWN: 22, UP: 23 } as const;
const RECENTER = 15;

/** How far a held stick moves the pointer in a second, in half screens. */
const POINTER_SPEED = 1.6;
const POINTER_DEADZONE = 0.15;

const any = (...inputs: number[]) => inputs.map(i => `\`In${i}\``).join(' | ');

const DPAD = { Up: any(4), Down: any(5), Left: any(6), Right: any(7) };
const LEFT = { Up: any(19), Down: any(18), Left: any(17), Right: any(16) };
const RIGHT = { Up: any(RIGHT_STICK.UP), Down: any(RIGHT_STICK.DOWN), Left: any(RIGHT_STICK.LEFT), Right: any(RIGHT_STICK.RIGHT) };
const SHAKE = { X: any(11), Y: any(11), Z: any(11) };
const SYSTEM_BUTTONS = { '-': any(2), '+': any(3), 'Home': any(14) };

/** Dolphin's settings, as `group: { control: expression }`. */
type Mapping = Record<string, Record<string, string>>;

const REMOTE: Mapping = {
    'Buttons': { ...SYSTEM_BUTTONS, 'A': any(8, MOUSE.A), 'B': any(0, 13, MOUSE.B), '1': any(1), '2': any(9) },
    'D-Pad': DPAD,
    'IR': { Up: any(POINTER.UP), Down: any(POINTER.DOWN), Left: any(POINTER.LEFT), Right: any(POINTER.RIGHT) },
    'Shake': SHAKE,
};

const MAPPINGS: Record<number, { extension?: string; sideways?: boolean; mapping: Mapping }> = {
    [WII_DEVICE.REMOTE]: { mapping: REMOTE },
    [WII_DEVICE.NUNCHUK]: {
        extension: 'Nunchuk',
        mapping: {
            ...REMOTE,
            'Nunchuk/Buttons': { C: any(10), Z: any(12) },
            'Nunchuk/Stick': LEFT,
            'Nunchuk/Shake': SHAKE,
        },
    },
    [WII_DEVICE.SIDEWAYS]: {
        sideways: true,
        mapping: {
            'Buttons': { ...SYSTEM_BUTTONS, '2': any(8), '1': any(0), 'A': any(9), 'B': any(1, 13) },
            'D-Pad': { Up: any(4, 19), Down: any(5, 18), Left: any(6, 17), Right: any(7, 16) },
            'Shake': SHAKE,
            'Tilt': { Forward: RIGHT.Up, Backward: RIGHT.Down, Left: RIGHT.Left, Right: RIGHT.Right },
        },
    },
    [WII_DEVICE.CLASSIC]: {
        extension: 'Classic',
        mapping: {
            'Classic/Buttons': { ...SYSTEM_BUTTONS, A: any(8), B: any(0), X: any(9), Y: any(1), ZL: any(10), ZR: any(11) },
            'Classic/D-Pad': DPAD,
            'Classic/Left Stick': LEFT,
            'Classic/Right Stick': RIGHT,
            'Classic/Triggers': { 'L': any(12), 'R': any(13), 'L-Analog': any(12), 'R-Analog': any(13) },
        },
    },
};

const hasPointer = (device: number) => device === WII_DEVICE.NUNCHUK || device === WII_DEVICE.REMOTE;

function configFor(player: number, device: number): string {
    const lines = [`[Wiimote${player + 1}]`, `Device = Page/${player}/Pad`];
    const { extension, sideways, mapping } = MAPPINGS[device] ?? MAPPINGS[WII_DEVICE.REMOTE];
    if (extension) lines.push(`Extension = ${extension}`);
    if (sideways) lines.push('Options/Sideways Wiimote = True');
    for (const [group, controls] of Object.entries(mapping)) {
        for (const [control, expression] of Object.entries(controls)) lines.push(`${group}/${control} = ${expression}`);
    }
    return lines.join('\n') + '\n';
}

/** Plug a player's GameCube controller in or out. */
export function plugGameCubePad(mod: DolphinModule, player: number, on: boolean): void {
    const RETRO_DEVICE_NONE = 0;
    const RETRO_DEVICE_JOYPAD = 1;
    mod._retro_set_controller_port_device(player, on ? RETRO_DEVICE_JOYPAD : RETRO_DEVICE_NONE);
}

export class WiiRemotes {
    private readonly devices: number[];
    private readonly connected = Array.from({ length: NUM_PLAYERS }, (_, player) => player === 0);
    /** Where each player points: -1 to 1 from the centre, right and up. */
    private readonly pointers = Array.from({ length: NUM_PLAYERS }, () => ({ x: 0, y: 0 }));
    private readonly sticks = Array.from({ length: NUM_PLAYERS }, () => [0, 0, 0, 0]);
    /** Where the players' inputs are in the core's heap, in floats. */
    private readonly inputs: number;
    private view: Float32Array = new Float32Array(0);
    private rafId = 0;
    private lastTick = 0;
    private booted = false;

    /** Create before the game boots, which reads the mapping. `stored` is each player's choice of device. */
    constructor(
        private readonly mod: DolphinModule,
        private readonly canvas: HTMLCanvasElement,
        stored: Record<number, number>,
    ) {
        this.inputs = mod._DolphinWeb_WiiInputs() >>> 2;
        this.devices = Array.from({ length: NUM_PLAYERS }, (_, port) =>
            resolveDeviceForPort({ port, devices: DEVICES, currentDevice: null }, stored)!);
        this.apply();
    }

    /** Start taking input, once the game has booted. */
    start(): void {
        this.booted = true;
        this.apply();
        window.addEventListener('mousemove', this.onMouseMove);
        window.addEventListener('mouseup', this.onMouseButton);
        this.canvas.addEventListener('mousedown', this.onMouseButton);
        this.canvas.addEventListener('contextmenu', this.onContextMenu);
        this.rafId = requestAnimationFrame(this.tick);
    }

    dispose(): void {
        cancelAnimationFrame(this.rafId);
        window.removeEventListener('mousemove', this.onMouseMove);
        window.removeEventListener('mouseup', this.onMouseButton);
        this.canvas.removeEventListener('mousedown', this.onMouseButton);
        this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    }

    get ports(): ControllerPort[] {
        return this.devices.map((currentDevice, port) => ({ port, devices: DEVICES, currentDevice }));
    }

    setDevice(player: number, device: number): void {
        this.devices[player] = device;
        this.apply();
    }

    connect(player: number, on: boolean): void {
        this.connected[player] = on;
        this.apply();
    }

    /** Take a retropad input. False when it's for a GameCube controller, which RetroArch handles. */
    input(player: number, id: number, value: number): boolean {
        const device = this.devices[player];
        if (device === WII_DEVICE.GAMECUBE) return false;
        const amount = id >= ANALOG_BASE ? value / ANALOG_MAX : value;
        if (hasPointer(device) && id >= RIGHT_STICK.RIGHT) this.sticks[player][id - RIGHT_STICK.RIGHT] = amount;
        else if (hasPointer(device) && id === RECENTER) { if (value) this.point(player, 0, 0); }
        else this.set(player, id, amount);
        return true;
    }

    private apply(): void {
        const isRemote = (player: number) => this.connected[player] && this.devices[player] !== WII_DEVICE.GAMECUBE;
        writeFile(this.mod, CONFIG_PATH, this.devices.map((device, player) => configFor(player, device)).join('\n'));
        let remotes = 0;
        for (let player = 0; player < NUM_PLAYERS; player++) {
            if (isRemote(player)) remotes |= 1 << player;
            for (let i = 0; i < INPUTS; i++) this.set(player, i, 0);
            this.point(player, this.pointers[player].x, this.pointers[player].y);
            // RetroArch plugs GameCube controllers itself while it boots the game.
            if (this.booted) plugGameCubePad(this.mod, player, this.connected[player] && !isRemote(player));
        }
        this.mod._DolphinWeb_SetWiiRemotes(remotes);
    }

    private set(player: number, input: number, value: number): void {
        const { buffer } = this.mod.HEAPU8;
        if (this.view.buffer !== buffer) this.view = new Float32Array(buffer);
        this.view[this.inputs + player * INPUTS + input] = value;
    }

    private point(player: number, x: number, y: number): void {
        const clamp = (v: number) => Math.max(-1, Math.min(1, v));
        const at = this.pointers[player];
        at.x = clamp(x);
        at.y = clamp(y);
        this.set(player, POINTER.RIGHT, Math.max(0, at.x));
        this.set(player, POINTER.LEFT, Math.max(0, -at.x));
        this.set(player, POINTER.UP, Math.max(0, at.y));
        this.set(player, POINTER.DOWN, Math.max(0, -at.y));
    }

    /** Move pointers the way their sticks are held. */
    private tick = (now: number): void => {
        this.rafId = requestAnimationFrame(this.tick);
        const seconds = Math.min(0.1, (now - this.lastTick) / 1000);
        this.lastTick = now;
        this.sticks.forEach(([right, left, down, up], player) => {
            const x = right - left;
            const y = up - down;
            if (Math.hypot(x, y) < POINTER_DEADZONE) return;
            const { x: px, y: py } = this.pointers[player];
            this.point(player, px + x * POINTER_SPEED * seconds, py + y * POINTER_SPEED * seconds);
        });
    };

    // The mouse is the first player's pointer, its buttons A and B.
    private onMouseMove = (e: MouseEvent): void => {
        const box = this.canvas.getBoundingClientRect();
        if (document.pointerLockElement === this.canvas) {
            // The cursor stays put then, so move the pointer as far as it would have.
            const { x, y } = this.pointers[0];
            this.point(0, x + (e.movementX / box.width) * 2, y - (e.movementY / box.height) * 2);
            return;
        }
        this.point(0,
            ((e.clientX - box.left) / box.width) * 2 - 1,
            1 - ((e.clientY - box.top) / box.height) * 2);
    };

    private onMouseButton = (e: MouseEvent): void => {
        const input = e.button === 0 ? MOUSE.A : e.button === 2 ? MOUSE.B : null;
        if (input !== null) this.set(0, input, e.type === 'mousedown' ? 1 : 0);
    };

    private onContextMenu = (e: Event): void => e.preventDefault();
}
