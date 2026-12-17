export type CameraFacing = 'back' | 'front';
export type CameraMode = 'photo' | 'video';

export interface CameraFormat {
  width: number;
  height: number;
  minFps: number;
  maxFps: number;
  pixelFormat?: string;
  supportsHDR?: boolean;
  supports10Bit?: boolean;
  supportedColorSpaces?: string[];
  /** Android: the video recorder can use this exact size (preview / photo-only sizes are false). */
  recordable?: boolean;
  /** Android: highest frame rate the phone's HEVC / H.264 encoder accepts at this size (0 = cannot encode). */
  hevcMaxFps?: number;
  h264MaxFps?: number;
}

export interface CameraDescriptor {
  id: string;
  name: string;
  facing: CameraFacing;
  formats: CameraFormat[];
  supportsFlash: boolean;
  supportsManualExposure: boolean;
  supportsManualFocus: boolean;
  supportsWhiteBalanceLock: boolean;
  supportsStabilization: boolean;
  /** Android: ISP accepts per-channel creative tone curves (filters render in-camera). */
  supportsToneCurve?: boolean;
  /** Android: ISP colour effects available ('mono', 'sepia', …). */
  supportedEffects?: string[];
  minZoomFactor?: number;
  maxZoomFactor?: number;
  supportsHDR?: boolean;
  supports10Bit?: boolean;
  supportedCodecs?: string[];
  dynamicRangeProfiles?: string[];
}

export interface CameraCapabilities {
  platform: string;
  cameras: CameraDescriptor[];
  codecs: string[];
  codecProfiles?: Array<{
    name: string;
    mime: string;
    hardwareAccelerated?: boolean;
    profiles?: string[];
    maxWidth?: number;
    maxHeight?: number;
    maxFrameRate?: number;
  }>;
  hdrAvailable?: boolean;
  tenBitAvailable?: boolean;
  dynamicRangeProfiles?: string[];
  note?: string;
}

export interface RecordingResult {
  uri: string;
  durationMs?: number;
  galleryUri?: string;
  name?: string;
}

export interface PhotoCaptureOptions {
  /** Also add the JPEG to the system photo library (Android 10+ / iOS add-only permission). */
  saveToGallery?: boolean;
}
export interface PhotoResult {
  uri: string; width: number; height: number; bytes: number; format: 'jpeg';
  /** Android: EXIF rotation applied by the camera (degrees). */
  rotationDegrees?: number;
  galleryUri?: string;
  /** Set when saveToGallery was requested but could not be honoured. The photo itself still exists at `uri`. */
  galleryError?: string;
}

export interface RecordingTrackMetadata {
  trackIndex: number;
  mime?: string;
  mediaType?: string;
  width?: number;
  height?: number;
  frameRate?: number;
  bitRate?: number;
  profile?: number;
  level?: number;
  colorStandard?: number;
  colorTransfer?: number;
  colorRange?: number;
  colorPrimaries?: string;
  transferFunction?: string;
  yCbCrMatrix?: string;
  codecFourCC?: string;
  sampleRate?: number;
  channelCount?: number;
  naturalWidth?: number;
  naturalHeight?: number;
}

export interface RecordingMetadata {
  uri: string;
  tracks: RecordingTrackMetadata[];
  hasVideoTrack: boolean;
  hasAudioTrack: boolean;
  /** Stage 104: container sniffed natively ("mp4", "mov", ...); absent if it could not be determined. */
  container?: string;
  durationMs?: number;
  /** Display rotation tag from the file (0/90/180/270). */
  rotationDegrees?: number;
  fileBytes?: number;
}
