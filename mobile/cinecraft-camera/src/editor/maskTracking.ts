import type {MaskKeyframe, MaskLayer} from './masks';
import {upsertMaskKeyframe} from './maskAnimation';

export type TrackingSource = 'manual' | 'imported' | 'detector';
export interface MaskTrackingSample extends MaskKeyframe {
  confidence: number;
  source: TrackingSource;
}
export function validateTrackingSample(sample: MaskTrackingSample): string[] {
  const errors: string[] = [];
  if (![sample.timeMs,sample.x,sample.y,sample.scaleX,sample.scaleY,sample.rotationDeg,sample.opacity,sample.confidence].every(Number.isFinite))
    errors.push('Tracking sample contains non-finite values.');
  if (sample.timeMs < 0 || sample.scaleX <= 0 || sample.scaleY <= 0 || sample.opacity < 0 || sample.opacity > 1)
    errors.push('Tracking sample geometry is out of range.');
  if (sample.confidence < 0 || sample.confidence > 1) errors.push('Tracking confidence must be between 0 and 1.');
  if (!['manual','imported','detector'].includes(sample.source)) errors.push('Unsupported tracking source.');
  return errors;
}
export function addTrackingSample(mask: MaskLayer, sample: MaskTrackingSample): MaskLayer {
  if (validateTrackingSample(sample).length) return mask;
  const keyframe: MaskKeyframe = {
    timeMs: sample.timeMs, x: sample.x, y: sample.y, scaleX: sample.scaleX,
    scaleY: sample.scaleY, rotationDeg: sample.rotationDeg, opacity: sample.opacity,
  };
  return upsertMaskKeyframe(mask, keyframe);
}
export function trackingCoverage(mask: MaskLayer, startMs: number, endMs: number): {
  keyframeCount: number; firstTimeMs: number | null; lastTimeMs: number | null; averageGapMs: number;
} {
  const frames = mask.keyframes.filter(k => k.timeMs >= startMs && k.timeMs <= endMs).sort((a,b)=>a.timeMs-b.timeMs);
  const gaps = frames.slice(1).map((frame,i)=>frame.timeMs-frames[i].timeMs);
  return {
    keyframeCount: frames.length,
    firstTimeMs: frames[0]?.timeMs ?? null,
    lastTimeMs: frames[frames.length-1]?.timeMs ?? null,
    averageGapMs: gaps.length ? gaps.reduce((sum,gap)=>sum+gap,0)/gaps.length : 0,
  };
}
