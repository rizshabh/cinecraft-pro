import {createMaskLayer} from './masks';
import {addTrackingSample, trackingCoverage, validateTrackingSample} from './maskTracking';
import {rasterizeMaskPreview, maskPreviewCoverageAt} from './maskPreview';

describe('mask authoring, tracking and preview', () => {
  it('accepts valid tracking samples and rejects invalid confidence', () => {
    const valid = {timeMs:1000,x:0.4,y:0.5,scaleX:1,scaleY:1,rotationDeg:0,opacity:1,confidence:0.9,source:'manual' as const};
    expect(validateTrackingSample(valid)).toEqual([]);
    expect(validateTrackingSample({...valid,confidence:2}).length).toBeGreaterThan(0);
    const mask = addTrackingSample(createMaskLayer('m','ellipse'), valid);
    expect(mask.keyframes).toHaveLength(1);
    expect(trackingCoverage(mask,0,2000).keyframeCount).toBe(1);
  });
  it('rasterizes a bounded alpha mask preview', () => {
    const mask = createMaskLayer('m','ellipse');
    const frame = rasterizeMaskPreview([mask],512,512,0,64);
    expect(frame.width).toBe(64);
    expect(frame.height).toBe(64);
    expect(maskPreviewCoverageAt(frame,32,32)).toBeGreaterThan(0.9);
    expect(maskPreviewCoverageAt(frame,0,0)).toBe(0);
  });
});
