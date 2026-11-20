import {compressorGainDb,dbToLinear,duckingGainAt,validateDynamics} from './audioDynamics';
describe('audio dynamics',()=>{
 test('compressor applies ratio above threshold',()=>{expect(compressorGainDb(-6,{thresholdDb:-18,ratio:4,attackMs:10,releaseMs:100,makeupDb:0})).toBeCloseTo(9);});
 test('decibel conversion is correct at zero',()=>{expect(dbToLinear(0)).toBe(1);});
 test('ducking is unity outside event',()=>{expect(duckingGainAt(500,[])).toBe(1);});
 test('settings validate',()=>{expect(validateDynamics({thresholdDb:-18,ratio:4,attackMs:10,releaseMs:100,makeupDb:0})).toEqual([]);});
});
