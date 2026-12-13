import {cloneGrade, DEFAULT_GRADE, effectiveGrade, FILM_PRESETS, normalizeGrade, withLook} from './gradeModel';

describe('film look layer', () => {
  const base = {...cloneGrade(DEFAULT_GRADE), exposure: 0.4, temperature: 0.2};
  const preset = FILM_PRESETS.find(p => p.id === 'tungsten')!;
  const full = preset.apply(cloneGrade(base));

  it('leaves the grade alone without a look or at 0%', () => {
    expect(withLook(base)).toBe(base);
    expect(withLook({...base, look: {id: 'tungsten', amount: 0}})).toEqual({...base, look: {id: 'tungsten', amount: 0}});
  });

  it('applies the whole look at 100% and keeps the user settings it does not touch', () => {
    const g = withLook({...base, look: {id: 'tungsten', amount: 1}});
    expect(g.temperature).toBeCloseTo(full.temperature);
    expect(g.fx.halation).toBeCloseTo(full.fx.halation);
    expect(g.exposure).toBeCloseTo(0.4);
    expect(g.look).toBeNull();
  });

  it('blends half way at 50%', () => {
    const g = withLook({...base, look: {id: 'tungsten', amount: 0.5}});
    expect(g.temperature).toBeCloseTo((base.temperature + full.temperature) / 2);
    expect(g.split.shSat).toBeCloseTo(full.split.shSat / 2);
  });

  it('is dropped when the Film looks tool is switched off', () => {
    const g = effectiveGrade({...base, look: {id: 'tungsten', amount: 1}, off: ['filmlooks']});
    expect(g.temperature).toBeCloseTo(0.2);
  });

  it('upgrades old saved grades with the new fields', () => {
    const g = normalizeGrade({exposure: 0.1, hsl: {hue: Array(8).fill(0), sat: Array(8).fill(0), lum: Array(8).fill(0)}});
    expect(g.hsl.den).toEqual(Array(8).fill(0));
    expect(g.sep).toEqual({amount: 0, hue: 25});
    expect(g.look).toBeNull();
    expect(g.fx.vigMid).toBe(0.5);
  });
});
