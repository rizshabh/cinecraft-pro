import {planStreamingExport} from './exportOptimizer';
describe('streaming export memory planner',()=>{
  it('estimates bounded working memory for supported frame sizes',()=>{
    const plan=planStreamingExport(1920,1080,30);
    expect(plan.estimatedWorkingSetBytes).toBeLessThanOrEqual(plan.memoryBudgetBytes);
    expect(plan.windowMs).toBeGreaterThan(0);
  });
  it('rejects configurations whose conservative working set exceeds budget',()=>{
    expect(()=>planStreamingExport(4096,4096,60,{memoryBudgetBytes:64*1024*1024})).toThrow();
  });
  it('rejects invalid budgets',()=>{
    expect(()=>planStreamingExport(1280,720,30,{memoryBudgetBytes:1024})).toThrow();
  });
});
