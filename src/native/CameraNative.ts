import {NativeModules, NativeEventEmitter, DeviceEventEmitter, Platform} from 'react-native';
import type {CameraCapabilities, RecordingResult, RecordingMetadata, PhotoCaptureOptions, PhotoResult} from '../types/camera';

interface NativeCameraModule {
  getCapabilities(): Promise<CameraCapabilities>;
  getAudioInputs(): Promise<any>;
  getAudioMeterSupport(): Promise<{available: boolean; reason?: string}>;
  getFocusInfo(cameraId: string): Promise<FocusInfo>;
  getLensInfo(cameraId: string): Promise<LensInfo>;
  setZoom(factor: number, durationMs?: number): Promise<boolean>;
  getStabilizationInfo(cameraId: string): Promise<StabilizationInfo>;
  setStabilization(videoEnabled: boolean, opticalEnabled: boolean): Promise<boolean>;
  startHorizonUpdates(): Promise<boolean>;
  stopHorizonUpdates(): Promise<boolean>;
  startPreview(viewTag: number, cameraId?: string): Promise<void>;
  setManualControls(controls: {cameraId?: string; iso?: number; shutterMs?: number; focus?: number; whiteBalanceKelvin?: number; filterEffect?: string; colorGains?: number[]; exposureComp?: number; flashMode?: 'off' | 'on' | 'auto' | 'torch'; aeLocked?: boolean; tapFocusX?: number; tapFocusY?: number; resetFocus?: boolean; logProfile?: string; toneCurve?: {r: number[]; g: number[]; b: number[]} | null}): Promise<boolean>;
  stopPreview(): Promise<void>;
  startRecording(options?: {fps?: number; width?: number; height?: number; cameraId?: string; bitrate?: number; audioEnabled?: boolean; audioBitrate?: number; audioSampleRate?: number; audioChannels?: number; audioInputId?: string; codec?: 'H264' | 'HEVC'; hdr?: boolean; filterEffect?: string; colorGains?: number[]; exposureComp?: number; logProfile?: string}): Promise<string | RecordingResult>;
  stopRecording(): Promise<RecordingResult>;
  capturePhoto(options?: PhotoCaptureOptions): Promise<PhotoResult>;
  isPhotoCaptureSupported(): Promise<boolean>;
  inspectRecordingMetadata(uri: string): Promise<RecordingMetadata>;
  listCapturedMedia(): Promise<CapturedMedia[]>;
  getVideoThumbnail(path: string): Promise<{uri?: string; durationMs: number}>;
  deleteMedia(uris: string[]): Promise<boolean>;
  applyLookToMedia(payload: MediaGradePayload): Promise<CapturedMedia>;
  previewLookOnMedia(payload: MediaGradePayload): Promise<string>;
  cancelApplyLook(): Promise<boolean>;
  renderLookThumbnails(payload: LookThumbnailPayload): Promise<Record<string, string>>;
  extractPoseOutline(uri: string): Promise<PoseGuide>;
  getFocusPosition(): Promise<number | null>;
  rackFocus(from: number, to: number, durationMs: number): Promise<boolean>;
  setOrientationLock(mode: 'auto' | 'portrait' | 'landscape'): Promise<number>;
}
type Curves = {r: number[]; g: number[]; b: number[]};
export interface PoseGuide {uri: string; ghostUri?: string; width: number; height: number}
export interface LookThumbnailPayload {
  neutral: Curves;
  looks: Array<{id: string; effect: string} & Partial<Curves>>;
}
export interface CapturedMedia {
  uri: string; path: string; name: string; isVideo: boolean; mtimeMs: number; bytes: number;
  durationMs?: number; width?: number; height?: number;
}
export interface MediaGradePayload {
  uri: string; isVideo: boolean; name?: string; label?: string;
  look?: Curves; neutral: Curves; effect: 'none' | 'mono' | 'sepia';
  /** Log transfer the file was recorded with (decoded before the look). Omit for normal footage. */
  inputLog?: string;
}
const NativeCamera = NativeModules.CineCamera as NativeCameraModule | undefined;
function requireNative(): NativeCameraModule {
  if (!NativeCamera) throw new Error(`CineCamera native module is not linked on ${Platform.OS}.`);
  return NativeCamera;
}
export interface AudioInputDevice {
  id: string; name: string; type: string; selectable: boolean;
}
export const CameraAPI = {
  getCapabilities: () => requireNative().getCapabilities(),
  getAudioInputs: () => requireNative().getAudioInputs(),
  getAudioMeterSupport: () => requireNative().getAudioMeterSupport(),
  getFocusInfo: (cameraId: string) => requireNative().getFocusInfo(cameraId),
  getLensInfo: (cameraId: string) => requireNative().getLensInfo(cameraId),
  setZoom: (factor: number, durationMs = 0) => requireNative().setZoom(factor, durationMs),
  getStabilizationInfo: (cameraId: string) => requireNative().getStabilizationInfo(cameraId),
  setStabilization: (videoEnabled: boolean, opticalEnabled: boolean) => requireNative().setStabilization(videoEnabled, opticalEnabled),
  startHorizonUpdates: () => requireNative().startHorizonUpdates(),
  stopHorizonUpdates: () => requireNative().stopHorizonUpdates(),
  startPreview: (viewTag: number, cameraId?: string) => requireNative().startPreview(viewTag, cameraId),
  setManualControls: (controls: {cameraId?: string; iso?: number; shutterMs?: number; focus?: number; whiteBalanceKelvin?: number; filterEffect?: string; colorGains?: number[]; exposureComp?: number; flashMode?: 'off' | 'on' | 'auto' | 'torch'; aeLocked?: boolean; tapFocusX?: number; tapFocusY?: number; resetFocus?: boolean; logProfile?: string; toneCurve?: {r: number[]; g: number[]; b: number[]} | null}) =>
    requireNative().setManualControls(controls),
  triggerTapToFocus: (x: number, y: number) => requireNative().setManualControls({tapFocusX: x, tapFocusY: y}),
  resetFocus: () => requireNative().setManualControls({resetFocus: true}),
  stopPreview: () => requireNative().stopPreview(),
  startRecording: (options?: {fps?: number; width?: number; height?: number; cameraId?: string; bitrate?: number; audioEnabled?: boolean; audioBitrate?: number; audioSampleRate?: number; audioChannels?: number; audioInputId?: string; codec?: 'H264' | 'HEVC'; hdr?: boolean; filterEffect?: string; colorGains?: number[]; exposureComp?: number; logProfile?: string}) =>
    requireNative().startRecording(options),
  stopRecording: () => requireNative().stopRecording(),
  listCapturedMedia: () => requireNative().listCapturedMedia(),
  getVideoThumbnail: (path: string) => requireNative().getVideoThumbnail(path),
  renderLookThumbnails: (payload: LookThumbnailPayload) => requireNative().renderLookThumbnails(payload),
  extractPoseOutline: (uri: string) => requireNative().extractPoseOutline(uri),
  deleteMedia: (uris: string[]) => requireNative().deleteMedia(uris),
  applyLookToMedia: (p: MediaGradePayload) => requireNative().applyLookToMedia(p),
  previewLookOnMedia: (p: MediaGradePayload) => requireNative().previewLookOnMedia(p),
  cancelApplyLook: () => requireNative().cancelApplyLook(),
  getFocusPosition: () => requireNative().getFocusPosition(),
  rackFocus: (from: number, to: number, durationMs: number) => requireNative().rackFocus(from, to, durationMs),
  setOrientationLock: (mode: 'auto' | 'portrait' | 'landscape') => requireNative().setOrientationLock(mode),
  capturePhoto: (options?: PhotoCaptureOptions) => requireNative().capturePhoto(options),
  /** False (never throws) when the module is missing or the device/session cannot take stills. */
  isPhotoCaptureSupported: async () => { try { return await requireNative().isPhotoCaptureSupported(); } catch { return false; } },
  inspectRecordingMetadata: (uri: string) => requireNative().inspectRecordingMetadata(uri),
};
export const cameraEvents = NativeCamera ? new NativeEventEmitter(NativeCamera as never) : null;
const NativeAnalysisEmitter = NativeModules.CineCameraAnalysisEmitter;
const analysisEvents = Platform.OS === 'ios' && NativeAnalysisEmitter
  ? new NativeEventEmitter(NativeAnalysisEmitter)
  : null;

export interface CameraTelemetry {
  cameraId?: string;
  iso?: number;
  exposureMs?: number;
  focusDistanceDiopters?: number;
  aeState?: 'converged' | 'searching' | 'locked' | 'flash-required' | 'inactive' | 'unknown';
  timestampNs?: number;
}
export const subscribeCameraTelemetry = (listener: (data: CameraTelemetry) => void) =>
  DeviceEventEmitter.addListener('CineCameraTelemetry', listener);

export interface FrameAnalysis {
  cameraId?: string;
  histogram?: number[];
  redHistogram?: number[];
  greenHistogram?: number[];
  blueHistogram?: number[];
  waveform?: number[];
  zebraMask?: number[];
  focusPeakingMask?: number[];
  falseColorMask?: number[];
  zebraThreshold?: number;
  focusThreshold?: number;
  overlayWidth?: number;
  overlayHeight?: number;
  waveformWidth?: number;
  waveformHeight?: number;
  meanLuma?: number;
  shadowClipPercent?: number;
  highlightClipPercent?: number;
  sampleCount?: number;
  timestampMs?: number;
}
export const subscribeFrameAnalysis = (listener: (data: FrameAnalysis) => void) =>
  Platform.OS === 'ios' && analysisEvents
    ? analysisEvents.addListener('CineCameraFrameAnalysis', listener)
    : DeviceEventEmitter.addListener('CineCameraFrameAnalysis', listener);

export interface AudioMeterReading {
  peakAmplitude: number;
  dbfs: number;
  clipping: boolean;
  timestampMs: number;
  meterType: string;
}
export const subscribeAudioMeter = (listener: (data: AudioMeterReading) => void) =>
  DeviceEventEmitter.addListener('CineCameraAudioMeter', listener);

export interface FocusInfo {
  cameraId: string;
  supported: boolean;
  controlScale: string;
  minFocusDistanceDiopters?: number;
  minFocusDistanceMeters?: number;
  focusCalibration?: string;
  focalLengthsMm?: number[];
  fieldOfViewDegrees?: number;
  note: string;
}

export interface LensInfo {
  cameraId: string;
  lensType: string;
  minZoomFactor: number;
  maxZoomFactor: number;
  zoomRatioSupported: boolean;
  focalLengthsMm: number[];
  fieldOfViewDegrees?: number;
  physicalCameraIds?: string[];
  note: string;
}

export interface StabilizationInfo {
  cameraId: string;
  supportsVideoStabilization: boolean;
  supportsOpticalStabilization: boolean;
  videoModes: string[];
  note: string;
}
export interface HorizonReading {
  rollDegrees: number;
  pitchDegrees: number;
  /** Camera heading in degrees (relative; for pan-speed coaching). */
  yawDegrees?: number;
  uiRotationDegrees?: number;
  level: boolean;
  timestampMs: number;
}
export const subscribeHorizon = (listener: (reading: HorizonReading) => void) =>
  DeviceEventEmitter.addListener('CineCameraHorizon', listener);
