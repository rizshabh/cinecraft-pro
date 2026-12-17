import {createMaskLayer} from './masks';
import {renderMaskedFrames, type MaskFrameSink} from './maskRenderSession';

describe('mask render session', () => {
  const frame = {
    width:1,height:1,data:new Uint8Array([0,0,0,255]),
  };
  const effect = {
    width:1,height:1,data:new Uint8Array([255,0,0,255]),
  };
  it('writes sequential composited frames and reports progress', async () => {
    const written:number[]=[];
    const sink:MaskFrameSink={
      writeFrame:async (_frame,timeMs)=>{written.push(timeMs);},
      finish:async()=>{},
      abort:async()=>{},
    };
    const progress:number[]=[];
    const result=await renderMaskedFrames({
      masks:[{...createMaskLayer('m','ellipse'),feather:0}],
      frames:[{base:frame,effect,timeMs:0},{base:frame,effect,timeMs:40}],
      sink,maxMaskDimension:1,onProgress:(done)=>progress.push(done),
    });
    expect(result).toEqual({framesWritten:2,durationMs:40,status:'completed'});
    expect(written).toEqual([0,40]);
    expect(progress).toEqual([1,2]);
  });
  it('aborts when cancellation is requested', async () => {
    let aborted='';
    let writes=0;
    const sink:MaskFrameSink={
      writeFrame:async()=>{writes++;},finish:async()=>{},
      abort:async(reason)=>{aborted=reason;},
    };
    const result=await renderMaskedFrames({
      masks:[],frames:[{base:frame,effect,timeMs:0},{base:frame,effect,timeMs:40}],
      sink,isCancelled:()=>writes===1,
    });
    expect(result.status).toBe('cancelled');
    expect(result.framesWritten).toBe(1);
    expect(aborted).toContain('cancelled');
  });
  it('aborts the sink on frame validation failure', async () => {
    let aborted=false;
    const sink:MaskFrameSink={
      writeFrame:async()=>{},finish:async()=>{},
      abort:async()=>{aborted=true;},
    };
    await expect(renderMaskedFrames({
      masks:[],frames:[{base:frame,effect:{...effect,width:2},timeMs:0}],sink,
    })).rejects.toThrow('dimensions do not match');
    expect(aborted).toBe(true);
  });
});
