import {editorReducer, initialEditorState} from './editorReducer';
import type {TimelineClip} from './timeline';

const clip = (id: string, startMs = 0): TimelineClip => ({
  id, sourceUri: `file://${id}.mp4`, sourceDurationMs: 10000,
  inMs: 0, outMs: 10000, startMs, playbackRate: 1, muted: false,
});

describe('editorReducer', () => {
  it('adds clips and lays them consecutively', () => {
    const one = editorReducer(initialEditorState, {type: 'add', clip: clip('a')});
    const two = editorReducer(one, {type: 'add', clip: clip('b')});
    expect(two.clips).toHaveLength(2);
    expect(two.clips[1].startMs).toBe(10000);
  });
  it('splits a clip into two adjacent source ranges', () => {
    const one = editorReducer(initialEditorState, {type: 'add', clip: clip('a')});
    const two = editorReducer(one, {type: 'split', id: 'a', sourceTimeMs: 4000});
    expect(two.clips).toHaveLength(2);
    expect(two.clips[0].outMs).toBe(4000);
    expect(two.clips[1].inMs).toBe(4000);
  });
  it('reorders and normalizes clips', () => {
    let state = editorReducer(initialEditorState, {type: 'add', clip: clip('a')});
    state = editorReducer(state, {type: 'add', clip: clip('b')});
    state = editorReducer(state, {type: 'move', id: 'b', direction: -1});
    expect(state.clips.map(c => c.id)).toEqual(['b', 'a']);
    expect(state.clips[1].startMs).toBe(10000);
  });
  it('rejects invalid playback rate without mutating state', () => {
    const one = editorReducer(initialEditorState, {type: 'add', clip: clip('a')});
    const two = editorReducer(one, {type: 'rate', id: 'a', playbackRate: 10});
    expect(two).toBe(one);
  });
});
