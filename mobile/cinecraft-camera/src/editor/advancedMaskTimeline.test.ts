import {evaluateKeyframeProgress,isMaskActiveAt,interpolateMaskKeyframes,clampMaskTransform} from './advancedMaskTimeline';
describe('advanced mask timeline',()=>{
 test('range is half-open and disabled ranges remain inactive',()=>{expect(isMaskActiveAt({startMs:10,endMs:20,enabled:true},10)).toBe(true);expect(isMaskActiveAt({startMs:10,endMs:20,enabled:true},20)).toBe(false);});
 test('easing is bounded and hold does not advance',()=>{expect(evaluateKeyframeProgress(.5,'smooth')).toBe(.5);expect(evaluateKeyframeProgress(.9,'hold')).toBe(0);});
 test('rotation follows shortest arc',()=>{const a={timeMs:0,x:0,y:0,scaleX:1,scaleY:1,rotationDeg:359,opacity:1},b={...a,timeMs:100,rotationDeg:1};expect(interpolateMaskKeyframes(a,b,50,'linear').rotationDeg).toBeCloseTo(360);});
 test('transform values are bounded',()=>{expect(clampMaskTransform({x:2,y:-1,scaleX:0,scaleY:40,rotationDeg:30,opacity:2})).toMatchObject({x:1,y:0,scaleX:.01,scaleY:20,opacity:1});});
});
