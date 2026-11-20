import type {MaskKeyframe, MaskLayer, Point2D} from './masks';
import {normalizeMasks} from './masks';

export interface EvaluatedMask {
  center: Point2D;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  opacity: number;
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
function interpolate(a: MaskKeyframe, b: MaskKeyframe, timeMs: number): EvaluatedMask {
  const span = Math.max(1, b.timeMs - a.timeMs);
  const t = clamp01((timeMs - a.timeMs) / span);
  // Rotation follows the shortest angular path to avoid a full spin at 359° -> 1°.
  const delta = ((b.rotationDeg - a.rotationDeg + 540) % 360) - 180;
  return {
    center: {x: a.x + (b.x-a.x)*t, y: a.y + (b.y-a.y)*t},
    scaleX: a.scaleX + (b.scaleX-a.scaleX)*t,
    scaleY: a.scaleY + (b.scaleY-a.scaleY)*t,
    rotationDeg: a.rotationDeg + delta*t,
    opacity: a.opacity + (b.opacity-a.opacity)*t,
  };
}
export function evaluateMaskAtTime(mask: MaskLayer, timeMs: number): EvaluatedMask {
  const frames = [...mask.keyframes].sort((a,b) => a.timeMs-b.timeMs);
  if (!frames.length) return {
    center: {...mask.center}, scaleX: 1, scaleY: 1,
    rotationDeg: mask.rotationDeg, opacity: mask.opacity,
  };
  if (timeMs <= frames[0].timeMs) {
    const k = frames[0];
    return {center: {x:k.x,y:k.y}, scaleX:k.scaleX, scaleY:k.scaleY, rotationDeg:k.rotationDeg, opacity:k.opacity};
  }
  const last = frames[frames.length-1];
  if (timeMs >= last.timeMs) return {
    center: {x:last.x,y:last.y}, scaleX:last.scaleX, scaleY:last.scaleY,
    rotationDeg:last.rotationDeg, opacity:last.opacity,
  };
  for (let i=0;i<frames.length-1;i++) {
    if (timeMs >= frames[i].timeMs && timeMs <= frames[i+1].timeMs)
      return interpolate(frames[i], frames[i+1], timeMs);
  }
  return {center:{...mask.center},scaleX:1,scaleY:1,rotationDeg:mask.rotationDeg,opacity:mask.opacity};
}
export function upsertMaskKeyframe(mask: MaskLayer, keyframe: MaskKeyframe): MaskLayer {
  const without = mask.keyframes.filter(k => k.timeMs !== keyframe.timeMs);
  return {...mask, keyframes: [...without, keyframe].sort((a,b)=>a.timeMs-b.timeMs)};
}
export function removeMaskKeyframe(mask: MaskLayer, timeMs: number): MaskLayer {
  return {...mask, keyframes: mask.keyframes.filter(k => k.timeMs !== timeMs)};
}
/** Applies a tracked translation/scale/rotation sample as a keyframe. This is a tracking-data
 * ingestion seam; automatic subject tracking is not claimed by this pure module. */
export function applyTrackingSample(mask: MaskLayer, timeMs: number, sample: MaskKeyframe): MaskLayer {
  return upsertMaskKeyframe(mask, {...sample, timeMs});
}
export function sanitizeMaskAnimation(masks: MaskLayer[]): MaskLayer[] {
  return normalizeMasks(masks).map(mask => ({...mask, keyframes: [...mask.keyframes].sort((a,b)=>a.timeMs-b.timeMs)}));
}
