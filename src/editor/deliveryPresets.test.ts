import {DELIVERY_PRESETS,getDeliveryPreset,estimateDeliveryMegabytes} from './deliveryPresets';
describe('delivery presets',()=>{
 test('preset catalog is non-empty and returns copies',()=>{expect(DELIVERY_PRESETS.length).toBeGreaterThan(0);expect(getDeliveryPreset(DELIVERY_PRESETS[0].id)).not.toBe(DELIVERY_PRESETS[0]);});
 test('file size estimate grows with duration',()=>{expect(estimateDeliveryMegabytes(120000,10e6)).toBeGreaterThan(estimateDeliveryMegabytes(60000,10e6));});
});
