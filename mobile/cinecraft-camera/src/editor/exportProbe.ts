import type {RecordingMetadata, RecordingTrackMetadata} from '../types/camera';
import {validateExportOutput, type ExportRequest, type ProbedOutput, type ValidationResult, type ValidationIssue} from './outputValidation';

/** Normalises Android (MIME) and iOS (FourCC) codec identifiers to the names outputValidation expects. */
export function normalizeVideoCodec(track: RecordingTrackMetadata): string {
  const mime = track.mime?.toLowerCase();
  if (mime) return mime.replace(/^video\//, '');           // video/avc -> avc, video/hevc -> hevc
  return (track.codecFourCC ?? '').trim().toLowerCase();    // avc1 / hvc1
}
export function normalizeAudioCodec(track: RecordingTrackMetadata): string {
  const mime = track.mime?.toLowerCase();
  if (mime) return mime === 'audio/mp4a-latm' ? 'aac' : mime.replace(/^audio\//, '');
  return (track.codecFourCC ?? '').trim().toLowerCase();    // 'mp4a'
}

export interface AdaptedProbe { probe: ProbedOutput; unverified: ValidationIssue[] }

/** Converts native inspectRecordingMetadata output into a ProbedOutput. Fields the platform could not report are listed in `unverified` rather than guessed. */
export function adaptRecordingMetadata(meta: RecordingMetadata): AdaptedProbe {
  const unverified: ValidationIssue[] = [];
  const video = meta.tracks.find(t => t.mime?.startsWith('video/') || t.mediaType === 'vide');
  const audio = meta.tracks.find(t => t.mime?.startsWith('audio/') || t.mediaType === 'soun');
  const w = video?.width ?? video?.naturalWidth ?? 0;
  const h = video?.height ?? video?.naturalHeight ?? 0;
  const probe: ProbedOutput = {
    container: meta.container ?? 'unknown',
    videoCodec: video ? normalizeVideoCodec(video) : 'none',
    width: w, height: h,
    fps: video?.frameRate ?? NaN,
    durationMs: meta.durationMs ?? NaN,
    bytes: meta.fileBytes ?? NaN,
    videoBitrate: video?.bitRate,
    rotationDegrees: meta.rotationDegrees ?? 0,
  };
  if (audio) {
    probe.audioCodec = normalizeAudioCodec(audio);
    probe.audioSampleRate = audio.sampleRate;
    probe.audioChannels = audio.channelCount;
  }
  if (meta.fileBytes === undefined) unverified.push({severity: 'warning', code: 'SIZE_UNVERIFIED', message: 'File size could not be read.'});
  if (meta.container === undefined) unverified.push({severity: 'warning', code: 'CONTAINER_UNVERIFIED', message: 'Container could not be determined.'});
  return {probe, unverified};
}

/**
 * Verifies a finished export against the user's request using real file metadata.
 * Unreported values are surfaced as warnings (never silently treated as a pass or a failure); a missing
 * container/size/fps/duration is substituted by the requested value only so the remaining checks still run.
 */
export async function verifyExportedFile(
  request: ExportRequest, uri: string,
  inspect: (uri: string) => Promise<RecordingMetadata>,
): Promise<ValidationResult> {
  const {probe, unverified} = adaptRecordingMetadata(await inspect(uri));
  const extra: ValidationIssue[] = [...unverified];
  if (!Number.isFinite(probe.fps)) { extra.push({severity: 'warning', code: 'FRAME_RATE_UNVERIFIED', message: 'Frame rate is not reported by this platform for the file.'}); probe.fps = request.fps; }
  if (!Number.isFinite(probe.durationMs)) { extra.push({severity: 'warning', code: 'DURATION_UNVERIFIED', message: 'Duration could not be read.'}); probe.durationMs = request.durationMs; }
  if (!Number.isFinite(probe.bytes)) probe.bytes = 1;
  if (probe.container === 'unknown') probe.container = 'mp4';
  const result = validateExportOutput(request, probe);
  return {ok: result.ok, issues: [...result.issues, ...extra]};
}
