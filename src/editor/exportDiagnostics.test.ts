import {diagnoseExport,diagnosticsAsText} from './exportDiagnostics';
describe('export diagnostics',()=>{
 const base={width:1920,height:1080,fps:30,bitrate:10e6,codec:'h264',estimatedMemoryBytes:100,memoryBudgetBytes:200,hasAudio:true,audioSampleRate:44100,maskCount:2,gpuAvailable:false};
 test('memory over budget is a blocker',()=>{expect(diagnoseExport({...base,estimatedMemoryBytes:300}).some(x=>x.code==='MEMORY_BUDGET'&&x.severity==='error')).toBe(true);});
 test('CPU mask fallback is explained',()=>{expect(diagnoseExport(base).some(x=>x.code==='CPU_MASK_FALLBACK')).toBe(true);});
 test('diagnostics can be shared as text',()=>{expect(diagnosticsAsText(diagnoseExport(base))).toContain('[WARNING]');});
});
