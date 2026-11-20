#import <React/RCTViewManager.h>
@interface RCT_EXTERN_MODULE(CineCameraPreviewManager, RCTViewManager)
RCT_EXPORT_VIEW_PROPERTY(cameraId, NSString)
RCT_EXPORT_VIEW_PROPERTY(zebraThreshold, NSNumber)
RCT_EXPORT_VIEW_PROPERTY(focusThreshold, NSNumber)
@end
