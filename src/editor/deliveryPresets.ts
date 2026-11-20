export interface DeliveryPreset {id:string;label:string;width:number;height:number;fps:number;codec:'h264'|'hevc';bitrate:number;audioSampleRate:number;audioChannels:1|2;container:'mp4'}
export const DELIVERY_PRESETS:DeliveryPreset[]=[
 {id:'social-1080-30',label:'Social 1080p 30fps',width:1920,height:1080,fps:30,codec:'h264',bitrate:12_000_000,audioSampleRate:48000,audioChannels:2,container:'mp4'},
 {id:'social-1080-60',label:'Social 1080p 60fps',width:1920,height:1080,fps:60,codec:'h264',bitrate:18_000_000,audioSampleRate:48000,audioChannels:2,container:'mp4'},
 {id:'cinema-4k-24',label:'4K 24fps',width:3840,height:2160,fps:24,codec:'hevc',bitrate:45_000_000,audioSampleRate:48000,audioChannels:2,container:'mp4'},
 {id:'archive-4k-30',label:'4K 30fps high quality',width:3840,height:2160,fps:30,codec:'hevc',bitrate:60_000_000,audioSampleRate:48000,audioChannels:2,container:'mp4'}
];
export function getDeliveryPreset(id:string):DeliveryPreset {
  const p=DELIVERY_PRESETS.find(x=>x.id===id);if(!p)throw new Error(`Unknown delivery preset: ${id}`);return {...p};
}
export function estimateDeliveryMegabytes(durationMs:number,bitrate:number,audioBitrate=192000):number {
  if(durationMs<0||bitrate<=0||audioBitrate<0)throw new Error('Duration and bitrates must be valid.');
  return Math.ceil((durationMs/1000)*(bitrate+audioBitrate)/8/1_000_000*1.05*10)/10;
}
