import {COALESCE_MS, HISTORY_LIMIT, moveClip, newHistory, record, redo, splitClip, undo, clipLen, type Clip} from './timelineModel';

const clip = (p: Partial<Clip> = {}): Clip => ({id: 'a', uri: 'file://a', isVideo: true, name: 'A', inMs: 1000, outMs: 5000, srcMs: 8000, look: null, mute: false, move: 'none', ...p});

describe('timeline clips', () => {
  it('splits a video at the playhead without losing or repeating time', () => {
    const out = splitClip([clip()], 0, 2500, 'b')!;
    expect(out.map(c => [c.id, c.inMs, c.outMs])).toEqual([['a', 1000, 2500], ['b', 2500, 5000]]);
  });
  it('splits a photo into two that add up to the same duration', () => {
    const out = splitClip([clip({isVideo: false, inMs: 0, outMs: 3001})], 0, 1500, 'b')!;
    expect(out[1].inMs).toBe(0);
    expect(clipLen(out[0]) + clipLen(out[1])).toBe(3001);
  });
  it('refuses to split next to an end or when there is no clip', () => {
    expect(splitClip([clip()], 0, 1100, 'b')).toBeNull();
    expect(splitClip([clip()], 0, 4900, 'b')).toBeNull();
    expect(splitClip([], 0, 10, 'b')).toBeNull();
  });
  it('moves a clip and stops at the ends', () => {
    const cs = [clip(), clip({id: 'b'})];
    expect(moveClip(cs, 0, 1)!.map(c => c.id)).toEqual(['b', 'a']);
    expect(moveClip(cs, 0, -1)).toBeNull();
    expect(moveClip(cs, 1, 1)).toBeNull();
  });
});

describe('undo history', () => {
  it('undoes and redoes', () => {
    let h = record(record(newHistory(0), 1, null, 0), 2, null, 1);
    h = undo(h); expect(h.present).toBe(1);
    h = undo(h); expect(h.present).toBe(0);
    expect(undo(h)).toBe(h);
    h = redo(redo(h)); expect(h.present).toBe(2);
    expect(redo(h)).toBe(h);
  });
  it('makes one slider drag one step, but keeps a later drag separate', () => {
    let h = newHistory(0);
    for (let i = 1; i <= 20; i++) h = record(h, i, 'trim', i * 16);
    expect(h.past).toEqual([0]);
    h = record(h, 99, 'trim', 320 + COALESCE_MS);
    expect(h.past).toEqual([0, 20]);
  });
  it('never merges separate actions, however fast', () => {
    const h = record(record(newHistory(0), 1, null, 0), 2, null, 1);
    expect(h.past).toEqual([0, 1]);
  });
  it('does not merge a new drag into a state reached by undo', () => {
    let h = record(record(newHistory(0), 1, 'x', 10), 2, 'y', 20);
    h = record(undo(h), 5, 'x', 30);
    expect(h.past).toEqual([0, 1]);
    expect(h.future).toEqual([]);
  });
  it('ignores no-op changes and stays bounded', () => {
    let h = newHistory(0);
    expect(record(h, 0, null, 0)).toBe(h);
    for (let i = 1; i < 200; i++) h = record(h, i, null, i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
  });
});
