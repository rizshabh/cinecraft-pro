import React from 'react';
import {requireNativeComponent, StyleProp, ViewStyle} from 'react-native';

type Props = {
  style?: StyleProp<ViewStyle>;
  cameraId?: string;
  zebraThreshold?: number;
  focusThreshold?: number;
  /** Run native frame analysis (histogram / assists). Off saves ISP bandwidth and JS work. */
  analysisEnabled?: boolean;
  /** '16:9' (video) or '4:3' (photo): preview buffer shape. */
  previewAspect?: '16:9' | '4:3';
};

const NativePreview = requireNativeComponent<Props>('CineCameraPreview');

// Memoised: the camera screen re-renders often (timers, HUD), the native preview never needs to.
export const NativeCameraPreview = React.memo(function NativeCameraPreview({
  style, cameraId, zebraThreshold, focusThreshold, analysisEnabled, previewAspect,
}: Props) {
  return <NativePreview style={style} cameraId={cameraId}
    zebraThreshold={zebraThreshold} focusThreshold={focusThreshold}
    analysisEnabled={analysisEnabled} previewAspect={previewAspect} />;
});
