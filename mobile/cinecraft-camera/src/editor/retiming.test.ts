import {validateTimeRemap,sourceTimeAt,estimateAverageSpeed} from './retiming';
describe('retiming',()=>{
 test('time map interpolates source time',()=>{const p=validateTimeRemap([{timelineMs:0,sourceMs:0},{timelineMs:1000,sourceMs:2000}],3000);expect(sourceTimeAt(p,500)).toBe(1000);});
 test('reverse playback is rejected by this forward-only model',()=>{expect(()=>validateTimeRemap([{timelineMs:0,sourceMs:100},{timelineMs:100,sourceMs:50}],200)).toThrow();});
 test('average speed is measured from endpoints',()=>{expect(estimateAverageSpeed([{timelineMs:0,sourceMs:0},{timelineMs:1000,sourceMs:2000}])).toBe(2);});
});
