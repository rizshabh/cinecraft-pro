
import {resampleTrackingPathBounded,smoothTrackingPathAdvanced,findTrackingGaps} from './maskTrackingAdvanced';
describe('advanced tracking safeguards',()=>{
  const samples:any[]=[
    {timeMs:0,x:0,y:0,scaleX:1,scaleY:1,rotationDeg:359,opacity:1,confidence:1,source:'manual'},
    {timeMs:100,x:1,y:1,scaleX:1.2,scaleY:1.2,rotationDeg:1,opacity:0.5,confidence:0.8,source:'imported'},
    {timeMs:1000,x:8,y:8,scaleX:1,scaleY:1,rotationDeg:20,opacity:1,confidence:0.7,source:'manual'},
  ];
  it('bounds resampling and reports unsupported long gaps',()=>{
    expect(resampleTrackingPathBounded(samples,50)).toHaveLength(21);
    expect(()=>resampleTrackingPathBounded(samples,1,10)).toThrow();
    expect(findTrackingGaps(samples,200)).toEqual([{startMs:100,endMs:1000,gapMs:900}]);
  });
  it('smooths rotation over the short path and anchors endpoints',()=>{
    const path=resampleTrackingPathBounded(samples,50);
    const result=smoothTrackingPathAdvanced(path,2,0.5);
    expect(result[0].x).toBe(path[0].x);
    expect(result[result.length-1].x).toBe(path[path.length-1].x);
    expect(result[1].rotationDeg).toBeGreaterThan(350);
  });
});

import {resampleTrackingPathEased,splitTrackingRuns} from './maskTrackingAdvanced';
describe('eased tracking and gap-separated runs',()=>{
 const samples:any[]=[
  {timeMs:0,x:0,y:0,scaleX:1,scaleY:1,rotationDeg:0,opacity:1,confidence:1,source:'manual'},
  {timeMs:100,x:10,y:10,scaleX:2,scaleY:2,rotationDeg:90,opacity:.5,confidence:.8,source:'manual'},
  {timeMs:1000,x:20,y:20,scaleX:1,scaleY:1,rotationDeg:180,opacity:1,confidence:.1,source:'manual'},
 ];
 it('uses eased interpolation and preserves the final observation',()=>{
  const path=resampleTrackingPathEased(samples.slice(0,2),25);
  expect(path[0].x).toBe(0);expect(path[path.length-1].x).toBe(10);
  expect(path[1].x).toBeLessThan(5);
  expect(()=>resampleTrackingPathEased(samples,1,10)).toThrow();
 });
 it('splits long gaps and low-confidence observations',()=>{
  const runs=splitTrackingRuns(samples,200,.3);
  expect(runs).toHaveLength(1);expect(runs[0]).toHaveLength(2);
 });
});
