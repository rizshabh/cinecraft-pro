import {fadeGainAt,peakLimiter,measurePeak} from './audioMastering';
describe('audio mastering',()=>{
 test('equal power fade starts at zero',()=>{expect(fadeGainAt(0,{startMs:0,durationMs:1000,curve:'equal-power'})).toBe(0);});
 test('limiter caps peak magnitude',()=>{expect(measurePeak(peakLimiter(new Float32Array([2,-2,.5])))).toBeCloseTo(.98,6);});
 test('non-finite samples are silenced',()=>{expect(peakLimiter(new Float32Array([NaN]))[0]).toBe(0);});
});
