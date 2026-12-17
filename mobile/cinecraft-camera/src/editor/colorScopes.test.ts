import {rgbHistogram,waveformLuma,rgbToYcbcr709} from './colorScopes';
describe('colour scopes',()=>{
 test('histogram counts each sample',()=>{const h=rgbHistogram([{r:0,g:.5,b:1}],16);expect(h.red.reduce((a,b)=>a+b,0)).toBe(1);});
 test('waveform returns requested columns',()=>{expect(waveformLuma([{r:1,g:1,b:1}],8)).toHaveLength(8);});
 test('YCbCr luma of white is one',()=>{expect(rgbToYcbcr709({r:1,g:1,b:1})[0]).toBeCloseTo(1);});
});
