export interface TimelineClip {
  id: string;
  sourceUri: string;
  sourceDurationMs: number;
  inMs: number;
  outMs: number;
  startMs: number;
  playbackRate: number;
  muted: boolean;
}

export interface TimelineProject {
  id: string;
  title: string;
  frameRate: number;
  width: number;
  height: number;
  clips: TimelineClip[];
  createdAt: number;
  updatedAt: number;
}

export function clipDurationMs(clip: TimelineClip): number {
  return Math.max(0, (clip.outMs - clip.inMs) / Math.max(0.01, clip.playbackRate));
}

export function timelineDurationMs(clips: TimelineClip[]): number {
  return clips.reduce((max, clip) => Math.max(max, clip.startMs + clipDurationMs(clip)), 0);
}

export function validateClip(clip: TimelineClip): string[] {
  const errors: string[] = [];
  if (!clip.sourceUri) errors.push('Clip source URI is missing.');
  if (!Number.isFinite(clip.sourceDurationMs) || clip.sourceDurationMs <= 0) errors.push('Source duration must be positive.');
  if (clip.inMs < 0 || clip.outMs > clip.sourceDurationMs || clip.outMs <= clip.inMs) errors.push('Trim points must be inside the source and OUT must be after IN.');
  if (!Number.isFinite(clip.startMs) || clip.startMs < 0) errors.push('Timeline start must be zero or greater.');
  if (!Number.isFinite(clip.playbackRate) || clip.playbackRate < 0.25 || clip.playbackRate > 4) errors.push('Playback rate must be between 0.25× and 4×.');
  return errors;
}

export function trimClip(clip: TimelineClip, inMs: number, outMs: number): TimelineClip {
  const next = {...clip, inMs, outMs};
  const errors = validateClip(next);
  if (errors.length) throw new Error(errors.join(' '));
  return next;
}

export function splitClip(clip: TimelineClip, sourceTimeMs: number): [TimelineClip, TimelineClip] {
  if (sourceTimeMs <= clip.inMs || sourceTimeMs >= clip.outMs) throw new Error('Split point must fall strictly inside the selected clip.');
  const left = {...clip, id: `${clip.id}-a`, outMs: sourceTimeMs};
  const right = {...clip, id: `${clip.id}-b`, inMs: sourceTimeMs,
    startMs: clip.startMs + clipDurationMs(left)};
  return [left, right];
}

export function normalizeTimeline(clips: TimelineClip[]): TimelineClip[] {
  let cursor = 0;
  return clips.map(clip => {
    const next = {...clip, startMs: cursor};
    cursor += clipDurationMs(next);
    return next;
  });
}
