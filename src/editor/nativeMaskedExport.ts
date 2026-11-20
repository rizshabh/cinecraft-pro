import type {MaskLayer} from './masks';
import type {DecodedPcmTrack} from './audioMixer';
import type {ExportVideoFrame} from './exportPipeline';
import {exportMaskedVideoWithAudio, type FullExportResult} from './exportPipeline';
import {createNativeAvExportSink} from './nativeAvExportSink';
import type {NativeExportConfig} from './nativeVideoExport';

export interface NativeMaskedExportRequest {
  config: NativeExportConfig;
  masks: MaskLayer[];
  frames: ExportVideoFrame[];
  audioTracks: DecodedPcmTrack[];
  isCancelled?: () => boolean;
  onProgress?: (completed: number, total: number) => void;
}
/** End-to-end bridge from already-decoded project frames/PCM to a native MP4 writer. */
export async function exportProjectToMp4(request: NativeMaskedExportRequest): Promise<FullExportResult> {
  const sink = createNativeAvExportSink(request.config);
  return exportMaskedVideoWithAudio({
    masks: request.masks,
    frames: request.frames,
    audioTracks: request.audioTracks,
    sink,
    isCancelled: request.isCancelled,
    onProgress: request.onProgress,
  });
}
