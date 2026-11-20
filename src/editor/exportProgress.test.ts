import {createExportProgressReporter} from './exportProgress';
describe('export progress isolation',()=>{
 it('keeps progress monotonic and clamps invalid values',()=>{
  const values:number[]=[];const report=createExportProgressReporter(p=>values.push(p));
  report(40,10,2);report(20,8,1);report(120,12,4);
  expect(values).toEqual([40,40,100]);
 });
 it('does not let a UI observer exception fail export',()=>{
  const report=createExportProgressReporter(()=>{throw new Error('unmounted view');});
  expect(()=>report(50,1,1)).not.toThrow();
 });
});
