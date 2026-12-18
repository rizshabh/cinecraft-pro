import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The shot list: a production's planned shots, the one being filmed, and every take recorded for
 * each. The camera adds a take to the active shot whenever a photo or clip is saved, so the slate
 * (scene · shot · take) counts up on its own. Pure functions; the camera keeps the list in state.
 */
export type ShotStatus = 'planned' | 'captured' | 'select';

export interface Take {
  n: number;
  uri: string;
  isVideo: boolean;
  /** When it was recorded (ms since 1970). */
  at: number;
  durationMs?: number;
  /** Circled on set: a take worth using. */
  good?: boolean;
}

export interface ShotCard {
  id: string;
  scene: string;
  shot: string;
  description: string;
  lens: string;
  movement: string;
  frameRate: number;
  status: ShotStatus;
  notes: string;
  takes: Take[];
}

export interface ProductionSlate {
  projectTitle: string;
  director: string;
  cameraOperator: string;
  location: string;
  date: string;
  notes: string;
}

export interface ShotList {
  slate: ProductionSlate;
  shots: ShotCard[];
  /** The shot being filmed: new captures become its takes. */
  activeId: string | null;
}

export const MOVEMENTS = ['Static', 'Pan', 'Tilt', 'Push in', 'Pull out', 'Tracking', 'Handheld', 'Orbit', 'Crane', 'Zoom'];
export const LENSES = ['0.5×', '1×', '2×', '3×', '5×'];

export const EMPTY_SHOT_LIST: ShotList = {
  slate: {projectTitle: '', director: '', cameraOperator: '', location: '', date: '', notes: ''},
  shots: [],
  activeId: null,
};

let seq = 0;
const newId = () => `shot-${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** The shot number after `shot` ("3" → "4", "12A" → "13"); a blank or wordy one starts at "1". */
export function nextShotNumber(shot: string | undefined): string {
  const n = parseInt(shot ?? '', 10);
  return isFinite(n) ? String(n + 1) : '1';
}

export function createShotCard(partial: Partial<ShotCard> = {}, after?: ShotCard): ShotCard {
  return {
    id: newId(),
    scene: after?.scene ?? '1',
    shot: after ? nextShotNumber(after.shot) : '1',
    description: '', lens: '1×', movement: 'Static', frameRate: after?.frameRate ?? 24,
    status: 'planned', notes: '', takes: [],
    ...partial,
  };
}

/** A new shot at the end, continuing the last shot's scene and numbering. It becomes active when nothing is. */
export function addShot(list: ShotList, partial: Partial<ShotCard> = {}): ShotList {
  const card = createShotCard(partial, list.shots[list.shots.length - 1]);
  return {...list, shots: [...list.shots, card], activeId: list.activeId ?? card.id};
}

export function updateShot(list: ShotList, id: string, patch: Partial<Omit<ShotCard, 'id' | 'takes'>>): ShotList {
  return {...list, shots: list.shots.map(s => (s.id === id ? {...s, ...patch} : s))};
}

export function removeShot(list: ShotList, id: string): ShotList {
  return {...list, shots: list.shots.filter(s => s.id !== id), activeId: list.activeId === id ? null : list.activeId};
}

export function moveShot(list: ShotList, id: string, by: -1 | 1): ShotList {
  const i = list.shots.findIndex(s => s.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.shots.length) return list;
  const shots = [...list.shots];
  [shots[i], shots[j]] = [shots[j], shots[i]];
  return {...list, shots};
}

export function setActive(list: ShotList, id: string | null): ShotList {
  return {...list, activeId: id && list.shots.some(s => s.id === id) ? id : null};
}

export function activeShot(list: ShotList): ShotCard | null {
  return list.shots.find(s => s.id === list.activeId) ?? null;
}

export function nextTake(shot: ShotCard): number {
  return shot.takes.reduce((m, t) => Math.max(m, t.n), 0) + 1;
}

/** Scene · shot · take for the next capture of the active shot, or null when none is active. */
export function nextSlate(list: ShotList): {scene: string; shot: string; take: number} | null {
  const s = activeShot(list);
  return s ? {scene: s.scene, shot: s.shot, take: nextTake(s)} : null;
}

/** Adds a capture as the active shot's next take. A planned shot becomes captured. */
export function recordTake(list: ShotList, t: Omit<Take, 'n'>): {list: ShotList; take: Take; shot: ShotCard} | null {
  const s = activeShot(list);
  if (!s || !t.uri) return null;
  const take: Take = {...t, n: nextTake(s)};
  const shot: ShotCard = {...s, takes: [...s.takes, take], status: s.status === 'planned' ? 'captured' : s.status};
  return {list: {...list, shots: list.shots.map(x => (x.id === s.id ? shot : x))}, take, shot};
}

/** Circles (or un-circles) a take. A shot with a circled take is a select. */
export function toggleGood(list: ShotList, shotId: string, n: number): ShotList {
  return {
    ...list,
    shots: list.shots.map(s => {
      if (s.id !== shotId) return s;
      const takes = s.takes.map(t => (t.n === n ? {...t, good: !t.good} : t));
      const status: ShotStatus = takes.some(t => t.good) ? 'select' : takes.length ? 'captured' : 'planned';
      return {...s, takes, status};
    }),
  };
}

export function removeTake(list: ShotList, shotId: string, n: number): ShotList {
  return {
    ...list,
    shots: list.shots.map(s => {
      if (s.id !== shotId) return s;
      const takes = s.takes.filter(t => t.n !== n);
      const status: ShotStatus = takes.some(t => t.good) ? 'select' : takes.length ? 'captured' : 'planned';
      return {...s, takes, status};
    }),
  };
}

export function progress(list: ShotList): {total: number; captured: number; selects: number; takes: number} {
  return {
    total: list.shots.length,
    captured: list.shots.filter(s => s.status !== 'planned').length,
    selects: list.shots.filter(s => s.status === 'select').length,
    takes: list.shots.reduce((n, s) => n + s.takes.length, 0),
  };
}

/** The shot list as plain text, to share as a camera report. */
export function shotReport(list: ShotList): string {
  const {slate} = list;
  const head = [
    slate.projectTitle || 'Shot list',
    [slate.director && `Director: ${slate.director}`, slate.cameraOperator && `Camera: ${slate.cameraOperator}`].filter(Boolean).join('  ·  '),
    [slate.location && `Location: ${slate.location}`, slate.date && `Date: ${slate.date}`].filter(Boolean).join('  ·  '),
    slate.notes,
  ].filter(Boolean);
  const p = progress(list);
  head.push(`${p.captured}/${p.total} shots captured · ${p.takes} takes · ${p.selects} selects`);
  const body = list.shots.map(s => {
    const status = s.status === 'select' ? 'SELECT' : s.status === 'captured' ? 'CAPTURED' : 'PLANNED';
    const lines = [`Sc ${s.scene} / Sh ${s.shot}  [${status}]  ${s.lens} · ${s.movement} · ${s.frameRate} fps`];
    if (s.description) lines.push(`  ${s.description}`);
    if (s.notes) lines.push(`  Notes: ${s.notes}`);
    for (const t of s.takes) {
      const len = t.durationMs ? ` ${Math.round(t.durationMs / 1000)}s` : '';
      lines.push(`  Take ${t.n}${t.good ? ' (circled)' : ''} · ${t.isVideo ? 'video' : 'photo'}${len} · ${new Date(t.at).toLocaleString()}`);
    }
    return lines.join('\n');
  });
  return [...head, '', ...body].join('\n');
}

/** Older or damaged stored lists come back usable. */
export function normalizeShotList(raw: any): ShotList {
  if (!raw || typeof raw !== 'object') return EMPTY_SHOT_LIST;
  const str = (v: any, d = '') => (typeof v === 'string' ? v : d);
  const shots: ShotCard[] = Array.isArray(raw.shots) ? raw.shots.filter((s: any) => s && typeof s.id === 'string').map((s: any) => ({
    id: s.id, scene: str(s.scene, '1'), shot: str(s.shot, '1'), description: str(s.description), lens: str(s.lens, '1×'),
    movement: str(s.movement, 'Static'), frameRate: typeof s.frameRate === 'number' ? s.frameRate : 24,
    status: s.status === 'captured' || s.status === 'select' ? s.status : 'planned', notes: str(s.notes),
    takes: Array.isArray(s.takes) ? s.takes.filter((t: any) => t && typeof t.n === 'number' && typeof t.uri === 'string') : [],
  })) : [];
  const sl = raw.slate ?? {};
  return {
    slate: {projectTitle: str(sl.projectTitle), director: str(sl.director), cameraOperator: str(sl.cameraOperator),
      location: str(sl.location), date: str(sl.date), notes: str(sl.notes)},
    shots,
    activeId: shots.some(s => s.id === raw.activeId) ? raw.activeId : null,
  };
}

const KEY = 'cinecraft.shotList.v1';
export async function loadShotList(): Promise<ShotList> {
  try { return normalizeShotList(JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null')); } catch { return EMPTY_SHOT_LIST; }
}
export function saveShotList(list: ShotList) {
  AsyncStorage.setItem(KEY, JSON.stringify(list)).catch(() => {});
}
