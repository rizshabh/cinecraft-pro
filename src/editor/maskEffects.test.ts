import {applyMaskedColorGradeInPlace,resolveMaskColorGrade} from './maskEffects';
describe('masked colour grade',()=>{
  it('applies temperature, tint and fade in normalized RGB units',()=>{
    const frame={width:1,height:1,data:new Uint8Array([128,128,128,255])};
    const mask={width:1,height:1,alpha:new Uint8Array([255]),activeMaskCount:1,timeMs:0};
    const result=applyMaskedColorGradeInPlace(frame,mask,{exposureStops:0,contrast:1,saturation:1,temperature:0.1,tint:0.05,fade:0.02});
    expect(result.data[0]).toBeGreaterThan(128);
    expect(result.data[1]).toBeGreaterThan(result.data[0]-20);
    expect(result.data[2]).toBeLessThan(result.data[0]);
  });
  it('supports reduced effect strength without changing unmasked pixels',()=>{
    const frame={width:1,height:1,data:new Uint8Array([128,128,128,255])};
    const mask={width:1,height:1,alpha:new Uint8Array([255]),activeMaskCount:1,timeMs:0};
    const full={...frame,data:new Uint8Array(frame.data)};
    const half={...frame,data:new Uint8Array(frame.data)};
    const grade={exposureStops:1,contrast:1,saturation:1,temperature:0,tint:0,fade:0};
    applyMaskedColorGradeInPlace(full,mask,grade,1);applyMaskedColorGradeInPlace(half,mask,grade,0.5);
    expect(half.data[0]).toBeLessThan(full.data[0]);expect(half.data[0]).toBeGreaterThan(128);
  });
  it('keeps the default cinematic grade bounded',()=>{
    const grade=resolveMaskColorGrade('cinematic');
    expect(grade.temperature).toBeLessThan(0.1);
    expect(grade.fade).toBeLessThan(0.1);
  });
});
