export interface ExposureReading {
  ire: number;
  zone: 'below-black' | 'deep-shadow' | 'shadow' | 'midtone' | 'highlight' | 'near-white' | 'above-white';
  clippedLow: boolean;
  clippedHigh: boolean;
}

/**
 * Approximate IRE mapping for 8-bit video-range luma (Y' 16..235).
 * This is not a log/RAW transform and must not be treated as calibrated waveform data.
 */
export function videoLumaToIRE(y: number): number {
  if (!Number.isFinite(y)) return 0;
  return Math.max(0, Math.min(100, ((y - 16) / 219) * 100));
}

export function classifyVideoLuma(y: number): ExposureReading {
  const ire = videoLumaToIRE(y);
  let zone: ExposureReading['zone'];
  if (y < 16) zone = 'below-black';
  else if (ire < 10) zone = 'deep-shadow';
  else if (ire < 30) zone = 'shadow';
  else if (ire < 65) zone = 'midtone';
  else if (ire < 85) zone = 'highlight';
  else if (ire <= 100) zone = 'near-white';
  else zone = 'above-white';
  return {ire, zone, clippedLow: y <= 16, clippedHigh: y >= 235};
}

export function meanLumaToIRE(meanY: number | undefined): number | undefined {
  if (meanY === undefined || !Number.isFinite(meanY)) return undefined;
  return videoLumaToIRE(meanY);
}

export const EXPOSURE_ZONE_MARKERS = [
  {ire: 0, label: 'BLACK'},
  {ire: 10, label: 'SHADOW'},
  {ire: 18, label: 'DARK SKIN*'},
  {ire: 40, label: 'MID'},
  {ire: 55, label: 'LIGHT SKIN*'},
  {ire: 70, label: 'HIGHLIGHT'},
  {ire: 90, label: 'NEAR WHITE'},
  {ire: 100, label: 'WHITE'},
] as const;
