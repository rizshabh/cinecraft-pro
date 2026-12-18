jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
import {
  EMPTY_SHOT_LIST, addShot, moveShot, nextShotNumber, nextSlate, normalizeShotList, progress, recordTake,
  removeShot, removeTake, setActive, shotReport, toggleGood, updateShot,
} from './shotPlanner';

const take = (uri: string) => ({uri, isVideo: true, at: Date.UTC(2026, 11, 18, 12), durationMs: 8000});

describe('shot list', () => {
  it('numbers new shots after the last one and makes the first active', () => {
    let l = addShot(EMPTY_SHOT_LIST, {scene: '4', description: 'Wide of the street'});
    l = addShot(l);
    l = addShot(l);
    expect(l.shots.map(s => `${s.scene}/${s.shot}`)).toEqual(['4/1', '4/2', '4/3']);
    expect(l.activeId).toBe(l.shots[0].id);
    expect(nextShotNumber('12A')).toBe('13');
    expect(nextShotNumber('insert')).toBe('1');
  });

  it('counts takes up on the active shot and marks it captured', () => {
    let l = addShot(EMPTY_SHOT_LIST);
    expect(nextSlate(l)).toEqual({scene: '1', shot: '1', take: 1});
    const a = recordTake(l, take('content://1'))!;
    expect(a.take.n).toBe(1);
    l = a.list;
    l = recordTake(l, take('content://2'))!.list;
    expect(nextSlate(l)!.take).toBe(3);
    expect(l.shots[0].status).toBe('captured');
    expect(l.shots[0].takes.map(t => t.uri)).toEqual(['content://1', 'content://2']);
  });

  it('records nothing without an active shot', () => {
    let l = addShot(EMPTY_SHOT_LIST);
    l = setActive(l, null);
    expect(recordTake(l, take('content://1'))).toBeNull();
    expect(nextSlate(l)).toBeNull();
    expect(setActive(l, 'no-such-shot').activeId).toBeNull();
  });

  it('turns a shot into a select when a take is circled, and back', () => {
    let l = addShot(EMPTY_SHOT_LIST);
    l = recordTake(l, take('content://1'))!.list;
    const id = l.shots[0].id;
    l = toggleGood(l, id, 1);
    expect(l.shots[0].status).toBe('select');
    expect(progress(l)).toEqual({total: 1, captured: 1, selects: 1, takes: 1});
    l = toggleGood(l, id, 1);
    expect(l.shots[0].status).toBe('captured');
    l = removeTake(l, id, 1);
    expect(l.shots[0].status).toBe('planned');
  });

  it('keeps the next take number after a take is deleted', () => {
    let l = addShot(EMPTY_SHOT_LIST);
    l = recordTake(l, take('content://1'))!.list;
    l = recordTake(l, take('content://2'))!.list;
    l = removeTake(l, l.shots[0].id, 1);
    expect(nextSlate(l)!.take).toBe(3);
  });

  it('edits, reorders and removes shots', () => {
    let l = addShot(addShot(EMPTY_SHOT_LIST));
    const [a, b] = l.shots;
    l = updateShot(l, b.id, {description: 'Close-up', lens: '3×'});
    expect(l.shots[1]).toMatchObject({description: 'Close-up', lens: '3×'});
    l = moveShot(l, b.id, -1);
    expect(l.shots[0].id).toBe(b.id);
    expect(moveShot(l, b.id, -1)).toBe(l);
    l = removeShot(l, a.id);
    expect(l.shots.map(s => s.id)).toEqual([b.id]);
    expect(l.activeId).toBeNull();
  });

  it('writes a camera report', () => {
    let l = addShot({...EMPTY_SHOT_LIST, slate: {...EMPTY_SHOT_LIST.slate, projectTitle: 'Night Run', director: 'A. Rao'}},
      {description: 'Runner passes the lamp'});
    l = recordTake(l, take('content://1'))!.list;
    l = toggleGood(l, l.shots[0].id, 1);
    const r = shotReport(l);
    expect(r).toContain('Night Run');
    expect(r).toContain('Director: A. Rao');
    expect(r).toContain('Sc 1 / Sh 1  [SELECT]');
    expect(r).toContain('Take 1 (circled) · video 8s');
    expect(r).toContain('1/1 shots captured · 1 takes · 1 selects');
  });

  it('reads back damaged or old stored lists safely', () => {
    expect(normalizeShotList(null)).toEqual(EMPTY_SHOT_LIST);
    const l = normalizeShotList({shots: [{id: 'x', scene: 2, takes: [{n: 1, uri: 'u'}, {bad: true}]}, null], activeId: 'gone'});
    expect(l.shots).toHaveLength(1);
    expect(l.shots[0]).toMatchObject({scene: '1', lens: '1×', status: 'planned'});
    expect(l.shots[0].takes).toHaveLength(1);
    expect(l.activeId).toBeNull();
  });
});
