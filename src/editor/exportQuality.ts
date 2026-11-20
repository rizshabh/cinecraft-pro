export type ExportQualityMode='draft'|'balanced'|'high'|'maximum';
export interface ExportQualityRecommendation {
  mode:ExportQualityMode;
  bitrate:number;
  label:string;
  estimatedMegabytesPerMinute:number;
}
const BPP:Record<ExportQualityMode,{h264:number;hevc:number;label:string}>={
  draft:{h264:0.045,hevc:0.032,label:'Draft'},
  balanced:{h264:0.085,hevc:0.060,label:'Balanced'},
  high:{h264:0.13,hevc:0.092,label:'High'},
  maximum:{h264:0.18,hevc:0.13,label:'Maximum'},
};
export function recommendExportBitrate(width:number,height:number,fps:number,codec:'h264'|'hevc',mode:ExportQualityMode):ExportQualityRecommendation {
  validateExportConfig({width,height,fps,bitrate:2_500_000,codec});
  const pixels=width*height;
  const raw=Math.round(pixels*fps*(codec==='hevc'?BPP[mode].hevc:BPP[mode].h264));
  const bitrate=Math.max(2_500_000,Math.min(100_000_000,Math.round(raw/100_000)*100_000));
  return {mode,bitrate,label:BPP[mode].label,estimatedMegabytesPerMinute:Math.round((bitrate+192_000)*60/8/1_000_000*1.06*10)/10};
}
export function validateExportConfig(config:{width:number;height:number;fps:number;bitrate:number;codec:string;audioSampleRate?:number;audioChannels?:number}):string[] {
  const errors:string[]=[];
  if(!Number.isInteger(config.width)||config.width<2||config.width>4096||config.width%2!==0) errors.push('Width must be an even integer between 2 and 4096 pixels.');
  if(!Number.isInteger(config.height)||config.height<2||config.height>4096||config.height%2!==0) errors.push('Height must be an even integer between 2 and 4096 pixels.');
  if(!Number.isInteger(config.fps)||config.fps<1||config.fps>120) errors.push('Frame rate must be an integer between 1 and 120 FPS.');
  if(!Number.isFinite(config.bitrate)||config.bitrate<250_000||config.bitrate>120_000_000) errors.push('Video bitrate must be between 0.25 and 120 Mbps.');
  if(config.codec!=='h264'&&config.codec!=='hevc') errors.push('Only H.264 and HEVC export are supported.');
  if(config.audioSampleRate!==undefined&&(!Number.isInteger(config.audioSampleRate)||config.audioSampleRate<8000||config.audioSampleRate>192000)) errors.push('Audio sample rate must be between 8 and 192 kHz.');
  if(config.audioChannels!==undefined&&config.audioChannels!==1&&config.audioChannels!==2) errors.push('Audio output must be mono or stereo.');
  return errors;
}
export function assertValidExportConfig(config:Parameters<typeof validateExportConfig>[0]):void {
  const errors=validateExportConfig(config);
  if(errors.length) throw new Error(`Invalid export settings: ${errors.join(' ')}`);
}
