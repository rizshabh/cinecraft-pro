import {matte, ratioLabel, validRatio} from './aspectRatio';

describe('frame ratio', () => {
  // A portrait 9:16 video frame on screen, 900 × 1600.
  const W = 900, H = 1600;

  it('masks nothing for the full frame or the frame\'s own shape', () => {
    expect(matte(W, H, null, false)).toBeNull();
    expect(matte(W, H, 9 / 16, false)).toBeNull();
    expect(matte(W, H, 16 / 9, true)).toBeNull();
  });

  it('puts bars above and below for a wider ratio held upright', () => {
    const m = matte(W, H, 1, false)!;
    expect(m.axis).toBe('horizontal');
    expect(m.bar).toBeCloseTo((1600 - 900) / 2);
  });

  it('puts bars at the sides for a narrower ratio held upright', () => {
    // 4:3 photo frame (3:4 upright) cut to 9:16
    const m = matte(900, 1200, 9 / 16, false)!;
    expect(m.axis).toBe('vertical');
    expect(m.bar).toBeCloseTo((900 - 1200 * 9 / 16) / 2);
  });

  it('turns the bars with the phone held sideways', () => {
    // Sideways the picture is 1600 wide and 900 high; 2.39 needs bars on its top and bottom,
    // which run down the screen's left and right edges.
    const m = matte(W, H, 2.39, true)!;
    expect(m.axis).toBe('vertical');
    expect(m.bar).toBeCloseTo((900 - 1600 / 2.39) / 2);
    const n = matte(W, H, 1, true)!;
    expect(n.axis).toBe('horizontal');
    expect(n.bar).toBeCloseTo((1600 - 900) / 2);
  });

  it('names ratios and drops unknown stored values', () => {
    expect(ratioLabel(null)).toBe('FULL');
    expect(ratioLabel(2.39)).toBe('2.39');
    expect(ratioLabel(16 / 9)).toBe('16:9');
    expect(validRatio(1.85)).toBe(1.85);
    expect(validRatio(1.5)).toBeNull();
    expect(validRatio('wide')).toBeNull();
  });
});
