// Copies the game's picture off its canvas, for the covers of saves.

/** Covers are this wide; their height goes by the picture's shape. */
const COVER_MIN_WIDTH = 512;
const COVER_MAX_WIDTH = 768;

/** The shape of a cover when nothing says otherwise. */
export const DEFAULT_COVER_ASPECT = 4 / 3;

/**
 * Whether drawImage works on a WebGL canvas. With Vulkan turned on by itself,
 * some Chromium browsers copy nothing, and lose the canvas's frame in trying,
 * so this finds out, once, on a canvas of its own.
 */
let webGLCopies: boolean | null = null;
const canCopyWebGL = (): boolean => webGLCopies ??= testWebGLCopy();

function testWebGLCopy(): boolean {
    const probe = document.createElement('canvas');
    const copy = document.createElement('canvas');
    probe.width = probe.height = copy.width = copy.height = 1;
    const gl = probe.getContext('webgl');
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    if (!gl || !ctx) return true;
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    ctx.drawImage(probe, 0, 0);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ctx.getImageData(0, 0, 1, 1).data[3] !== 0;
}

/** Part of a WebGL canvas, read back through its own context. Null if it has none. */
function readWebGL(source: HTMLCanvasElement, x: number, y: number, w: number, h: number): HTMLCanvasElement | null {
    // Returns the context the core already made, or null when it made the other kind.
    const gl = (source.getContext('webgl2') ?? source.getContext('webgl')) as WebGL2RenderingContext | null;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!gl || !ctx) return null;

    const framebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const isWebGL2 = gl instanceof WebGL2RenderingContext;
    const packBuffer = isWebGL2 ? gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING) : null;
    const image = ctx.createImageData(w, h);
    const rows = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (packBuffer) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    // WebGL counts rows from the bottom.
    gl.readPixels(x, source.height - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rows);
    // The core carries on drawing with this context.
    if (packBuffer) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, packBuffer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);

    const stride = w * 4;
    for (let row = 0; row < h; row++) {
        image.data.set(rows.subarray((h - 1 - row) * stride, (h - row) * stride), row * stride);
    }
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    ctx.putImageData(image, 0, 0);
    return out;
}

/**
 * Snapshot the GL canvas synchronously. Must run while the canvas is still
 * alive; the returned offscreen canvas survives the core being destroyed.
 * `filled` means the whole source is picture; otherwise bars that don't fit
 * `aspect` are cropped off.
 */
export function snapshotCover(
    source: HTMLCanvasElement,
    aspect: number,
    filled = false,
): HTMLCanvasElement | null {
    const srcW = source.width;
    const srcH = source.height;
    if (!(srcW > 0 && srcH > 0 && aspect > 0)) return null;

    // A filled canvas is drawn whole: stretching it to `aspect` undoes how it was squeezed in.
    const srcAspect = filled ? aspect : srcW / srcH;
    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    if (srcAspect > aspect) {
        sw = srcH * aspect;
        sx = (srcW - sw) / 2;
    } else if (srcAspect < aspect) {
        sh = srcW / aspect;
        sy = (srcH - sh) / 2;
    }

    const w = Math.min(COVER_MAX_WIDTH, Math.max(COVER_MIN_WIDTH, Math.round(sw)));
    const h = Math.max(1, Math.round(w / aspect));

    try {
        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        // In memory: some browsers can't copy Dolphin's canvas to one on the GPU, and
        // leave it empty.
        const ctx = out.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.imageSmoothingEnabled = false;
        const pixels = filled || canCopyWebGL() ? null
            : readWebGL(source, Math.round(sx), Math.round(sy), Math.round(sw), Math.round(sh));
        if (pixels) ctx.drawImage(pixels, 0, 0, w, h);
        else ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
        return out;
    } catch {
        return null;
    }
}

export const canvasToPng = (canvas: HTMLCanvasElement): Promise<Blob | null> =>
    new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
