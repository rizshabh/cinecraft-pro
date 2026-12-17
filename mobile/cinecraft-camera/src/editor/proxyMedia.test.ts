import {planProxy,validateMediaProbe,mediaCompatibilityKey} from './proxyMedia';
describe('proxy media',()=>{
 test('proxy dimensions are even',()=>{const p=planProxy(3840,2160,50e6);expect(p.width%2).toBe(0);expect(p.height%2).toBe(0);});
 test('missing video is reported',()=>{expect(validateMediaProbe({durationMs:10,width:10,height:10,hasVideo:false,hasAudio:true})[0]).toContain('no video');});
 test('compatibility key is deterministic',()=>{expect(mediaCompatibilityKey({width:1920,height:1080,fps:30,codec:'h264'})).toBe('1920:1080:30:h264:0');});
});
