import {createProjectRevision,validateProjectRevision,chooseNewestValidRevision,stableSerialize,checksumText} from './projectReliability';
describe('project reliability',()=>{
 test('stable serialization ignores object key order',()=>{expect(stableSerialize({b:2,a:1})).toBe(stableSerialize({a:1,b:2}));});
 test('revision checksum detects tampering',()=>{const r=createProjectRevision({clips:[]},1,10);expect(validateProjectRevision(r)).toBe(true);expect(validateProjectRevision({...r,payload:{clips:[1]}})).toBe(false);});
 test('newest valid revision wins',()=>{const a=createProjectRevision({v:1},1,1),b=createProjectRevision({v:2},2,2);expect(chooseNewestValidRevision([a,b])?.revision).toBe(2);});
});
