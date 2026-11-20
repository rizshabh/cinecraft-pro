import {sampleCurve,applyLiftGammaGain,rgbToLuma} from './colorPipeline';
const identity=[{x:0,y:0},{x:1,y:1}];
describe('colour pipeline',()=>{
 test('identity curve preserves values',()=>{expect(sampleCurve(identity,.4)).toBeCloseTo(.4);});
 test('lift gamma gain stays normalized',()=>{expect(applyLiftGammaGain([.5,.5,.5],{lift:[0,0,0],gamma:[1,1,1],gain:[1,1,1]})).toEqual([.5,.5,.5]);});
 test('luma uses bounded output',()=>{expect(rgbToLuma([1,1,1])).toBeCloseTo(1);});
});
