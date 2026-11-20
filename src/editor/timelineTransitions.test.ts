import {validateTransition,transitionProgress,transitionAlpha} from './timelineTransitions';
describe('timeline transitions',()=>{
 test('transition duration cannot exceed half adjacent clip',()=>{expect(validateTransition({id:'t',fromClipId:'a',toClipId:'b',kind:'cross-dissolve',durationMs:700},{id:'a',durationMs:1000},{id:'b',durationMs:1000})).toContain('Transition exceeds half the duration of an adjacent clip.');});
 test('progress clamps to unit interval',()=>{expect(transitionProgress(200,100,50)).toBe(1);});
 test('cross dissolve alpha complements',()=>{const a=transitionAlpha('cross-dissolve',.25);expect(a.outgoing+a.incoming).toBe(1);});
});
