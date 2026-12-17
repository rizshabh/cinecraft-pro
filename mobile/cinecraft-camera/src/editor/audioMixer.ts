import type {AudioTrack} from './audioTracks';
import {audioEnvelopeGain, validateAudioTrack} from './audioTracks';

export interface DecodedPcmTrack {
  track: AudioTrack;
  /** Interleaved Float32 PCM, normalized to [-1, 1]. */
  samples: Float32Array;
  sampleRate: number;
  channels: 1 | 2;
}
export interface MixedPcmChunk {
  startTimeMs: number;
  sampleRate: number;
  channels: 2;
  samples: Float32Array;
}
export function mixAudioTracks(
  tracks: DecodedPcmTrack[], startTimeMs: number, durationMs: number,
  outputSampleRate = 48000,
): MixedPcmChunk {
  if (!Number.isFinite(startTimeMs) || startTimeMs < 0 || !Number.isFinite(durationMs) || durationMs <= 0)
    throw new Error('Audio mix window must have a non-negative start and positive duration.');
  if (!Number.isInteger(outputSampleRate) || outputSampleRate < 8000 || outputSampleRate > 192000)
    throw new Error('Unsupported output sample rate.');
  const frameCount = Math.max(1, Math.round(durationMs * outputSampleRate / 1000));
  const output = new Float32Array(frameCount * 2);
  for (const decoded of tracks) {
    const errors = validateAudioTrack(decoded.track);
    if (errors.length) throw new Error(`Invalid audio track ${decoded.track.id}: ${errors.join(' ')}`);
    if (!Number.isInteger(decoded.sampleRate) || decoded.sampleRate < 8000 || ![1, 2].includes(decoded.channels))
      throw new Error(`Invalid decoded PCM format for ${decoded.track.id}.`);
    if (decoded.samples.length % decoded.channels !== 0) throw new Error('PCM sample buffer is not channel aligned.');
    const track = decoded.track;
    for (let frame = 0; frame < frameCount; frame++) {
      const timelineMs = startTimeMs + frame * 1000 / outputSampleRate;
      const localMs = timelineMs - track.timelineStartMs;
      if (localMs < 0 || localMs >= track.sourceOutMs - track.sourceInMs) continue;
      const gain = audioEnvelopeGain(track, timelineMs);
      if (gain <= 0) continue;
      const sourceMs = track.sourceInMs + localMs;
      const sourceFrame = Math.floor(sourceMs * decoded.sampleRate / 1000);
      const sourceFrames = decoded.samples.length / decoded.channels;
      if (sourceFrame >= sourceFrames) continue;
      const left = decoded.samples[sourceFrame * decoded.channels];
      const right = decoded.channels === 1 ? left : decoded.samples[sourceFrame * 2 + 1];
      output[frame * 2] += left * gain;
      output[frame * 2 + 1] += right * gain;
    }
  }
  // Hard clipping is avoided with a deterministic soft limiter.
  for (let i = 0; i < output.length; i++) {
    const x = output[i];
    output[i] = x / (1 + Math.abs(x));
  }
  return {startTimeMs, sampleRate: outputSampleRate, channels: 2, samples: output};
}
export function floatPcmToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    out[i] = value < 0 ? Math.round(value * 32768) : Math.round(value * 32767);
  }
  return out;
}
