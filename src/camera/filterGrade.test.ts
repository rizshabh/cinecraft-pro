import {buildToneCurves, gradeChannel, gradeColor, srgbDecode, srgbEncode} from './filterGrade';
import {FILTER_PRESETS} from './filterPresets';

describe('filterGrade', () => {
  it('round-trips sRGB transfer', () => {
    for (const v of [0, 0.02, 0.18, 0.5, 0.9, 1]) {
      expect(srgbEncode(srgbDecode(v))).toBeCloseTo(v, 5);
    }
  });

  it('produces Camera2-valid curves for every preset', () => {
    for (const preset of FILTER_PRESETS) {
      const curves = buildToneCurves(preset.grade);
      for (const ch of [curves.r, curves.g, curves.b]) {
        expect(ch.length % 2).toBe(0);
        expect(ch[0]).toBe(0);
        expect(ch[ch.length - 2]).toBe(1);
        for (let i = 2; i < ch.length; i += 2) {
          expect(ch[i]).toBeGreaterThan(ch[i - 2]); // strictly increasing inputs
          expect(ch[i + 1]).toBeGreaterThanOrEqual(ch[i - 1]); // monotonic outputs
          expect(ch[i + 1]).toBeLessThanOrEqual(1);
          expect(ch[i + 1]).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('warms and cools in the expected direction', () => {
    const mid = 0.18;
    expect(gradeChannel(mid, 0, {temperature: 1})).toBeGreaterThan(gradeChannel(mid, 2, {temperature: 1}));
    expect(gradeChannel(mid, 2, {temperature: -1})).toBeGreaterThan(gradeChannel(mid, 0, {temperature: -1}));
  });

  it('fade lifts the black point', () => {
    expect(gradeChannel(0, 1, {fade: 0.1})).toBeCloseTo(0.1, 5);
  });

  it('neutral grade leaves thumbnail colours unchanged', () => {
    expect(gradeColor('#7FA7D6', {})).toBe('#7fa7d6');
  });

  it('has unique preset ids', () => {
    const ids = FILTER_PRESETS.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
