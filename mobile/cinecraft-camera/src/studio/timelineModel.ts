/** Timeline edit model: plain data and pure functions (no React), so the editing rules can be tested. */

/** A piece of the edit: a trimmed video or a photo shown for a while, with its own look and camera move. */
export interface Clip {
  id: string; uri: string; isVideo: boolean; name: string;
  /** Videos: trim points in the source (ms). Photos: inMs = 0, outMs = how long it is shown. */
  inMs: number; outMs: number;
  /** Full source length (videos), 0 if unknown. */
  srcMs: number;
  /** Look: 'own' (its LUT Studio grade), 'l:<saved look id>', 'p:<film preset id>' or null (no grade). */
  look: string | null;
  mute: boolean; move: 'none' | 'in' | 'out' | 'left' | 'right';
}
export interface Title {id: string; text: string; startMs: number; endMs: number; x: number; y: number; size: number; color: string; font: 'sans' | 'serif' | 'mono'; bg: boolean}
export interface EditProject {
  clips: Clip[]; titles: Title[];
  music: {uri: string; name: string; volume: number; inMs: number} | null;
  voice: {uri: string; volume: number; atMs: number} | null;
  /** 0 = like the first clip, else width / height. */
  aspect: number; height: number; vcr: boolean; bitrateMbps: number;
}
export const EMPTY_PROJECT: EditProject = {clips: [], titles: [], music: null, voice: null, aspect: 0, height: 1080, vcr: false, bitrateMbps: 0};

/** Shortest piece a split may leave behind. */
export const MIN_SPLIT_MS = 200;
export const clipLen = (c: Clip) => Math.max(0, c.outMs - c.inMs);

/** Splits clip `i` at `atMs` (source time). Photos have no source time: pass the point within how long they show. Null if too close to an end. */
export function splitClip(clips: Clip[], i: number, atMs: number, newId: string): Clip[] | null {
  const c = clips[i];
  if (!c) return null;
  const at = Math.round(atMs);
  if (at <= c.inMs + MIN_SPLIT_MS || at >= c.outMs - MIN_SPLIT_MS) return null;
  const a: Clip = {...c, outMs: at};
  const b: Clip = c.isVideo ? {...c, id: newId, inMs: at} : {...c, id: newId, inMs: 0, outMs: c.outMs - at};
  return [...clips.slice(0, i), a, b, ...clips.slice(i + 1)];
}

/** Swaps clip `i` with its neighbour; null when there is none on that side. */
export function moveClip(clips: Clip[], i: number, d: -1 | 1): Clip[] | null {
  const j = i + d;
  if (!clips[i] || !clips[j]) return null;
  const out = clips.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/* ── undo history ── */

export interface History<T> {past: T[]; present: T; future: T[]; tag: string | null; at: number}
export const HISTORY_LIMIT = 60;
/** Changes with the same tag closer together than this (a slider drag, typing a title) are one undo step. */
export const COALESCE_MS = 800;

export const newHistory = <T>(present: T): History<T> => ({past: [], present, future: [], tag: null, at: 0});

export function record<T>(h: History<T>, next: T, tag: string | null, now: number): History<T> {
  if (next === h.present) return h;
  if (tag !== null && tag === h.tag && now - h.at < COALESCE_MS) return {...h, present: next, future: [], at: now};
  return {past: [...h.past.slice(-(HISTORY_LIMIT - 1)), h.present], present: next, future: [], tag, at: now};
}
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return {past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], tag: null, at: 0};
}
export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return {past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), tag: null, at: 0};
}
