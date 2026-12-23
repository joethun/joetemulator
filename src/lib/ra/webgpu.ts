/** WebGPU on a real GPU, rather than none or one the browser emulates on the CPU. */
export async function hasHardwareWebGPU(): Promise<boolean> {
    try {
        const adapter = await navigator.gpu?.requestAdapter();
        return !!adapter && !adapter.info.isFallbackAdapter;
    } catch {
        return false;
    }
}
