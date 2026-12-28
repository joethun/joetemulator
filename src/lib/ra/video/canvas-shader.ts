// Runs one of the app's RetroArch shaders over a canvas RetroArch doesn't draw
// (Dolphin's and PCSX2's), by covering it with a second canvas that redraws each frame
// through the shader. Every shader in the pack is a single .glsl pass, which is
// all this supports.

import { SHADER_DISABLED } from '@/lib/ra/video/shaders';
import type { ShaderEntryData } from '@/lib/ra/video/shaders-data';
import { base64ToBytes } from '@/lib/utils';

// A full-screen quad as RetroArch passes it: position 0-1 from the bottom left,
// texture 0-1 from the top left.
const QUAD = new Float32Array([
    0, 0, 0, 1,
    1, 0, 1, 1,
    0, 1, 0, 0,
    1, 1, 1, 0,
]);
/** Position 0-1 to clip space. */
const MVP = new Float32Array([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, 0, -1, -1, 0, 1]);

function compile(gl: WebGL2RenderingContext, source: string): WebGLProgram {
    let log = '';
    // As RetroArch does, prefer the modern dialect; a few shaders only fit the old one.
    for (const version of ['300 es', '100']) {
        const program = gl.createProgram();
        const shaders = [[gl.VERTEX_SHADER, 'VERTEX'], [gl.FRAGMENT_SHADER, 'FRAGMENT']] as const;
        for (const [type, name] of shaders) {
            const shader = gl.createShader(type)!;
            gl.shaderSource(shader, `#version ${version}\n#define ${name}\n#define PARAMETER_UNIFORM\n${source}`);
            gl.compileShader(shader);
            gl.attachShader(program, shader);
            log += gl.getShaderInfoLog(shader) ?? '';
        }
        gl.linkProgram(program);
        if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
        gl.deleteProgram(program);
    }
    throw new Error(`shader failed to compile: ${log.slice(0, 500)}`);
}

export class CanvasShader {
    private readonly canvas = document.createElement('canvas');
    private readonly gl: WebGL2RenderingContext;
    private readonly textures: [WebGLTexture, WebGLTexture];
    private readonly resize = new ResizeObserver(() => this.layOut());
    private program: WebGLProgram | null = null;
    /** The picture's size as last laid out. */
    private width = 0;
    private height = 0;
    private frame = 0;
    private rafId = 0;

    constructor(private readonly source: HTMLCanvasElement) {
        const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false });
        if (!gl) throw new Error('WebGL2 is unavailable for shaders.');
        this.gl = gl;
        this.canvas.style.cssText = 'position:absolute;pointer-events:none;display:none';
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);
        // The latest frame and the one before it, for shaders that blend them.
        this.textures = [gl.createTexture(), gl.createTexture()];
        source.after(this.canvas);
        this.resize.observe(source);
    }

    async set(name: string): Promise<void> {
        const entry = name === SHADER_DISABLED ? null : (await import('@/lib/ra/video/shaders-data')).SHADER_DATA[name];
        cancelAnimationFrame(this.rafId);
        if (this.program) this.gl.deleteProgram(this.program);
        this.program = null;
        this.canvas.style.display = 'none';
        if (!entry) return;
        this.program = this.load(entry);
        this.frame = 0;
        this.canvas.style.display = '';
        this.layOut();
        this.draw();
    }

    dispose(): void {
        cancelAnimationFrame(this.rafId);
        this.resize.disconnect();
        this.canvas.remove();
        this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }

    private load(entry: ShaderEntryData): WebGLProgram {
        const { gl } = this;
        const source = new TextDecoder().decode(base64ToBytes(entry.resources[0].base64));
        const program = compile(gl, source);
        gl.useProgram(program);

        const attribute = (name: string, offset: number) => {
            const at = gl.getAttribLocation(program, name);
            if (at < 0) return;
            gl.enableVertexAttribArray(at);
            gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 16, offset);
        };
        attribute('VertexCoord', 0);
        attribute('TexCoord', 8);
        const color = gl.getAttribLocation(program, 'COLOR');
        if (color >= 0) { gl.disableVertexAttribArray(color); gl.vertexAttrib4f(color, 1, 1, 1, 1); }

        gl.uniformMatrix4fv(gl.getUniformLocation(program, 'MVPMatrix'), false, MVP);
        gl.uniform1i(gl.getUniformLocation(program, 'FrameDirection'), 1);
        gl.uniform1i(gl.getUniformLocation(program, 'Texture'), 0);
        gl.uniform1i(gl.getUniformLocation(program, 'PrevTexture'), 1);
        // #pragma parameter NAME "Label" default min max step
        for (const [, name, value] of source.matchAll(/^#pragma parameter (\w+)\s+"[^"]*"\s+(\S+)/gm)) {
            gl.uniform1f(gl.getUniformLocation(program, name), parseFloat(value));
        }

        const filter = /filter_linear0\s*=\s*"?true/.test(entry.glslp) ? gl.LINEAR : gl.NEAREST;
        for (const texture of this.textures) {
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.source);
            for (const [key, value] of [
                [gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter],
                [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
            ]) gl.texParameteri(gl.TEXTURE_2D, key, value);
        }
        return program;
    }

    /** Cover exactly the picture, which object-fit either letterboxes or stretches. */
    private layOut(): void {
        if (!this.program) return;
        const { source, canvas, gl } = this;
        this.width = source.width;
        this.height = source.height;
        const scale = Math.min(source.clientWidth / source.width, source.clientHeight / source.height);
        const stretched = getComputedStyle(source).objectFit === 'fill';
        const width = stretched ? source.clientWidth : source.width * scale;
        const height = stretched ? source.clientHeight : source.height * scale;
        Object.assign(canvas.style, {
            left: `${source.offsetLeft + (source.clientWidth - width) / 2}px`,
            top: `${source.offsetTop + (source.clientHeight - height) / 2}px`,
            width: `${width}px`, height: `${height}px`,
        });
        canvas.width = Math.max(1, Math.round(width * devicePixelRatio));
        canvas.height = Math.max(1, Math.round(height * devicePixelRatio));
        gl.viewport(0, 0, canvas.width, canvas.height);
        const size = (name: string, w: number, h: number) =>
            gl.uniform2f(gl.getUniformLocation(this.program!, name), w, h);
        size('OutputSize', canvas.width, canvas.height);
        size('TextureSize', source.width, source.height);
        size('InputSize', source.width, source.height);
    }

    private draw = (): void => {
        const { gl, program, source } = this;
        if (!program) return;
        this.rafId = requestAnimationFrame(this.draw);
        // The observer only sees the size on the page.
        if (source.width !== this.width || source.height !== this.height) this.layOut();
        this.textures.reverse();
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[1]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[0]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.uniform1i(gl.getUniformLocation(program, 'FrameCount'), this.frame++);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
}
