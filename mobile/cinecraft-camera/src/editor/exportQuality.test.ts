import {recommendExportBitrate,validateExportConfig,assertValidExportConfig} from './exportQuality';
describe('export quality recommendations and preflight',()=>{
  it('recommends a higher bitrate for larger frame rates and quality modes',()=>{
    const draft=recommendExportBitrate(1920,1080,30,'h264','draft');
    const maximum=recommendExportBitrate(3840,2160,60,'hevc','maximum');
    expect(maximum.bitrate).toBeGreaterThan(draft.bitrate);
    expect(maximum.bitrate).toBeLessThanOrEqual(100_000_000);
    expect(maximum.estimatedMegabytesPerMinute).toBeGreaterThan(0);
  });
  it('rejects odd dimensions, excessive FPS and invalid bitrates',()=>{
    const errors=validateExportConfig({width:1919,height:1080,fps:240,bitrate:0,codec:'h264'});
    expect(errors.length).toBeGreaterThanOrEqual(3);
  });
  it('throws a useful preflight error before export begins',()=>{
    expect(()=>assertValidExportConfig({width:1920,height:1080,fps:30,bitrate:1000000,codec:'prores'})).toThrow(/Only H.264 and HEVC/);
  });
});
