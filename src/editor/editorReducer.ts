import type {AudioTrack} from './audioTracks';
import {normalizeAudioTracks, validateAudioTrack, updateAudioTrack} from './audioTracks';
import type {TimelineClip} from './timeline';
import type {MaskLayer} from './masks';
import {normalizeMasks, validateMask, updateMask} from './masks';
import {clipDurationMs, normalizeTimeline, splitClip, trimClip, validateClip} from './timeline';

export interface EditorState {
  clips: TimelineClip[];
  audioTracks: AudioTrack[];
  masks: MaskLayer[];
  selectedMaskId: string | null;
  selectedClipId: string | null;
  revision: number;
}
export type EditorAction =
  | {type: 'add'; clip: TimelineClip}
  | {type: 'select'; id: string | null}
  | {type: 'remove'; id: string}
  | {type: 'trim'; id: string; inMs: number; outMs: number}
  | {type: 'split'; id: string; sourceTimeMs: number}
  | {type: 'move'; id: string; direction: -1 | 1}
  | {type: 'mute'; id: string; muted: boolean}
  | {type: 'rate'; id: string; playbackRate: number}
  | {type: 'normalize'}
  | {type: 'hydrate'; clips: TimelineClip[]; audioTracks?: AudioTrack[]; masks?: MaskLayer[]}
  | {type: 'addAudio'; track: AudioTrack}
  | {type: 'removeAudio'; id: string}
  | {type: 'updateAudio'; id: string; patch: Partial<AudioTrack>}
  | {type: 'addMask'; mask: MaskLayer}
  | {type: 'removeMask'; id: string}
  | {type: 'selectMask'; id: string | null}
  | {type: 'updateMask'; id: string; patch: Partial<MaskLayer>};

export const initialEditorState: EditorState = {clips: [], audioTracks: [], masks: [], selectedMaskId: null, selectedClipId: null, revision: 0};

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  let clips = state.clips;
  let selectedClipId = state.selectedClipId;
  let audioTracks = state.audioTracks;
  let masks = state.masks;
  let selectedMaskId = state.selectedMaskId;
  switch (action.type) {
    case 'hydrate': {
      clips = normalizeTimeline(action.clips.filter(c => validateClip(c).length === 0));
      selectedClipId = clips[0]?.id ?? null;
      audioTracks = normalizeAudioTracks(action.audioTracks ?? []);
      masks = normalizeMasks(action.masks ?? []);
      selectedMaskId = masks[0]?.id ?? null;
      break;
    }
    case 'add': {
      const errors = validateClip(action.clip);
      if (errors.length) return state;
      if (clips.some(c => c.id === action.clip.id)) return state;
      clips = normalizeTimeline([...clips, {...action.clip, startMs: clips.reduce((max, c) => Math.max(max, c.startMs + clipDurationMs(c)), 0)}]);
      selectedClipId = action.clip.id;
      break;
    }
    case 'select': selectedClipId = action.id; break;
    case 'remove':
      clips = normalizeTimeline(clips.filter(c => c.id !== action.id));
      if (selectedClipId === action.id) selectedClipId = clips[0]?.id ?? null;
      break;
    case 'trim':
      clips = normalizeTimeline(clips.map(c => c.id === action.id ? trimClip(c, action.inMs, action.outMs) : c));
      break;
    case 'split': {
      const index = clips.findIndex(c => c.id === action.id);
      if (index < 0) return state;
      const pair = splitClip(clips[index], action.sourceTimeMs);
      clips = normalizeTimeline([...clips.slice(0, index), ...pair, ...clips.slice(index + 1)]);
      selectedClipId = pair[1].id;
      break;
    }
    case 'move': {
      const index = clips.findIndex(c => c.id === action.id);
      const target = index + action.direction;
      if (index < 0 || target < 0 || target >= clips.length) return state;
      const next = [...clips];
      [next[index], next[target]] = [next[target], next[index]];
      clips = normalizeTimeline(next);
      break;
    }
    case 'mute':
      clips = clips.map(c => c.id === action.id ? {...c, muted: action.muted} : c);
      break;
    case 'rate':
      if (!Number.isFinite(action.playbackRate) || action.playbackRate < 0.25 || action.playbackRate > 4) return state;
      clips = normalizeTimeline(clips.map(c => c.id === action.id ? {...c, playbackRate: action.playbackRate} : c));
      break;
    case 'addAudio':
      if (validateAudioTrack(action.track).length || audioTracks.some(t => t.id === action.track.id)) return state;
      audioTracks = [...audioTracks, action.track];
      break;
    case 'removeAudio':
      audioTracks = audioTracks.filter(t => t.id !== action.id);
      break;
    case 'updateAudio':
      audioTracks = updateAudioTrack(audioTracks, action.id, action.patch);
      break;
    case 'addMask':
      if (validateMask(action.mask).length || masks.some(m => m.id === action.mask.id)) return state;
      masks = [...masks, action.mask];
      selectedMaskId = action.mask.id;
      break;
    case 'removeMask':
      masks = masks.filter(m => m.id !== action.id);
      if (selectedMaskId === action.id) selectedMaskId = masks[0]?.id ?? null;
      break;
    case 'selectMask':
      selectedMaskId = action.id;
      break;
    case 'updateMask':
      masks = updateMask(masks, action.id, action.patch);
      break;
    case 'normalize': clips = normalizeTimeline(clips); break;
    default: return state;
  }
  return {clips, audioTracks, masks, selectedMaskId, selectedClipId, revision: state.revision + 1};
}
