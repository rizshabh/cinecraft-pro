import {matchRelinkCandidates,validateRelink} from './mediaRelinking';
describe('media relinking',()=>{
 test('same filename candidates rank by matching size and duration',()=>{const ref={assetId:'a',uri:'old',fileName:'clip.mp4',sizeBytes:10,durationMs:1000};const c=[{uri:'1',fileName:'clip.mp4',sizeBytes:9,durationMs:1000},{uri:'2',fileName:'clip.mp4',sizeBytes:10,durationMs:1000}];expect(matchRelinkCandidates(ref,c)[0].uri).toBe('2');});
 test('mismatched media metadata warns',()=>{expect(validateRelink({assetId:'a',uri:'old',fileName:'x',sizeBytes:10},{uri:'new',fileName:'x',sizeBytes:11})).toHaveLength(1);});
});
