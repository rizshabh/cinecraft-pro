import {cloneGrade, DEFAULT_GRADE, effectiveGrade, FILM_PRESETS, normalizeGrade, resetTool, withFilmBuild, withLook} from './gradeModel';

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

describe('film builder', () => {
  const base = cloneGrade(DEFAULT_GRADE);
  const on = (p: Partial<typeof base.filmb>) => ({...base, filmb: {...base.filmb, on: true, ...p}});

  it('does nothing while off', () => {
    expect(withFilmBuild(base)).toBe(base);
  });

  it('smaller formats add more grain and weave', () => {
    const f8 = withFilmBuild(on({format: '8mm'})); const f65 = withFilmBuild(on({format: '65mm'}));
    expect(f8.fx.grain).toBeGreaterThan(f65.fx.grain);
    expect(f8.fx.weave).toBeGreaterThan(f65.fx.weave);
  });

  it('a tungsten film in daylight goes cooler; texture only keeps the colour', () => {
    const t = withFilmBuild(on({stock: 'n500t', light: 'daylight'}));
    expect(t.temperature).toBeLessThan(-0.2);
    const tex = withFilmBuild(on({stock: 'n500t', light: 'daylight', texture: true}));
    expect(tex.temperature).toBe(0);
    expect(tex.fx.grain).toBeGreaterThan(0);
  });

  it('blends by amount and stays inside effectiveGrade', () => {
    const full = withFilmBuild(on({stock: 'r100'})); const half = withFilmBuild(on({stock: 'r100', amount: 0.5}));
    expect(half.contrast).toBeCloseTo(full.contrast / 2);
    expect(effectiveGrade(on({stock: 'r100'})).contrast).toBeCloseTo(full.contrast);
    expect(effectiveGrade({...on({stock: 'r100'}), off: ['filmbuild']}).contrast).toBe(0);
  });

  it('every film look has its own id', () => {
    const ids = FILM_PRESETS.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('resets one tool, switches it back on and leaves the rest', () => {
    const g = {...cloneGrade(DEFAULT_GRADE), exposure: 1, temperature: 0.3, off: ['light' as const]};
    const r = resetTool(g, 'light');
    expect(r.exposure).toBe(0);
    expect(r.temperature).toBe(0.3);
    expect(r.off).toEqual([]);
  });

  it('grain off also stops the frame jitter', () => {
    const g = cloneGrade(DEFAULT_GRADE); g.fx.grain = 0.5; g.fx.jitter = 0.4; g.off = ['grain'];
    expect(effectiveGrade(g).fx.jitter).toBe(0);
  });

  it('old grades get empty colour ranges', () => {
    const g = normalizeGrade({exposure: 0});
    expect(g.ranges).toHaveLength(8);
    expect(g.ranges.every(r => r.length === 5 && r.every(v => v === 0))).toBe(true);
    expect(g.filmb.on).toBe(false);
  });
});
