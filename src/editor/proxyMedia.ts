export interface ProxyPlan {width:number;height:number;codec:'h264'|'hevc';bitrate:number;reason:string}
export function planProxy(width:number,height:number,sourceBitrate:number,scale=0.5):ProxyPlan {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||!Number.isFinite(sourceBitrate)||sourceBitrate<=0)throw new Error('Source media metadata is invalid.');
  if(scale<=0||scale>1)throw new Error('Proxy scale must be greater than 0 and at most 1.');
  const w=Math.max(2,Math.floor(width*scale/2)*2),h=Math.max(2,Math.floor(height*scale/2)*2);
  return {width:w,height:h,codec:'h264',bitrate:Math.max(1_000_000,Math.min(20_000_000,Math.round(sourceBitrate*scale*scale*0.8))),
    reason:'Resolution and bitrate are planning estimates; actual proxy generation requires the native transcode pipeline.'};
}
export function validateMediaProbe(p:{durationMs:number;width:number;height:number;hasVideo:boolean;hasAudio:boolean}):string[] {
  const e:string[]=[];if(!p.hasVideo)e.push('Media has no video stream.');
  if(!Number.isFinite(p.durationMs)||p.durationMs<=0)e.push('Media duration is unavailable.');
  if(p.width<2||p.height<2)e.push('Media dimensions are invalid.');
  if(!p.hasAudio)e.push('Media has no audio stream; silent video is still usable.');
  return e;
}
export function mediaCompatibilityKey(p:{width:number;height:number;fps:number;codec:string;orientation?:number}):string {
  return [p.width,p.height,p.fps,p.codec,p.orientation??0].join(':');
}
