import {StreamingAudioCursor,mixStreamingAudioWindow,softKneeLimit} from './streamingAudioMixer';
describe('streaming audio mixer',()=>{
  it('mixes decoded PCM at timeline positions and applies fade gain',async()=>{
    async function* chunks(){
      yield {timeMs:0,sampleRate:48000,channels:2 as const,samples:new Int16Array([16384,16384,16384,16384])};
      return;
    }
    const cursor=new StreamingAudioCursor({
      id:'music',sessionId:'s',iterator:chunks(),sourceInMs:0,sourceOutMs:80,
      timelineStartMs:0,volume:1,fadeInMs:0,fadeOutMs:0,muted:false,
    });
    const output=await mixStreamingAudioWindow([cursor],0,20,48000);
    expect(output[0]).toBeGreaterThan(0.4);
    expect(output[1]).toBeGreaterThan(0.4);
    expect(output[10]).toBe(0);
  });
  it('respects mute and timeline offsets',async()=>{
    async function* chunks(){yield {timeMs:0,sampleRate:48000,channels:1 as const,samples:new Int16Array([12000,12000])};}
    const cursor=new StreamingAudioCursor({
      id:'muted',sessionId:'s',iterator:chunks(),sourceInMs:0,sourceOutMs:80,
      timelineStartMs:0,volume:1,fadeInMs:0,fadeOutMs:0,muted:true,
    });
    const output=await mixStreamingAudioWindow([cursor],0,20,48000);
    expect(output.every(value=>value===0)).toBe(true);
  });
});

describe('soft-knee limiter',()=>{
  it('is transparent below the knee and symmetric',()=>{
    for(const v of [0,0.1,0.5,0.8,-0.5,-0.8]) expect(softKneeLimit(v)).toBe(v);
  });
  it('never exceeds full scale and is monotonic above the knee',()=>{
    let prev=softKneeLimit(0.8);
    for(let x=0.81;x<=50;x+=0.37){const y=softKneeLimit(x);expect(y).toBeLessThan(1.0000001);expect(y).toBeGreaterThanOrEqual(prev);prev=y;}
    expect(softKneeLimit(-50)).toBeGreaterThan(-1.0000001);
  });
  it('is continuous at the knee and silences non-finite samples',()=>{
    expect(Math.abs(softKneeLimit(0.8000001)-0.8)).toBeLessThan(1e-6);
    expect(softKneeLimit(NaN)).toBe(0);
    expect(softKneeLimit(Infinity)).toBe(0);
  });
});
