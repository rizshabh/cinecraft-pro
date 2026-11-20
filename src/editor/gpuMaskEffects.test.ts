import {gpuMaskGradeParameters,selectGpuMaskGradeBackend,gpuParametersFromColorGrade} from './gpuMaskEffects';
describe('GPU mask grade kernel contract',()=>{
  it('provides deterministic shader parameters for each look',()=>{
    expect(gpuMaskGradeParameters('warm').grade[3]).toBe(0.7);
    expect(gpuMaskGradeParameters('monochrome').grade[2]).toBe(0);
    expect(gpuMaskGradeParameters('cool',true).invertMask).toBe(true);
  });
  it('maps the CPU grade model into GPU uniforms',()=>{
    const p=gpuParametersFromColorGrade({exposureStops:0.2,contrast:1.1,saturation:0.8,temperature:0.05,tint:-0.02,fade:0.01});
    expect(p.grade).toEqual([0.2,1.1,0.8,0.05]);expect(p.look).toEqual([-0.02,0.01,1]);
  });
  it('uses CPU or JS fallback unless GPU capability is explicitly available',()=>{
    expect(selectGpuMaskGradeBackend({nativeAvailable:true,gpuAvailable:false},1920,1080)).toBe('native-cpu');
    expect(selectGpuMaskGradeBackend({nativeAvailable:false,gpuAvailable:false},1920,1080)).toBe('javascript');
    expect(selectGpuMaskGradeBackend({nativeAvailable:true,gpuAvailable:true,maxTextureSize:4096},3840,2160)).toBe('gpu');
    expect(selectGpuMaskGradeBackend({nativeAvailable:true,gpuAvailable:true,maxTextureSize:2048},3840,2160)).toBe('native-cpu');
  });
});
