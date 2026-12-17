import {ExportQueue} from './exportQueue';
type Req={name:string};
const wait=(ms=0)=>new Promise<void>(r=>setTimeout(r,ms));
describe('ExportQueue',()=>{
  it('runs jobs one at a time in order',async()=>{
    const log:string[]=[];let active=0,maxActive=0;
    const q=new ExportQueue<Req,string>({runner:async(j,c)=>{active++;maxActive=Math.max(maxActive,active);log.push('start '+j.request.name);await wait(5);c.onProgress(1);active--;log.push('end '+j.request.name);return 'ok:'+j.request.name;}});
    q.enqueue({name:'a'});q.enqueue({name:'b'});q.enqueue({name:'c'});await q.idle();
    expect(maxActive).toBe(1);expect(log).toEqual(['start a','end a','start b','end b','start c','end c']);
    expect(q.list().map(j=>j.state)).toEqual(['completed','completed','completed']);expect(q.list()[1].result).toBe('ok:b');
  });
  it('bounds the number of waiting jobs',()=>{
    const q=new ExportQueue<Req,string>({maxQueued:2,runner:()=>new Promise(()=>{})});
    q.enqueue({name:'a'});q.enqueue({name:'b'});expect(()=>q.enqueue({name:'c'})).toThrow(/full/);
  });
  it('cancels queued jobs immediately and running jobs cooperatively, with cleanup',async()=>{
    const cleaned:string[]=[];
    const q=new ExportQueue<Req,string>({
      runner:async(j,c)=>{for(let i=0;i<50;i++){if(c.isCancelled())return 'cancelled';await wait(2);}return 'done';},
      cleanup:async j=>{cleaned.push(j.request.name);}});
    const a=q.enqueue({name:'a'});const b=q.enqueue({name:'b'});
    expect(q.cancel(b)).toBe(true);await wait(5);expect(q.cancel(a)).toBe(true);await q.idle();
    expect(q.list().map(j=>j.state)).toEqual(['cancelled','cancelled']);expect(cleaned).toEqual(['a']);
  });
  it('isolates failures, cleans up, and supports bounded retry',async()=>{
    const cleaned:string[]=[];
    const q=new ExportQueue<Req,string>({maxAttempts:2,
      runner:async j=>{if(j.request.name==='bad')throw new Error('encoder failed');return 'ok';},
      cleanup:async j=>{cleaned.push(j.id);}});
    const bad=q.enqueue({name:'bad'});const good=q.enqueue({name:'good'});await q.idle();
    expect(q.list().find(j=>j.id===bad)!.state).toBe('failed');expect(q.list().find(j=>j.id===bad)!.error).toBe('encoder failed');
    expect(q.list().find(j=>j.id===good)!.state).toBe('completed');expect(cleaned).toEqual([bad]);
    expect(q.retry(bad)).toBe(true);await q.idle();expect(q.list().find(j=>j.id===bad)!.state).toBe('failed');
    expect(q.retry(bad)).toBe(false); // attempts exhausted
  });
  it('pauses when the gate says no (e.g. thermal) and resumes on kick',async()=>{
    let hot=true;const reasons:(string|undefined)[]=[];
    const q=new ExportQueue<Req,string>({canStart:()=>hot?{ok:false,reason:'Device too hot'}:{ok:true},runner:async()=>'ok',onChange:(_j,r)=>reasons.push(r)});
    q.enqueue({name:'a'});await wait(5);
    expect(q.list()[0].state).toBe('queued');expect(q.paused).toBe('Device too hot');
    hot=false;await q.kick();await q.idle();expect(q.list()[0].state).toBe('completed');expect(q.paused).toBeUndefined();
  });
  it('does not let observer or cleanup errors break the queue',async()=>{
    const q=new ExportQueue<Req,string>({onChange:()=>{throw new Error('ui');},runner:async()=>{throw new Error('x');},cleanup:async()=>{throw new Error('cleanup');}});
    q.enqueue({name:'a'});await q.idle();expect(q.list()[0].state).toBe('failed');expect(q.list()[0].error).toBe('x');
  });
});
