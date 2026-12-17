export type ExportProfileId = 'social-vertical' | 'web-1080' | 'web-4k' | 'archive-high';
export interface ExportProfile {
  id: ExportProfileId;
  title: string;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioBitrate: number;
  codec: 'H264' | 'HEVC';
  container: 'mp4';
}
export const EXPORT_PROFILES: ExportProfile[] = [
  {id: 'social-vertical', title: 'Social Vertical 1080×1920', width: 1080, height: 1920, fps: 30, videoBitrate: 12000000, audioBitrate: 192000, codec: 'H264', container: 'mp4'},
  {id: 'web-1080', title: 'Web 1080p', width: 1920, height: 1080, fps: 30, videoBitrate: 16000000, audioBitrate: 192000, codec: 'H264', container: 'mp4'},
  {id: 'web-4k', title: 'Web 4K', width: 3840, height: 2160, fps: 30, videoBitrate: 45000000, audioBitrate: 256000, codec: 'HEVC', container: 'mp4'},
  {id: 'archive-high', title: 'High Quality Archive', width: 3840, height: 2160, fps: 60, videoBitrate: 80000000, audioBitrate: 256000, codec: 'HEVC', container: 'mp4'},
];
export function estimateFileBytes(durationMs: number, videoBitrate: number, audioBitrate: number): number {
  if (![durationMs, videoBitrate, audioBitrate].every(Number.isFinite) || durationMs < 0 || videoBitrate < 0 || audioBitrate < 0) {
    throw new Error('Duration and bitrates must be finite non-negative numbers.');
  }
  return Math.ceil((durationMs / 1000) * (videoBitrate + audioBitrate) / 8 * 1.06);
}
export function profileCompatibility(profile: ExportProfile, supportedCodecs: string[], maxWidth: number, maxHeight: number, maxFps: number): {compatible: boolean; reasons: string[]} {
  const reasons: string[] = [];
  if (!supportedCodecs.includes(profile.codec)) reasons.push(`${profile.codec} encoder not reported.`);
  if (profile.width > maxWidth || profile.height > maxHeight) reasons.push('Requested dimensions exceed the reported maximum.');
  if (profile.fps > maxFps) reasons.push('Requested frame rate exceeds the reported maximum.');
  return {compatible: reasons.length === 0, reasons};
}
