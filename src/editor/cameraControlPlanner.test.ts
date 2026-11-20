import {planExposure,shutterFromAngle,exposureCompensationSteps} from './cameraControlPlanner';
describe('camera control planner',()=>{
 test('clamps to reported device limits',()=>{expect(planExposure({iso:6400,shutterSeconds:1/30,frameRate:30},{minIso:50,maxIso:3200,minShutter:1/8000,maxShutter:1}).iso).toBe(3200);});
 test('180 degree shutter calculation',()=>{expect(shutterFromAngle(24,180)).toBeCloseTo(1/48);});
 test('exposure compensation snaps to device step',()=>{expect(exposureCompensationSteps(0.7,-2,2,.3)).toBe(.6);});
});
