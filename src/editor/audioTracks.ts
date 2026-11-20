export interface AudioTrack {
  id: string;
  sourceUri: string;
  fileName: string;
  sourceDurationMs: number;
  sourceInMs: number;
  sourceOutMs: number;
  timelineStartMs: number;
  volume: number;
  fadeInMs: number;
  fadeOutMs: number;
  muted: boolean;
}
export function audioTrackDurationMs(track: AudioTrack): number {
  return Math.max(0, track.sourceOutMs - track.sourceInMs);
}
export function validateAudioTrack(track: AudioTrack): string[] {
  const errors: string[] = [];
  if (!track.id || !track.sourceUri) errors.push('Audio track identity or source is missing.');
  if (!Number.isFinite(track.sourceDurationMs) || track.sourceDurationMs <= 0) errors.push('Audio duration must be positive.');
  if (!Number.isFinite(track.sourceInMs) || !Number.isFinite(track.sourceOutMs) ||
      track.sourceInMs < 0 || track.sourceOutMs > track.sourceDurationMs ||
      track.sourceOutMs <= track.sourceInMs) errors.push('Audio trim points are invalid.');
  if (!Number.isFinite(track.timelineStartMs) || track.timelineStartMs < 0) errors.push('Audio timeline start is invalid.');
  if (!Number.isFinite(track.volume) || track.volume < 0 || track.volume > 1) errors.push('Audio volume must be between 0 and 1.');
  if (!Number.isFinite(track.fadeInMs) || !Number.isFinite(track.fadeOutMs) ||
      track.fadeInMs < 0 || track.fadeOutMs < 0 ||
      track.fadeInMs + track.fadeOutMs > audioTrackDurationMs(track)) errors.push('Audio fades exceed the trimmed track duration.');
  return errors;
}
export function normalizeAudioTracks(tracks: AudioTrack[]): AudioTrack[] {
  return tracks.filter(track => validateAudioTrack(track).length === 0);
}
export function audioEnvelopeGain(track: AudioTrack, timelineTimeMs: number): number {
  if (track.muted) return 0;
  const local = timelineTimeMs - track.timelineStartMs;
  const duration = audioTrackDurationMs(track);
  if (local < 0 || local > duration) return 0;
  let gain = track.volume;
  if (track.fadeInMs > 0 && local < track.fadeInMs) gain *= local / track.fadeInMs;
  const remaining = duration - local;
  if (track.fadeOutMs > 0 && remaining < track.fadeOutMs) gain *= Math.max(0, remaining / track.fadeOutMs);
  return Math.max(0, Math.min(1, gain));
}
export function updateAudioTrack(tracks: AudioTrack[], id: string, patch: Partial<AudioTrack>): AudioTrack[] {
  return tracks.map(track => {
    if (track.id !== id) return track;
    const next = {...track, ...patch};
    return validateAudioTrack(next).length === 0 ? next : track;
  });
}
