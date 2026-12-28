export const fileExt = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

export const stripExt = (name: string) => name.replace(/\.[^/.]+$/, '');

/** The last part of a path. */
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

// macOS zips ship "__MACOSX/" resource forks and ".DS_Store" alongside the content.
export const isJunkPath = (path: string) => path.startsWith('__MACOSX/') || baseName(path).startsWith('.');
