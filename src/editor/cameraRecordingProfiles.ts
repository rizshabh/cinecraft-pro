export interface RecordingProfile {id:string;label:string;width:number;height:number;fps:number;codec:'h264'|'hevc';bitrate:number;hdr:boolean}
export interface DeviceVideoCapability {width:number;height:number;fps:number[];codecs:string[];hdr:boolean}
export function buildRecordingProfiles(capabilities:DeviceVideoCapability[]):RecordingProfile[] {
  const out:RecordingProfile[]=[];
  for(const c of capabilities)for(const fps of c.fps)for(const codec of c.codecs) {
    if(!['h264','hevc'].includes(codec))continue;
    const pixels=c.width*c.height,bitrate=Math.max(2_500_000,Math.min(100_000_000,Math.round(pixels*fps*(codec==='hevc'?0.075:0.105))));
    out.push({id:`${c.width}x${c.height}-${fps}-${codec}-${c.hdr?'hdr':'sdr'}`,label:`${c.width}×${c.height} ${fps}fps ${codec.toUpperCase()}${c.hdr?' HDR':''}`,
      width:c.width,height:c.height,fps,codec:codec as 'h264'|'hevc',bitrate,hdr:c.hdr&&codec==='hevc'});
  }
  return out.sort((a,b)=>a.width*a.height-b.width*b.height||a.fps-b.fps||a.codec.localeCompare(b.codec));
}
export function selectBestRecordingProfile(profiles:RecordingProfile[],request:{width:number;height:number;fps:number;preferHdr?:boolean}):RecordingProfile|null {
  if(!profiles.length)return null;
  return [...profiles].sort((a,b)=>{
    const score=(p:RecordingProfile)=>Math.abs(Math.log((p.width*p.height)/(request.width*request.height)))+
      Math.abs(p.fps-request.fps)/Math.max(1,request.fps)*0.7+(request.preferHdr&&!p.hdr?0.25:0);
    return score(a)-score(b);
  })[0];
}
export function validateRecordingProfile(p:RecordingProfile):string[] {
  const errors:string[]=[];
  if(p.width<2||p.height<2||p.width%2||p.height%2)errors.push('Video dimensions must be even and at least 2 pixels.');
  if(p.fps<1||p.fps>240)errors.push('Frame rate is outside the supported planning range.');
  if(p.hdr&&p.codec!=='hevc')errors.push('HDR profile requires HEVC in this profile model.');
  return errors;
}
