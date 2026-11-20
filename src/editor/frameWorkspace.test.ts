import {createFrameWorkspace,resizeRgbaInto,rasterizeMaskInto} from './frameWorkspace';
import {createMaskLayer} from './masks';
describe('reusable frame workspace',()=>{
  it('reuses the same output buffer across frames and aspect-fills',()=>{
    const workspace=createFrameWorkspace(4,4);
    const buffer=workspace.data;
    resizeRgbaInto({width:2,height:1,data:new Uint8Array([
      255,0,0,255,0,255,0,255,
    ])},workspace);
    expect(workspace.data).toBe(buffer);
    expect(workspace.data.length).toBe(64);
  });
  it('rasterizes animated mask coverage into caller-owned storage',()=>{
    const workspace=createFrameWorkspace(16,16);
    const mask=createMaskLayer('m','ellipse');
    const alpha=workspace.maskAlpha;
    rasterizeMaskInto([mask],workspace.maskWidth,workspace.maskHeight,0,alpha);
    expect(workspace.maskAlpha).toBe(alpha);
    expect(alpha.some(value=>value>0)).toBe(true);
  });
});
