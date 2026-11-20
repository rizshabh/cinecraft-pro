import {createMaskLayer, validateMask} from './masks';
import {sampleMaskCoverage, combinedMaskCoverage} from './maskGeometry';
import {evaluateMaskAtTime, upsertMaskKeyframe, applyTrackingSample} from './maskAnimation';
import {audioPlaybackCommands} from './audioSync';

describe('CineCraft masking and sync modules', () => {
  it('validates and samples an ellipse mask', () => {
    const mask = createMaskLayer('ellipse-1', 'ellipse');
    expect(validateMask(mask)).toEqual([]);
    expect(sampleMaskCoverage(mask, {x: 0.5, y: 0.5})).toBeGreaterThan(0.9);
    expect(sampleMaskCoverage(mask, {x: 0.99, y: 0.99})).toBe(0);
  });
  it('combines masks in order and supports inversion', () => {
    const mask = createMaskLayer('rect-1', 'rectangle');
    expect(combinedMaskCoverage([mask], {x: 0.5, y: 0.5})).toBeGreaterThan(0.9);
    expect(sampleMaskCoverage({...mask, invert: true}, {x: 0.99, y: 0.99})).toBeGreaterThan(0.9);
  });
  it('interpolates mask keyframes and accepts tracking samples', () => {
    let mask = createMaskLayer('ellipse-2', 'ellipse');
    mask = upsertMaskKeyframe(mask, {timeMs: 0, x: 0.2, y: 0.3, scaleX: 1, scaleY: 1, rotationDeg: 350, opacity: 1});
    mask = upsertMaskKeyframe(mask, {timeMs: 1000, x: 0.8, y: 0.7, scaleX: 2, scaleY: 2, rotationDeg: 10, opacity: 0.5});
    expect(evaluateMaskAtTime(mask, 500).center.x).toBeCloseTo(0.5);
    expect(evaluateMaskAtTime(mask, 500).rotationDeg).toBeCloseTo(360);
    mask = applyTrackingSample(mask, 1500, {timeMs: 1500, x: 0.9, y: 0.9, scaleX: 1, scaleY: 1, rotationDeg: 0, opacity: 1});
    expect(mask.keyframes).toHaveLength(3);
  });
  it('builds audio seek and gain commands at a timeline position', () => {
    const track = {id:'a', sourceUri:'file:///a.m4a', fileName:'a.m4a', sourceDurationMs:10000,
      sourceInMs:1000, sourceOutMs:9000, timelineStartMs:2000, volume:0.8, fadeInMs:1000, fadeOutMs:1000, muted:false};
    const command = audioPlaybackCommands([track], 2500, true)[0];
    expect(command.shouldPlay).toBe(true);
    expect(command.seekSeconds).toBe(1.5);
    expect(command.volume).toBeGreaterThan(0);
    expect(command.volume).toBeLessThan(0.8);
  });
});
