#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(CineMaskCompositor, NSObject)
RCT_EXTERN_METHOD(compositeRgba:(NSString *)baseRgba
                  effectRgba:(NSString *)effectRgba
                  maskAlpha:(NSString *)maskAlpha
                  width:(nonnull NSNumber *)width
                  height:(nonnull NSNumber *)height
                  effectOpacity:(nonnull NSNumber *)effectOpacity
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(getBackendInfo:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end
