/** Verifies an exported file matches what the user asked for. Pure logic: feed it the probed metadata of the real output file. */
export interface ExportRequest {
  width: number; height: number; fps: number; codec: 'h264' | 'hevc'; bitrate: number;
  durationMs: number; audioSampleRate: number; audioChannels: 1 | 2; hasAudio: boolean;
  /** If set, the file's rotation metadata must equal this (0/90/180/270). */
  rotationDegrees?: 0 | 90 | 180 | 270;
}
export interface ProbedOutput {
  container: string; videoCodec: string; width: number; height: number; fps: number; durationMs: number; bytes: number;
  videoBitrate?: number; rotationDegrees?: number;
  audioCodec?: string; audioSampleRate?: number; audioChannels?: number;
}
export interface ValidationIssue { severity: 'error' | 'warning'; code: string; message: string }
export interface ValidationResult { ok: boolean; issues: ValidationIssue[] }

const CODEC_NAMES: Record<ExportRequest['codec'], string[]> = { h264: ['h264', 'avc', 'avc1'], hevc: ['hevc', 'h265', 'hvc1', 'hev1'] };

export function validateExportOutput(req: ExportRequest, out: ProbedOutput): ValidationResult {
  const issues: ValidationIssue[] = [];
  const err = (code: string, message: string) => issues.push({ severity: 'error', code, message });
  const warn = (code: string, message: string) => issues.push({ severity: 'warning', code, message });

  if (!(out.bytes > 0)) err('EMPTY_FILE', 'Output file is empty.');
  if (out.container.toLowerCase() !== 'mp4') err('CONTAINER', `Expected mp4 container, got "${out.container}".`);
  if (!CODEC_NAMES[req.codec].includes(out.videoCodec.toLowerCase())) err('VIDEO_CODEC', `Requested ${req.codec}, file contains "${out.videoCodec}".`);

  // The request is the DISPLAY size the user asked for. A file may store landscape pixels plus a rotation tag.
  const rot = ((out.rotationDegrees ?? 0) % 360 + 360) % 360;
  const swapped = rot === 90 || rot === 270;
  const dispW = swapped ? out.height : out.width;
  const dispH = swapped ? out.width : out.height;
  if (dispW !== req.width || dispH !== req.height) err('RESOLUTION', `Requested ${req.width}x${req.height} (as displayed), file displays ${dispW}x${dispH}.`);
  if (req.rotationDegrees !== undefined && rot !== req.rotationDegrees) err('ROTATION', `Requested rotation metadata ${req.rotationDegrees}°, file has ${rot}°.`);

  if (!Number.isFinite(out.fps) || Math.abs(out.fps - req.fps) > 0.5) err('FRAME_RATE', `Requested ${req.fps} fps, file is ${out.fps} fps.`);

  const durTol = Math.max(150, (2000 / req.fps));
  if (Math.abs(out.durationMs - req.durationMs) > durTol) err('DURATION', `Requested ${req.durationMs} ms, file is ${out.durationMs} ms (tolerance ${Math.round(durTol)} ms).`);

  if (out.videoBitrate !== undefined && req.bitrate > 0) {
    const ratio = out.videoBitrate / req.bitrate;
    // Hardware encoders are VBR: wide band, warning only.
    if (ratio > 2 || ratio < 0.25) warn('BITRATE', `Requested ~${req.bitrate} bps, measured ${out.videoBitrate} bps.`);
  }

  if (req.hasAudio) {
    if (!out.audioCodec) err('AUDIO_MISSING', 'Audio was requested but the file has no audio track.');
    else {
      if (!['aac', 'mp4a'].includes(out.audioCodec.toLowerCase())) err('AUDIO_CODEC', `Expected AAC, got "${out.audioCodec}".`);
      if (out.audioSampleRate !== req.audioSampleRate) err('AUDIO_SAMPLE_RATE', `Requested ${req.audioSampleRate} Hz, file is ${out.audioSampleRate} Hz.`);
      if (out.audioChannels !== req.audioChannels) err('AUDIO_CHANNELS', `Requested ${req.audioChannels} channel(s), file has ${out.audioChannels}.`);
    }
  } else if (out.audioCodec) warn('AUDIO_UNEXPECTED', 'File contains audio although none was requested.');

  return { ok: !issues.some(i => i.severity === 'error'), issues };
}
