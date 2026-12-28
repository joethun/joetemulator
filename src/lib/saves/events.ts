import { createListeners } from '@/lib/utils';

/** A save/load that happened, for the transient on-screen icon. `source`
 *  distinguishes user-triggered actions from the autosave/autoload timers, which
 *  the user can silence independently in settings. */
export interface SaveEvent {
    type: 'save' | 'load';
    source: 'manual' | 'auto';
}

const saveEvents = createListeners<SaveEvent>();
export const subscribeSaveEvents = saveEvents.subscribe;
export const announceSaveEvent = saveEvents.emit;
