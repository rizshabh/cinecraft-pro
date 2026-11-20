import type {AudioTrack} from './audioTracks';
import {audioTrackDurationMs, audioEnvelopeGain} from './audioTracks';

export interface AudioPlaybackCommand {
  trackId: string;
  sourceUri: string;
  shouldPlay: boolean;
  seekSeconds: number;
  volume: number;
}
/** Derives the state each independent audio player needs at a timeline clock position.
 * The host UI/native player is responsible for applying seeks and volume changes. */
export function audioPlaybackCommands(tracks: AudioTrack[], timelineTimeMs: number, timelinePlaying: boolean): AudioPlaybackCommand[] {
  return tracks.map(track => {
    const local=timelineTimeMs-track.timelineStartMs;
    const inRange=local>=0 && local<audioTrackDurationMs(track);
    return {
      trackId:track.id, sourceUri:track.sourceUri,
      shouldPlay:timelinePlaying && inRange && !track.muted,
      seekSeconds:(track.sourceInMs+Math.max(0,Math.min(audioTrackDurationMs(track),local)))/1000,
      volume:audioEnvelopeGain(track,timelineTimeMs),
    };
  });
}
