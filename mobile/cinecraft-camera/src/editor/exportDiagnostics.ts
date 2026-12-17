export type DiagnosticSeverity='info'|'warning'|'error';
export interface ExportDiagnostic {code:string;severity:DiagnosticSeverity;message:string;remedy?:string}
export interface ExportDiagnosticInput {width:number;height:number;fps:number;bitrate:number;codec:string;estimatedMemoryBytes:number;memoryBudgetBytes:number;hasAudio:boolean;audioSampleRate:number;hdrRequested?:boolean;maskCount:number;gpuAvailable:boolean}
export function diagnoseExport(i:ExportDiagnosticInput):ExportDiagnostic[] {
  const d:ExportDiagnostic[]=[];
  if(i.width>3840||i.height>2160)d.push({code:'HIGH_RESOLUTION',severity:'warning',message:'Output exceeds UHD 4K dimensions.',remedy:'Try a lower resolution if memory or encoder support is limited.'});
  if(i.estimatedMemoryBytes>i.memoryBudgetBytes)d.push({code:'MEMORY_BUDGET',severity:'error',message:'Estimated working set exceeds the configured memory budget.',remedy:'Lower resolution or reduce active processing complexity.'});
  if(i.codec==='hevc'&&i.fps>60)d.push({code:'HEVC_HIGH_FPS',severity:'warning',message:'High-frame-rate HEVC support varies by device.'});
  if(i.hdrRequested)d.push({code:'HDR_NOT_CONFIRMED',severity:'warning',message:'This export route is SDR Rec.709 8-bit; HDR request cannot be honoured.'});
  if(i.maskCount&&!i.gpuAvailable)d.push({code:'CPU_MASK_FALLBACK',severity:'warning',message:'Masked grading will use the CPU fallback and may export more slowly.'});
  if(i.hasAudio&&i.audioSampleRate!==48000)d.push({code:'AUDIO_RESAMPLE',severity:'info',message:'Audio will be resampled to the export mix sample rate where supported.'});
  if(!d.length)d.push({code:'PREFLIGHT_OK',severity:'info',message:'No known preflight blockers were detected; device codec support is still runtime-dependent.'});
  return d;
}
export function diagnosticsAsText(items:ExportDiagnostic[]):string {
  return items.map(x=>`[${x.severity.toUpperCase()}] ${x.code}: ${x.message}${x.remedy?` Remedy: ${x.remedy}`:''}`).join('\n');
}
