import {validateFocusPull,focusDistanceAt,desqueezedDimensions} from './cameraMotionTools';
describe('camera motion tools',()=>{
 test('focus pulls interpolate and clamp to endpoints',()=>{const p=validateFocusPull([{timeMs:0,distance:1},{timeMs:100,distance:3}],.1,10);expect(focusDistanceAt(p,50)).toBe(2);expect(focusDistanceAt(p,200)).toBe(3);});
 test('anamorphic desqueeze changes display width',()=>{expect(desqueezedDimensions(1920,1080,{squeeze:1.33,enabled:true}).width).toBe(2554);});
});
