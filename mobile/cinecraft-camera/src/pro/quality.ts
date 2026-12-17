export interface QualityWarning { code: string; severity: 'info' | 'warning' | 'error'; message: string; }
export function validateRecordingRequest(input: {
  width: number; height: number; fps: number; bitrate: number;
  codec: string; hdr: boolean; platform: string;
  availableCodecs: string[]; availableFps: number[];
}): QualityWarning[] {
  const warnings: QualityWarning[] = [];
  if (!input.availableCodecs.includes(input.codec)) warnings.push({code: 'codec-unavailable', severity: 'error', message: `${input.codec} is not reported by the device encoder inventory.`});
  if (!input.availableFps.includes(input.fps)) warnings.push({code: 'fps-unreported', severity: 'warning', message: `${input.fps} fps is not in the reported frame-rate list; the native camera may reject or negotiate another rate.`});
  if (input.width <= 0 || input.height <= 0 || input.bitrate <= 0) warnings.push({code: 'invalid-recording-values', severity: 'error', message: 'Resolution and bitrate must be positive.'});
  if (input.hdr && input.codec !== 'HEVC') warnings.push({code: 'hdr-codec', severity: 'error', message: 'The experimental HDR path requires HEVC.'});
  if (input.hdr && input.platform !== 'ios') warnings.push({code: 'hdr-platform', severity: 'error', message: 'HDR recording is not implemented for Android in this build.'});
  if (input.bitrate > 80000000) warnings.push({code: 'high-bitrate', severity: 'warning', message: 'Very high bitrates may cause thermal, storage or encoder limits.'});
  return warnings;
}
