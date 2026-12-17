import type {MaskEffectPreset} from './maskEffects';
import type {MaskBackendCapabilities} from './maskBackendPolicy';
import type {MaskColorGrade} from './maskEffects';
import {selectMaskBackend} from './maskBackendPolicy';

export interface GpuMaskGradeParameters {
  grade:[number,number,number,number];
  look:[number,number,number];
  invertMask:boolean;
}
const PRESETS:Record<MaskEffectPreset,GpuMaskGradeParameters> = {
  none:{grade:[0,1,1,0],look:[0,0,0],invertMask:false},
  cinematic:{grade:[0.15,1.12,0.88,0.08],look:[0.02,0.04,1],invertMask:false},
  warm:{grade:[0.08,1.04,1.08,0.7],look:[0.02,0,1],invertMask:false},
  cool:{grade:[0.04,1.06,0.96,-0.7],look:[-0.01,0,1],invertMask:false},
  monochrome:{grade:[0,1,0,0],look:[0,0,1],invertMask:false},
};
export function gpuMaskGradeParameters(preset:MaskEffectPreset,invertMask=false):GpuMaskGradeParameters {
  const value=PRESETS[preset];
  return {grade:[...value.grade],look:[...value.look],invertMask};
}
/** GPU is chosen only when a native runtime reports an actually linked and usable shader backend. */
export function selectGpuMaskGradeBackend(
  capabilities:MaskBackendCapabilities,width:number,height:number,
):'gpu'|'native-cpu'|'javascript' {
  return selectMaskBackend(capabilities,{width,height,preferQuality:true});
}

export function gpuParametersFromColorGrade(grade:MaskColorGrade) {
  return {grade:[grade.exposureStops,grade.contrast,grade.saturation,grade.temperature] as [number,number,number,number],
    look:[grade.tint,grade.fade,1] as [number,number,number]};
}
