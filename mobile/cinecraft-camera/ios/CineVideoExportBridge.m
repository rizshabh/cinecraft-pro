#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(CineVideoExport, NSObject)
RCT_EXTERN_METHOD(getCapabilities:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(begin:(NSDictionary *)config resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(writeRgbaFrameHandle:(NSString *)sessionId frameHandle:(NSString *)frameHandle presentationTimeUs:(nonnull NSNumber *)presentationTimeUs resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(writeRgbaFrame:(NSString *)sessionId rgbaBase64:(NSString *)rgbaBase64 width:(nonnull NSNumber *)width height:(nonnull NSNumber *)height presentationTimeUs:(nonnull NSNumber *)presentationTimeUs resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(writePcm16Audio:(NSString *)sessionId pcm16Base64:(NSString *)pcm16Base64 sampleRate:(nonnull NSNumber *)sampleRate channels:(nonnull NSNumber *)channels presentationTimeUs:(nonnull NSNumber *)presentationTimeUs resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(finish:(NSString *)sessionId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(cancel:(NSString *)sessionId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
@end
