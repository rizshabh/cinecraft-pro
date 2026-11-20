import {NativeModules, Platform} from 'react-native';

export type ExportVideoCodec = 'h264' | 'hevc';
export interface NativeExportConfig {
  outputUri: string;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  codec: ExportVideoCodec;
  audioSampleRate?: number;
  audioChannels?: 1 | 2;
  colorSpace?: 'bt709-sdr';
}
export interface NativeExportCapabilities {
  platform: string;
  available: boolean;
  videoCodecs: ExportVideoCodec[];
  audioCodecs: string[];
  acceptsRgbaFrames: boolean;
  acceptsPcm16Audio: boolean;
  writesMp4: boolean;
  note: string;
}
export interface NativeExportProgress {
  framesWritten: number;
  audioSamplesWritten: number;
  bytesWritten?: number;
}
export interface NativeVideoExportModule {
  getCapabilities(): Promise<NativeExportCapabilities>;
  begin(config: NativeExportConfig): Promise<{sessionId: string; outputUri: string}>;
  writeRgbaFrame(sessionId: string, rgbaBase64: string, width: number, height: number, presentationTimeUs: number): Promise<void>;
  writeRgbaFrameHandle?(sessionId:string,frameHandle:string,presentationTimeUs:number):Promise<void>;
  writePcm16Audio(sessionId: string, pcm16Base64: string, sampleRate: number, channels: number, presentationTimeUs: number): Promise<void>;
  finish(sessionId: string): Promise<{outputUri: string; durationMs: number; bytesWritten: number}>;
  cancel(sessionId: string): Promise<void>;
}
const nativeExport = NativeModules.CineVideoExport as NativeVideoExportModule | undefined;
export function getNativeExportCapabilities(): Promise<NativeExportCapabilities> {
  if (!nativeExport) return Promise.resolve({
    platform: Platform.OS, available: false, videoCodecs: [], audioCodecs: [],
    acceptsRgbaFrames: false, acceptsPcm16Audio: false, writesMp4: false,
    note: 'Native MediaCodec/MediaMuxer and AVAssetWriter export adapters are not linked in this build.',
  });
  return nativeExport.getCapabilities();
}
export function requireNativeVideoExport(): NativeVideoExportModule {
  if (!nativeExport) throw new Error(`Native video export is not installed on ${Platform.OS}.`);
  return nativeExport;
}
