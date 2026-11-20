import React from 'react';
import {requireNativeComponent, StyleProp, ViewStyle} from 'react-native';

type Props = {
  style?: StyleProp<ViewStyle>;
  cameraId?: string;
  zebraThreshold?: number;
  focusThreshold?: number;
};

const NativePreview = requireNativeComponent<Props>('CineCameraPreview');

export function NativeCameraPreview({style, cameraId, zebraThreshold, focusThreshold}: Props) {
  return <NativePreview style={style} cameraId={cameraId}
    zebraThreshold={zebraThreshold} focusThreshold={focusThreshold} />;
}
