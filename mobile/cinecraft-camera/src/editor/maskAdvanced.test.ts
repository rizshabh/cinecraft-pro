import {createMaskLayer} from './masks';
import {sampleMaskCoverage} from './maskGeometry';
import {resampleTrackingPath, smoothTrackingPath} from './maskTrackingAdvanced';
import {compositeRgbaFrame, compositeWithMaskLayers} from './maskCompositor';

describe('CineCraft Pro stages 34–36', () => {
  it('resamples sparse tracking and smooths jitter', () => {
    const samples = [
      {timeMs:0,x:0.2,y:0.2,scaleX:1,scaleY:1,rotationDeg:350,opacity:1,confidence:1,source:'manual' as const},
      {timeMs:1000,x:0.8,y:0.7,scaleX:1.2,scaleY:1.1,rotationDeg:10,opacity:1,confidence:0.8,source:'manual' as const},
    ];
    const dense = resampleTrackingPath(samples,250);
    expect(dense).toHaveLength(5);
    expect(dense[2].x).toBeCloseTo(0.5);
    expect(dense[2].rotationDeg).toBeCloseTo(360);
    const jitter = [...dense];
    jitter[2] = {...jitter[2],x:0.95};
    expect(smoothTrackingPath(jitter,1,0.8)[2].x).toBeLessThan(jitter[2].x);
  });
  it('supports linear, smooth and gaussian feather profiles', () => {
    const mask = createMaskLayer('feather','ellipse');
    for (const featherMode of ['linear','smooth','gaussian'] as const) {
      expect(sampleMaskCoverage({...mask,featherMode},{x:0.5,y:0.5})).toBeGreaterThan(0.99);
    }
  });
  it('blends effect pixels through mask alpha', () => {
    const base={width:2,height:1,data:new Uint8Array([0,0,0,255,0,0,0,255])};
    const effect={width:2,height:1,data:new Uint8Array([255,0,0,255,255,0,0,255])};
    const mask={width:2,height:1,alpha:new Uint8Array([255,0]),activeMaskCount:1,timeMs:0};
    expect(Array.from(compositeRgbaFrame(base,effect,mask,{tileRows:1}).data))
      .toEqual([255,0,0,255,0,0,0,255]);
    expect(compositeWithMaskLayers(base,effect,[{...createMaskLayer('all','ellipse'),feather:0}],0,{maxMaskDimension:2}).data[0]).toBeGreaterThan(0);
  });
});
