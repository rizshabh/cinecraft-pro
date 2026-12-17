import type {TimelineClip} from './timeline';
import {clipDurationMs} from './timeline';

export interface PlaybackPosition {
  clipIndex: number;
  sourceTimeMs: number;
  timelineTimeMs: number;
}
export function playbackPosition(clips: TimelineClip[], clipIndex: number, sourceTimeMs: number): PlaybackPosition | null {
  const clip = clips[clipIndex];
  if (!clip) return null;
  const clamped = Math.min(clip.outMs, Math.max(clip.inMs, sourceTimeMs));
  return {
    clipIndex,
    sourceTimeMs: clamped,
    timelineTimeMs: clips.slice(0, clipIndex).reduce((sum, item) => sum + clipDurationMs(item), 0)
      + (clamped - clip.inMs) / Math.max(0.01, clip.playbackRate),
  };
}
export function nextPlaybackClipIndex(clips: TimelineClip[], currentIndex: number): number | null {
  if (currentIndex < 0 || currentIndex >= clips.length - 1) return null;
  return currentIndex + 1;
}
export function shouldAdvanceAtSourceTime(clip: TimelineClip, sourceTimeMs: number): boolean {
  return Number.isFinite(sourceTimeMs) && sourceTimeMs >= clip.outMs;
}
export function sourceSeekSeconds(clip: TimelineClip): number {
  return clip.inMs / 1000;
}
