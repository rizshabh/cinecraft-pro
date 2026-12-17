import {validateExportOutput,ExportRequest,ProbedOutput} from './outputValidation';
const req:ExportRequest={width:1920,height:1080,fps:30,codec:'h264',bitrate:12_000_000,durationMs:10_000,audioSampleRate:48000,audioChannels:2,hasAudio:true};
const good:ProbedOutput={container:'mp4',videoCodec:'avc1',width:1920,height:1080,fps:30,durationMs:10_040,bytes:15_000_000,videoBitrate:11_500_000,audioCodec:'aac',audioSampleRate:48000,audioChannels:2};
const codes=(o:Partial<ProbedOutput>,r:Partial<ExportRequest>={})=>validateExportOutput({...req,...r},{...good,...o}).issues.map(i=>i.code);
describe('validateExportOutput',()=>{
  it('accepts a matching file',()=>{expect(validateExportOutput(req,good)).toEqual({ok:true,issues:[]});});
  it('rejects silently different codec, resolution, fps and container',()=>{
    expect(codes({videoCodec:'hevc'})).toContain('VIDEO_CODEC');
    expect(codes({width:1280,height:720})).toContain('RESOLUTION');
    expect(codes({fps:24})).toContain('FRAME_RATE');
    expect(codes({container:'mov'})).toContain('CONTAINER');
  });
  it('compares display size, honouring rotation metadata',()=>{
    const portrait={...req,width:1080,height:1920};
    // landscape pixels + 90deg tag displays as portrait: correct
    expect(validateExportOutput(portrait,{...good,width:1920,height:1080,rotationDegrees:90}).ok).toBe(true);
    // landscape pixels, no tag: user asked for portrait but would see landscape
    expect(validateExportOutput(portrait,{...good,width:1920,height:1080,rotationDegrees:0}).issues.map(i=>i.code)).toContain('RESOLUTION');
    // portrait pixels, no tag: correct
    expect(validateExportOutput(portrait,{...good,width:1080,height:1920}).ok).toBe(true);
  });
  it('enforces rotation metadata only when requested',()=>{
    expect(codes({rotationDegrees:90,width:1080,height:1920},{rotationDegrees:0})).toContain('ROTATION');
    expect(validateExportOutput({...req,rotationDegrees:90,width:1080,height:1920},{...good,width:1920,height:1080,rotationDegrees:90}).ok).toBe(true);
  });
  it('checks duration within about two frames',()=>{
    expect(codes({durationMs:10_100})).toEqual([]);
    expect(codes({durationMs:9_000})).toContain('DURATION');
  });
  it('requires AAC audio matching rate and channels when audio was requested',()=>{
    expect(codes({audioCodec:undefined})).toContain('AUDIO_MISSING');
    expect(codes({audioCodec:'opus'})).toContain('AUDIO_CODEC');
    expect(codes({audioSampleRate:44100})).toContain('AUDIO_SAMPLE_RATE');
    expect(codes({audioChannels:1})).toContain('AUDIO_CHANNELS');
  });
  it('warns, not fails, on wildly different bitrate or unexpected audio',()=>{
    const r=validateExportOutput(req,{...good,videoBitrate:1_000_000});
    expect(r.ok).toBe(true);expect(r.issues[0].code).toBe('BITRATE');
    expect(validateExportOutput({...req,hasAudio:false},good).issues.map(i=>i.code)).toEqual(['AUDIO_UNEXPECTED']);
  });
  it('rejects empty files',()=>{expect(codes({bytes:0})).toContain('EMPTY_FILE');});
});
