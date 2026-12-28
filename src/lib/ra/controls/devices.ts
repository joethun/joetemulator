import { loadJSON, saveJSON, parseNumberRecord } from '@/lib/storage/local-storage';
import { groupBy } from '@/lib/utils';

const isNumber = (v: unknown): v is number => typeof v === 'number';

const STORAGE_KEY = 'ra_controller_devices_v1';

/** Systems whose players choose a controller type. What other cores list isn't worth showing. */
const PICKS_DEVICE = new Set(['psx', 'wii']);

export const hasDevicePicker = (system: string): boolean => PICKS_DEVICE.has(system);

interface ControllerDevice {
    id: number;
    name: string;
}

export interface ControllerPort {
    port: number;
    devices: ControllerDevice[];
    /** Device currently bound to the port. `null` until the runtime resolves one. */
    currentDevice: number | null;
}

/** Parse the core's port-info dump, in `port:deviceId:description` lines. */
export function parseControllerPortInfo(raw: string): ControllerPort[] {
    const rows = Array.from(raw.matchAll(/^\s*(\d+):(\d+):(.+?)\s*$/gm),
        ([, port, id, name]) => ({ port: Number(port), id: Number(id), name }));
    return [...groupBy(rows, r => r.port)]
        .sort(([a], [b]) => a - b)
        .map(([port, devices]) => ({ port, devices: devices.map(({ id, name }) => ({ id, name })), currentDevice: null }));
}

/** Keyed per-game (not per-core): the user might want one PSX title on DualShock
 *  and another on the digital pad, even though they share PCSX-ReARMed. */
type Store = Record<string, Record<string, number>>;

const readStore = (): Store => loadJSON<Store | null>(STORAGE_KEY, null) ?? {};

export const loadStoredControllerDevices = (gameBaseName: string): Record<number, number> =>
    parseNumberRecord(readStore()[gameBaseName], isNumber);

export function saveStoredControllerDevice(gameBaseName: string, port: number, deviceId: number): void {
    const all = readStore();
    (all[gameBaseName] ??= {})[port] = deviceId;
    saveJSON(STORAGE_KEY, all);
}

/** Final device choice for a port: stored pref > the core's natural default (first device the core reports). */
export function resolveDeviceForPort(
    port: ControllerPort,
    stored: Record<number, number>,
): number | null {
    const userPick = stored[port.port];
    if (userPick !== undefined && port.devices.some(d => d.id === userPick)) return userPick;
    return port.devices[0]?.id ?? null;
}
