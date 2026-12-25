/** WebGPU's view of a real GPU. Null when there's none, or one the browser emulates on the CPU. */
export async function hardwareAdapter(): Promise<GPUAdapter | null> {
    try {
        const adapter = await navigator.gpu?.requestAdapter();
        return adapter && !adapter.info.isFallbackAdapter ? adapter : null;
    } catch {
        return null;
    }
}

export const hasHardwareWebGPU = async (): Promise<boolean> => !!await hardwareAdapter();
