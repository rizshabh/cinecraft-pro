import type {AvExportSink, ExportAudioPacket} from './exportPipeline';
import type {RgbaFrame} from './maskCompositor';
import {
  requireNativeVideoExport,
  type NativeExportConfig,
  type NativeVideoExportModule,
} from './nativeVideoExport';

function encodeBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], hasB = i + 1 < bytes.length, hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0, c = hasC ? bytes[i + 2] : 0;
    output += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)] +
      (hasB ? alphabet[((b & 15) << 2) | (c >> 6)] : '=') +
      (hasC ? alphabet[c & 63] : '=');
  }
  return output;
}
function floatToPcm16Bytes(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    const sample = value < 0 ? Math.round(value * 32768) : Math.round(value * 32767);
    bytes[i * 2] = sample & 255;
    bytes[i * 2 + 1] = (sample >> 8) & 255;
  }
  return bytes;
}
function isBackPressure(error: unknown): boolean {
  const value = error as {code?: string; message?: string};
  return /BACKPRESSURE|back-pressured|not ready/i.test(`${value?.code ?? ''} ${value?.message ?? ''}`);
}
async function withBackPressureRetry<T>(operation: () => Promise<T>, maxRetries = 30): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (!isBackPressure(error) || attempt >= maxRetries) throw error;
      await new Promise<void>(resolve => setTimeout(resolve, Math.min(100, 10 + attempt * 5)));
    }
  }
}
export function createNativeAvExportSink(
  config: NativeExportConfig,
  native: NativeVideoExportModule = requireNativeVideoExport(),
): AvExportSink {
  let sessionId: string | null = null;
  let outputUri = config.outputUri;
  return {
    async begin() {
      const started = await native.begin(config);
      sessionId = started.sessionId;
      outputUri = started.outputUri || outputUri;
    },
    async writeVideo(frame: RgbaFrame, presentationTimeUs: number) {
      if (!sessionId) throw new Error('Native export session has not started.');
      if (frame.width !== config.width || frame.height !== config.height)
        throw new Error('Rendered frame size does not match native export configuration.');
      // Encode once and reuse the immutable payload if the native encoder applies back-pressure.
      const rgbaBase64=encodeBase64(frame.data);
      await withBackPressureRetry(() => native.writeRgbaFrame(
        sessionId!, rgbaBase64, frame.width, frame.height, presentationTimeUs,
      ));
    },
    async writeVideoHandle(frameHandle:string,presentationTimeUs:number) {
      if(!sessionId) throw new Error('Native export session has not started.');
      if(!native.writeRgbaFrameHandle) throw new Error('Native opaque frame handoff is unavailable.');
      await withBackPressureRetry(()=>native.writeRgbaFrameHandle!(sessionId!,frameHandle,presentationTimeUs));
    },
    async writeAudio(packet: ExportAudioPacket, presentationTimeUs: number) {
      if (!sessionId) throw new Error('Native export session has not started.');
      const pcm = floatToPcm16Bytes(packet.samples);
      const base64 = encodeBase64(pcm);
      await withBackPressureRetry(() => native.writePcm16Audio(
        sessionId!, base64, packet.sampleRate, packet.channels, presentationTimeUs,
      ));
    },
    async finish() {
      if (!sessionId) throw new Error('Native export session has not started.');
      const id = sessionId;
      const result = await native.finish(id);
      sessionId = null;
      return {outputUri: result.outputUri || outputUri, durationMs: result.durationMs, bytesWritten: result.bytesWritten};
    },
    async abort(_reason: string) {
      if (!sessionId) return;
      const id = sessionId;
      sessionId = null;
      await native.cancel(id);
    },
  };
}
