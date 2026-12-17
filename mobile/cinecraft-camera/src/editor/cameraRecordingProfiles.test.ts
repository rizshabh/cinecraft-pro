import {buildRecordingProfiles,selectBestRecordingProfile,validateRecordingProfile} from './cameraRecordingProfiles';
describe('recording profiles',()=>{
 const caps=[{width:1920,height:1080,fps:[30,60],codecs:['h264','hevc'],hdr:false},{width:3840,height:2160,fps:[30],codecs:['hevc'],hdr:true}];
 test('profiles are generated from supplied capabilities only',()=>{expect(buildRecordingProfiles(caps)).toHaveLength(5);});
 test('best match selection prefers close requested mode',()=>{const p=buildRecordingProfiles(caps);expect(selectBestRecordingProfile(p,{width:1920,height:1080,fps:60})?.fps).toBe(60);});
 test('odd dimensions are rejected',()=>{expect(validateRecordingProfile({id:'x',label:'x',width:1919,height:1080,fps:30,codec:'h264',bitrate:1e7,hdr:false}).length).toBeGreaterThan(0);});
});
