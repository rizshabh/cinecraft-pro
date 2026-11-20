#import <React/RCTBridgeModule.h>
@interface RCT_EXTERN_MODULE(CineGpuMaskRenderer, NSObject)
RCT_EXTERN_METHOD(getCapabilities:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(releaseResources:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(applyMaskedGrade:(NSString *)rgbaBase64
                  maskAlpha:(NSString *)maskAlpha
                  width:(nonnull NSNumber *)width height:(nonnull NSNumber *)height
                  maskWidth:(nonnull NSNumber *)maskWidth maskHeight:(nonnull NSNumber *)maskHeight
                  exposure:(nonnull NSNumber *)exposure contrast:(nonnull NSNumber *)contrast
                  saturation:(nonnull NSNumber *)saturation temperature:(nonnull NSNumber *)temperature
                  tint:(nonnull NSNumber *)tint fade:(nonnull NSNumber *)fade maskStrength:(nonnull NSNumber *)maskStrength
                  invertMask:(nonnull NSNumber *)invertMask
                  resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
@end
