import {validateProjectPackage,estimatePackageBytes} from './projectPackage';
describe('project package manifest',()=>{
 test('valid relative assets are accepted',()=>{const m={formatVersion:1 as const,projectId:'p',createdAt:1,assets:[{assetId:'a',relativePath:'media/a.mp4',sizeBytes:100,checksum:'1234abcd'}]};expect(validateProjectPackage(m)).toEqual([]);expect(estimatePackageBytes(m)).toBe(100);});
 test('path traversal is rejected',()=>{expect(validateProjectPackage({formatVersion:1,projectId:'p',createdAt:1,assets:[{assetId:'a',relativePath:'../secret',sizeBytes:1,checksum:'1234abcd'}]}).length).toBeGreaterThan(0);});
});
