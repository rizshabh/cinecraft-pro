import RNFS from 'react-native-fs';
import {createExportService, type ExportOutcome, type QueuedExport} from './exportService';
import {exportTimelineStreaming} from './streamingExport';
import {CameraAPI} from '../native/CameraNative';
import {timelineDurationMs, type TimelineClip} from './timeline';
import {audioTrackDurationMs, type AudioTrack} from './audioTracks';
import type {ExportRequest} from './outputValidation';
import type {NativeExportConfig} from './nativeVideoExport';

/** Lazily created so importing this module never touches native modules. */
let service: ReturnType<typeof createExportService> | null = null;
export function getExportService() {
  if (!service) {
    service = createExportService({
      run: exportTimelineStreaming,
      inspect: uri => CameraAPI.inspectRecordingMetadata(uri),
      freeBytes: async () => (await RNFS.getFSInfo()).freeSpace,
      deleteFile: async path => { if (await RNFS.exists(path)) await RNFS.unlink(path); },
    });
  }
  return service;
}

/** Builds the verification target from what the exporter will actually be asked to produce. */
export function buildExpectedOutput(config: NativeExportConfig, clips: TimelineClip[], audioTracks: AudioTrack[]): ExportRequest {
  const music = audioTracks.filter(t => !t.muted);
  const durationMs = Math.max(timelineDurationMs(clips), ...music.map(t => t.timelineStartMs + audioTrackDurationMs(t)));
  return {
    width: config.width, height: config.height, fps: config.fps, codec: config.codec, bitrate: config.bitrate, durationMs,
    audioSampleRate: config.audioSampleRate ?? 48000, audioChannels: (config.audioChannels ?? 2) as 1 | 2,
    hasAudio: music.length > 0,
  };
}
export type {ExportOutcome, QueuedExport};
