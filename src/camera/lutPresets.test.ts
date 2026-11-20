import {CINEMA_LUT_PRESETS, getLutPresetById, applyCinemaLutToRgb} from './lutPresets';

describe('Cinema LUT Presets System', () => {
  it('exposes comprehensive cinema presets including LOG conversion and film print', () => {
    expect(CINEMA_LUT_PRESETS.length).toBeGreaterThanOrEqual(8);
    const arri = getLutPresetById('arri_rec709');
    expect(arri.id).toBe('arri_rec709');
    expect(arri.name).toContain('ARRI');
    expect(arri.category).toBe('LOG Conversion');
  });

  it('falls back gracefully to default preset on unknown id', () => {
    const fallback = getLutPresetById('non_existent_id');
    expect(fallback).toBeDefined();
    expect(fallback.id).toBe('arri_rec709');
  });

  it('applies LUT transform to normalized RGB accurately with intensity blending', () => {
    const tealOrange = getLutPresetById('teal_orange');
    const inputRgb: [number, number, number] = [0.5, 0.5, 0.5];

    // At 0% intensity, returns identical original RGB
    const zeroGraded = applyCinemaLutToRgb(inputRgb, tealOrange, 0.0);
    expect(zeroGraded[0]).toBeCloseTo(0.5, 2);
    expect(zeroGraded[1]).toBeCloseTo(0.5, 2);
    expect(zeroGraded[2]).toBeCloseTo(0.5, 2);

    // At 100% intensity, applies color transformation
    const fullGraded = applyCinemaLutToRgb(inputRgb, tealOrange, 1.0);
    expect(fullGraded[0]).toBeGreaterThanOrEqual(0);
    expect(fullGraded[0]).toBeLessThanOrEqual(1);
    expect(fullGraded[1]).toBeGreaterThanOrEqual(0);
    expect(fullGraded[1]).toBeLessThanOrEqual(1);
    expect(fullGraded[2]).toBeGreaterThanOrEqual(0);
    expect(fullGraded[2]).toBeLessThanOrEqual(1);
  });

  it('correctly produces monochrome RGB for film noir preset', () => {
    const filmNoir = getLutPresetById('film_noir');
    const inputRgb: [number, number, number] = [0.8, 0.4, 0.2];
    const graded = applyCinemaLutToRgb(inputRgb, filmNoir, 1.0);
    // In monochrome, R, G, B channels should be essentially equal
    expect(graded[0]).toBeCloseTo(graded[1], 1);
    expect(graded[1]).toBeCloseTo(graded[2], 1);
  });
});
