import React, {useCallback, useEffect, useMemo, useState, useRef} from 'react';
import {
  View, Text, Pressable, StyleSheet, ScrollView,
  PermissionsAndroid, Platform, StatusBar,
  useWindowDimensions, Animated, Image, Linking, Modal, FlatList,
  PanResponder, DeviceEventEmitter, AppState,
  type LayoutChangeEvent,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import {launchImageLibrary} from 'react-native-image-picker';
import {
  CameraAPI,
  subscribeCameraTelemetry, type CameraTelemetry,
  subscribeFrameAnalysis, type FrameAnalysis,
  subscribeHorizon, type HorizonReading,
  subscribeAudioMeter,
  type PoseGuide,
} from '../native/CameraNative';
import {NativeCameraPreview} from '../components/NativeCameraPreview';
import {MediaGallery} from '../components/MediaGallery';
import {LOOK_THUMBNAILS} from '../camera/lookThumbnails';
import {useCameraLookPreviews} from '../studio/samplePreviews';
import {FadeIn} from '../components/FadeIn';
import {rememberCapture} from '../camera/mediaMeta';
import {FRAME_RATIOS, matte, ratioLabel, validRatio, type RatioChoice} from '../camera/aspectRatio';
import {ShotListSheet} from '../components/ShotListSheet';
import {EMPTY_SHOT_LIST, loadShotList, nextSlate, recordTake, saveShotList, type ShotList} from '../project/shotPlanner';
import {LutStudio} from '../studio/LutStudio';
import {Icon, type IconName} from '../components/Icon';
import type {CapturedMedia} from '../native/CameraNative';
import {SettingsSheet} from '../components/SettingsSheet';
import {Panel, Row as UIRow, Segmented, Btn, Stepper, Sheet} from '../components/ui';
import {theme} from '../theme';
import {ShotPicker, ShotGuideOverlay} from '../components/ShotGuide';
import type {Shot} from '../camera/shotLibrary';
import type {CameraCapabilities} from '../types/camera';
import {
  CAPCUT_FILTER_PRESETS,
  FILTER_CATEGORIES,
  isNeutralFilter,
  type FilterPreset,
  type FilterCategory,
} from '../camera/filterPresets';
import {buildToneCurves} from '../camera/filterGrade';
import {
  CINEMA_LUT_PRESETS,
  getLutPresetById,
  type CinemaLutPreset,
} from '../camera/lutPresets';
import {
  CINEMA_LOG_PROFILES,
  getLogProfileById,
  type CinemaLogProfile,
} from '../camera/logProfiles';

// Composition Grid Types
export type GridType = 'thirds' | 'phi' | 'spiral' | 'crosshair' | 'diagonal' | 'cinema239' | 'square' | 'off';

export const GRID_OPTIONS: {type: GridType; label: string; icon: string; desc: string}[] = [
  {type: 'thirds', label: 'Rule of Thirds', icon: '3×3', desc: 'Standard 3×3 classic composition'},
  {type: 'phi', label: 'Golden Ratio (Phi)', icon: 'PHI', desc: 'Divine proportion 1 : 0.618 : 1'},
  {type: 'spiral', label: 'Golden Spiral', icon: 'FIB', desc: 'Fibonacci logarithmic spiral'},
  {type: 'crosshair', label: 'Center Crosshair', icon: '+', desc: 'Symmetrical center perspective'},
  {type: 'diagonal', label: 'Harmonic Diagonal', icon: 'DIAG', desc: 'Dynamic action diagonal triangles'},
  {type: 'cinema239', label: 'Cinema 2.39:1 Scope', icon: 'SCOPE', desc: 'Anamorphic widescreen letterbox'},
  {type: 'square', label: 'Square 1:1 Social', icon: '1:1', desc: 'Framed 1:1 square crop guide'},
  {type: 'off', label: 'Grid Off', icon: 'OFF', desc: 'Clean unobstructed viewfinder'},
];

// ISO Presets
const ISO_OPTIONS = [
  {label: 'AUTO', value: null},
  {label: '50', value: 50},
  {label: '100', value: 100},
  {label: '200', value: 200},
  {label: '400', value: 400},
  {label: '800', value: 800},
  {label: '1600', value: 1600},
  {label: '3200', value: 3200},
  {label: '6400', value: 6400},
];

// Shutter speeds (value = exposure in ms). Long exposures are photo-only; the sensor's own range clamps them natively.
const SHUTTER_DENOMS = [8000, 4000, 2000, 1000, 500, 250, 125, 120, 100, 60, 50, 48, 30, 25, 24, 15, 8, 4, 2];
const shutterLabel = (ms: number) =>
  ms >= 1000 ? `${(ms / 1000).toFixed(ms % 1000 ? 1 : 0)}"` : `1/${Math.round(1000 / ms)}`;
const SHUTTER_OPTIONS: {label: string; value: number | null}[] = [
  {label: 'AUTO', value: null},
  ...[...SHUTTER_DENOMS].reverse().map(d => ({label: `1/${d}`, value: Math.round((1000 / d) * 100) / 100})),
  {label: '1"', value: 1000},
];
/** Video speeds: only exposures that fit in one frame, always including the 180° speed (1 / 2·fps). */
const videoShutterOptions = (fps: number): {label: string; value: number | null}[] => {
  const frameMs = 1000 / Math.max(1, fps);
  const denoms = new Set(SHUTTER_DENOMS.filter(d => 1000 / d <= frameMs + 0.01));
  denoms.add(Math.round(2 * fps));
  return [
    {label: 'AUTO', value: null},
    ...[...denoms].sort((a, b) => a - b).map(d => ({label: `1/${d}`, value: Math.round((1000 / d) * 100) / 100})),
  ];
};
const SHUTTER_UNIT_KEY = 'cc.shutterUnit';

// White Balance Kelvin Presets
const WB_OPTIONS = [
  {label: 'AUTO', value: null},
  {label: '2800K', value: 2800},
  {label: '3200K', value: 3200},
  {label: '4000K', value: 4000},
  {label: '5000K', value: 5000},
  {label: '5600K', value: 5600},
  {label: '6500K', value: 6500},
  {label: '7500K', value: 7500},
];

// Exposure Compensation Presets
const EV_OPTIONS = [
  {label: '-2.0', value: -2.0},
  {label: '-1.3', value: -1.3},
  {label: '-1.0', value: -1.0},
  {label: '-0.7', value: -0.7},
  {label: '0.0', value: 0.0},
  {label: '+0.7', value: 0.7},
  {label: '+1.0', value: 1.0},
  {label: '+1.3', value: 1.3},
  {label: '+2.0', value: 2.0},
];

// Manual Focus Steps
const FOCUS_STEPS = [
  {label: 'AF-C', value: null},
  {label: 'MACRO', value: 1.0},
  {label: '0.2m', value: 0.8},
  {label: '0.5m', value: 0.5},
  {label: '1.5m', value: 0.25},
  {label: '∞ INF', value: 0.0},
];

export interface QualityProfile {
  label: string;
  width: number;
  height: number;
  fps: number;
  desc: string;
  bitrate: number;
}

// Fallback Quality Profiles if hardware capabilities have not yet loaded
const DEFAULT_QUALITY_PROFILES: QualityProfile[] = [
  {label: '8K 30', width: 7680, height: 4320, fps: 30, desc: 'Ultra Cinema 8K 30fps Master (100 Mbps)', bitrate: 100_000_000},
  {label: '8K 24', width: 7680, height: 4320, fps: 24, desc: 'Ultra Cinema 8K 24fps Film Native (85 Mbps)', bitrate: 85_000_000},
  {label: '4K 60', width: 3840, height: 2160, fps: 60, desc: 'Ultra HD 60fps Cinema (60 Mbps)', bitrate: 60_000_000},
  {label: '4K 30', width: 3840, height: 2160, fps: 30, desc: 'Ultra HD 30fps Cinema (45 Mbps)', bitrate: 45_000_000},
  {label: '4K 24', width: 3840, height: 2160, fps: 24, desc: 'Ultra HD 24fps Film Native (40 Mbps)', bitrate: 40_000_000},
  {label: '1080p 120', width: 1920, height: 1080, fps: 120, desc: 'Full HD 120fps Slow-Mo (40 Mbps)', bitrate: 40_000_000},
  {label: '1080p 60', width: 1920, height: 1080, fps: 60, desc: 'Full HD 60fps Ultra Smooth (25 Mbps)', bitrate: 25_000_000},
  {label: '1080p 30', width: 1920, height: 1080, fps: 30, desc: 'Full HD 30fps Standard (18 Mbps)', bitrate: 18_000_000},
  {label: '720p 30', width: 1280, height: 720, fps: 30, desc: 'HD 720p Lightweight (8 Mbps)', bitrate: 8_000_000},
];

// Compiled ISP tone curves are pure functions of the preset, so compile each once.
const toneCurveCache = new Map<string, ReturnType<typeof buildToneCurves>>();
function getToneCurves(preset: FilterPreset) {
  let curves = toneCurveCache.get(preset.id);
  if (!curves) {
    curves = buildToneCurves(preset.grade);
    toneCurveCache.set(preset.id, curves);
  }
  return curves;
}

const ACCENT = theme.accent;
const LAST_MEDIA_KEY = 'cinecraft.lastMedia.v1';
const POSE_GUIDE_KEY = 'cinecraft.poseGuide.v1';
const ORIENTATION_KEY = 'cinecraft.orientationLock.v1';
const RATIO_KEY = 'cinecraft.frameRatio.v1';
type OrientationLock = 'auto' | 'portrait' | 'landscape';
type LastMedia = {uri: string; galleryUri?: string; isVideo: boolean; durationMs?: number};
const RETICLE = 64;
const SENSOR_UI_INTERVAL_MS = 400; // throttle native events to 2.5 FPS for silky smooth JS event loop

type FlashMode = 'off' | 'auto' | 'on' | 'torch';
type CaptureMode = 'photo' | 'video';
type TelemetryParam = 'iso' | 'shutter' | 'ev' | 'wb' | 'focus';

export interface CameraScreenProps {
  onOpenEditor?: (uri: string | null, durationMs?: number, lutId?: string) => void;
}

export function CameraScreen({onOpenEditor}: CameraScreenProps = {}) {
  const {width, height} = useWindowDimensions();

  const [deviceUiRotation, setDeviceUiRotation] = useState<number>(0);
  const uiRotationAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let target = 0;
    if (deviceUiRotation === 90) target = 90;
    else if (deviceUiRotation === 270) target = -90;
    else if (deviceUiRotation === 180) target = 180;
    else target = 0;

    Animated.spring(uiRotationAnim, {
      toValue: target,
      friction: 8,
      tension: 40,
      useNativeDriver: true,
    }).start();
  }, [deviceUiRotation]);

  const uiRotateStyle = useMemo(() => ({
    transform: [
      {
        rotate: uiRotationAnim.interpolate({
          inputRange: [-90, 0, 90, 180],
          outputRange: ['-90deg', '0deg', '90deg', '180deg'],
        }),
      },
    ],
  }), [uiRotationAnim]);

  // Native-driven 60 FPS electronic horizon animated values (zero React re-renders!)
  const horizonRollAnim = useRef(new Animated.Value(0)).current;
  const horizonPitchAnim = useRef(new Animated.Value(0)).current;

  const horizonLineStyle = useMemo(() => ({
    transform: [
      {translateY: horizonPitchAnim},
      {
        rotate: horizonRollAnim.interpolate({
          inputRange: [-180, 180],
          outputRange: ['180deg', '-180deg'],
        }),
      },
    ],
  }), [horizonPitchAnim, horizonRollAnim]);

  const [capabilities, setCapabilities] = useState<CameraCapabilities | null>(null);
  const [selectedCamera, setSelectedCamera] = useState<string | undefined>();
  const [captureMode, setCaptureMode] = useState<CaptureMode>('video');
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [busy, setBusy] = useState(false);

  // Top Bar & Pro Controls
  const [flashMode, setFlashMode] = useState<FlashMode>('off');
  const [hdrActive, setHdrActive] = useState(false);
  const [logActive, setLogActive] = useState(false);
  const [selectedLogProfile, setSelectedLogProfile] = useState<CinemaLogProfile>(CINEMA_LOG_PROFILES[0]);
  const logActiveRef = useRef(false); logActiveRef.current = logActive;
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioItem, setStudioItem] = useState<CapturedMedia | null>(null);
  const logProfileRef = useRef(selectedLogProfile.id); logProfileRef.current = selectedLogProfile.id;
  const [aeLocked, setAeLocked] = useState(false);
  const [focusMode, setFocusMode] = useState<'af' | 'mf'>('af');

  // Cinema LUT & One-Go Workflow
  const [selectedLut, setSelectedLut] = useState<CinemaLutPreset>(CINEMA_LUT_PRESETS[0]);
  const appliedLutRef = useRef<CinemaLutPreset>(CINEMA_LUT_PRESETS[0]);
  const [postShotReviewVisible, setPostShotReviewVisible] = useState<boolean>(false);
  const [postShotCompareMode, setPostShotCompareMode] = useState<'lut' | 'log'>('lut');
  const [postShotLutIntensity, setPostShotLutIntensity] = useState<number>(1.0);
  const [postShotMedia, setPostShotMedia] = useState<{uri: string; isVideo: boolean; durationMs?: number} | null>(null);

  // Modals
  const [qualityModalOpen, setQualityModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  // Filter Presets (closed by default for clean cinematic viewfinder)
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<FilterCategory>('Trending');
  const [activeFilter, setActiveFilter] = useState<FilterPreset>(CAPCUT_FILTER_PRESETS[0]);

  // Pro Camera Parameter States
  const [activeTelemetryParam, setActiveTelemetryParam] = useState<TelemetryParam | null>(null);
  const [manualIso, setManualIso] = useState<number | null>(null);
  const [manualShutterMs, setManualShutterMs] = useState<number | null>(null);
  // Look drawer previews: every look on the real sample photo, rendered once the drawer is first opened.
  const [lookDrawerUsed, setLookDrawerUsed] = useState(false);
  const lookPreviews = useCameraLookPreviews(lookDrawerUsed);
  useEffect(() => { if (filterDrawerOpen) setLookDrawerUsed(true); }, [filterDrawerOpen]);
  // Video shutter shown as cinema ANGLE (180°) or as SPEED (1/50); photo always uses speed.
  const [shutterUnit, setShutterUnit] = useState<'angle' | 'speed'>('angle');
  useEffect(() => {
    AsyncStorage.getItem(SHUTTER_UNIT_KEY).then(v => { if (v === 'angle' || v === 'speed') setShutterUnit(v); }).catch(() => {});
  }, []);
  const toggleShutterUnit = () => setShutterUnit(u => {
    const next = u === 'angle' ? 'speed' : 'angle';
    AsyncStorage.setItem(SHUTTER_UNIT_KEY, next).catch(() => {});
    return next;
  });
  const [manualWbKelvin, setManualWbKelvin] = useState<number | null>(null);
  const [manualFocus, setManualFocus] = useState<number | null>(null);
  const [exposureComp, setExposureComp] = useState<number>(0);
  const [zoomFactor, setZoomFactor] = useState(1);
  const zoomFactorRef = useRef(1);
  // Photo ↔ video: fade the frame to black while the camera swaps its 4:3 / 16:9 stream, then fade back,
  // so the reshaping and the session restart are never seen. The shutter colour crossfades in sync.
  const modeFade = useRef(new Animated.Value(0)).current;
  const shutterMode = useRef(new Animated.Value(0)).current; // 0 = photo (white), 1 = video (red)
  const modeSwitchingRef = useRef(false);
  // ── CINE tools (video): cinema 24p/180°, frame guides, smooth push, rack focus ──
  const [cineOpen, setCineOpen] = useState(false);
  // Video auto exposure holds a 180° shutter (sharp motion); ISO adapts. Toggle in Settings.
  const [motionSharp, setMotionSharp] = useState(true);
  // Black "starting camera" gap → branded cover that fades out on the first live frame.
  const [cameraLive, setCameraLive] = useState(false);
  const liveFade = useRef(new Animated.Value(1)).current;
  // Live cinematic Shot Guide.
  const [shotPickerOpen, setShotPickerOpen] = useState(false);
  const [activeShot, setActiveShot] = useState<Shot | null>(null);
  useEffect(() => {
    if (!modeSwitchingRef.current) shutterMode.setValue(captureMode === 'video' ? 1 : 0);
  }, [captureMode, shutterMode]);
  // Frame ratio (width / height as viewed; null = full frame). The full sensor frame is always recorded;
  // the ratio is saved with each capture and LUT Studio opens it cropped, changeable at any time.
  const [frameRatio, setFrameRatioState] = useState<RatioChoice>(null);
  const frameRatioRef = useRef<RatioChoice>(null); frameRatioRef.current = frameRatio;
  const [ratioOpen, setRatioOpen] = useState(false);
  const setFrameRatio = useCallback((r: RatioChoice) => {
    setFrameRatioState(r);
    AsyncStorage.setItem(RATIO_KEY, JSON.stringify(r)).catch(() => {});
  }, []);
  useEffect(() => {
    AsyncStorage.getItem(RATIO_KEY).then(v => { if (v) setFrameRatioState(validRatio(JSON.parse(v))); }).catch(() => {});
  }, []);
  // Shot list: the active shot's slate counts up with every capture.
  const [shotList, setShotListState] = useState<ShotList>(EMPTY_SHOT_LIST);
  const shotListRef = useRef<ShotList>(EMPTY_SHOT_LIST); shotListRef.current = shotList;
  const [shotListOpen, setShotListOpen] = useState(false);
  const setShotList = useCallback((l: ShotList) => { shotListRef.current = l; setShotListState(l); saveShotList(l); }, []);
  useEffect(() => { loadShotList().then(l => { shotListRef.current = l; setShotListState(l); }).catch(() => {}); }, []);
  const [pushSecs, setPushSecs] = useState(6);
  const [rackA, setRackA] = useState<number | null>(null);
  const [rackB, setRackB] = useState<number | null>(null);
  const [rackSecs, setRackSecs] = useState(3);
  const rackAtBRef = useRef(false);
  // Orientation lock: AUTO follows the phone; PORTRAIT / LANDSCAPE pin the controls and the recording.
  const [orientationLock, setOrientationLockState] = useState<OrientationLock>('auto');
  const applyOrientationLock = useCallback((mode: OrientationLock) => {
    setOrientationLockState(mode);
    AsyncStorage.setItem(ORIENTATION_KEY, mode).catch(() => {});
    CameraAPI.setOrientationLock(mode).then(deg => {
      if (deg >= 0) setDeviceUiRotation(deg);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    AsyncStorage.getItem(ORIENTATION_KEY).then(v => {
      if (v === 'portrait' || v === 'landscape') applyOrientationLock(v);
    }).catch(() => {});
  }, [applyOrientationLock]);
  zoomFactorRef.current = zoomFactor;
  const [dynamicZoomDisplay, setDynamicZoomDisplay] = useState<number | null>(null);
  const zoomDisplayTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Multi-touch Pinch & Touch Tracking
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const touchStartPosRef = useRef<{x: number; y: number}>({x: 0, y: 0});
  const touchStartTimeRef = useRef<number>(0);
  const lastTouchTimeRef = useRef<number>(0);
  const isPinchingRef = useRef<boolean>(false);
  const lastZoomCallRef = useRef<number>(0);
  const zoomTrailingRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showDynamicZoom = useCallback((factor: number) => {
    setDynamicZoomDisplay(factor);
    if (zoomDisplayTimeoutRef.current) clearTimeout(zoomDisplayTimeoutRef.current);
    zoomDisplayTimeoutRef.current = setTimeout(() => {
      setDynamicZoomDisplay(null);
    }, 1400);
  }, []);

  // Viewfinder Tools & Composition Grids
  const [gridType, setGridType] = useState<GridType>('thirds');
  const [levelActive, setLevelActive] = useState(true);
  const [histogramActive, setHistogramActive] = useState(true);
  const [timerSetting, setTimerSetting] = useState<0 | 3 | 5 | 10>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [stabilizationActive, setStabilizationActive] = useState(false);
  const [zebrasActive, setZebrasActive] = useState(false);
  const [peakingActive, setPeakingActive] = useState(false);
  const [falseColorActive, setFalseColorActive] = useState(false);

  // Hardware Sensor Data
  const [telemetry, setTelemetry] = useState<CameraTelemetry | null>(null);
  const [frameAnalysis, setFrameAnalysis] = useState<FrameAnalysis | null>(null);
  const [horizonRoll, setHorizonRoll] = useState(0);

  // Interactive Focus Box Reticle
  const [focusBox, setFocusBox] = useState<{x: number; y: number} | null>(null);
  const focusBoxAnim = useRef(new Animated.Value(1)).current;
  const [vfSize, setVfSize] = useState({w: 0, h: 0});
  // Space between the top status strip and the bottom deck; the 16:9 frame is fitted inside it.
  const [frameArea, setFrameArea] = useState({w: 0, h: 0});
  const onFrameAreaLayout = useCallback((e: LayoutChangeEvent) => {
    const {width: w, height: h} = e.nativeEvent.layout;
    setFrameArea(cur => (Math.abs(cur.w - w) < 1 && Math.abs(cur.h - h) < 1 ? cur : {w, h}));
  }, []);
  // Page position of the viewfinder: taps arrive in page coordinates, but the image now sits below
  // the status strip, so they must be converted to viewfinder-local coordinates (was the "focus lands
  // below my finger" bug).
  const vfRef = useRef<View>(null);
  const vfOriginRef = useRef({x: 0, y: 0});
  const measureViewfinder = useCallback(() => {
    vfRef.current?.measure((_x, _y, _w, _h, pageX, pageY) => {
      if (typeof pageX === 'number' && typeof pageY === 'number') vfOriginRef.current = {x: pageX, y: pageY};
    });
  }, []);
  const onViewfinderLayout = useCallback((e: LayoutChangeEvent) => {
    const {width: w, height: h} = e.nativeEvent.layout;
    setVfSize(cur => (cur.w === w && cur.h === h ? cur : {w, h}));
    requestAnimationFrame(measureViewfinder);
  }, [measureViewfinder]);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const toastSeqRef = useRef(0);

  // Recent Media & Toast
  const [lastMedia, setLastMediaState] = useState<LastMedia | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  // Pose guide: outline of the person in a reference photo, overlaid on the viewfinder.
  const [poseGuide, setPoseGuide] = useState<PoseGuide | null>(null);
  const [poseVisible, setPoseVisible] = useState(true);
  const [poseBusy, setPoseBusy] = useState(false);
  // outline = amber silhouette only · photo = full reference, person bright, background darkened
  const [poseMode, setPoseMode] = useState<'outline' | 'photo'>('outline');
  const [poseScale, setPoseScale] = useState(1);
  const [poseOpacity, setPoseOpacity] = useState(0.9);
  useEffect(() => {
    AsyncStorage.getItem(POSE_GUIDE_KEY).then(async raw => {
      if (!raw) return;
      const g = JSON.parse(raw);
      if (g?.uri && await RNFS.exists(g.uri.replace('file://', '')).catch(() => false)) {
        setPoseGuide(g);
        if (g.mode === 'photo' && g.ghostUri) setPoseMode('photo');
        if (typeof g.scale === 'number') setPoseScale(g.scale);
        if (typeof g.opacity === 'number') setPoseOpacity(g.opacity);
      }
    }).catch(() => {});
  }, []);
  // Persist the guide together with how the user likes it shown.
  useEffect(() => {
    if (!poseGuide) return;
    AsyncStorage.setItem(POSE_GUIDE_KEY, JSON.stringify({...poseGuide, mode: poseMode, scale: poseScale, opacity: poseOpacity})).catch(() => {});
  }, [poseGuide, poseMode, poseScale, poseOpacity]);
  // Light still thumbnail for the last clip (no video decoder running in the corner).
  const [lastThumbUri, setLastThumbUri] = useState<string | null>(null);
  useEffect(() => {
    setLastThumbUri(null);
    if (!lastMedia?.isVideo || !lastMedia.uri) return;
    let alive = true;
    CameraAPI.getVideoThumbnail(lastMedia.uri)
      .then(t => { if (alive && t.uri) setLastThumbUri(t.uri); })
      .catch(() => {});
    return () => { alive = false; };
  }, [lastMedia]);
  // Remember the last shot across app restarts so the thumbnail is never empty after reopening.
  const setLastMedia = useCallback((m: LastMedia | null) => {
    setLastMediaState(m);
    if (m) AsyncStorage.setItem(LAST_MEDIA_KEY, JSON.stringify(m)).catch(() => {});
    else AsyncStorage.removeItem(LAST_MEDIA_KEY).catch(() => {});
  }, []);
  // The corner thumbnail always mirrors the newest item that still exists in the phone's gallery
  // (deleted there or in the app → it moves to the next one, or disappears).
  const refreshLastMedia = useCallback(() => {
    CameraAPI.listCapturedMedia().then(all => {
      if (all.length > 0) setLastMediaState(prev => (prev?.uri === all[0].uri ? prev : {uri: all[0].uri, isVideo: all[0].isVideo}));
      else { setLastMediaState(null); AsyncStorage.removeItem(LAST_MEDIA_KEY).catch(() => {}); }
    }).catch(() => {});
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => { if (st === 'active') refreshLastMedia(); });
    return () => sub.remove();
  }, [refreshLastMedia]);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // The phone's gallery is the source of truth: newest existing item, or nothing.
        const all = await CameraAPI.listCapturedMedia();
        if (!alive) return;
        if (all.length > 0) setLastMediaState({uri: all[0].uri, isVideo: all[0].isVideo});
        else { setLastMediaState(null); AsyncStorage.removeItem(LAST_MEDIA_KEY).catch(() => {}); }
      } catch {}
    })();
    return () => { alive = false; };
  }, []);
  const thumbScale = useRef(new Animated.Value(1)).current;
  const popThumbnail = useCallback(() => {
    thumbScale.setValue(0.6);
    Animated.spring(thumbScale, {toValue: 1, friction: 5, tension: 120, useNativeDriver: true}).start();
  }, [thumbScale]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const [photoFlash, setPhotoFlash] = useState(false);

  // Derive Hardware-Adaptive Profiles dynamically based on camera characteristics
  const hardwareQualityProfiles = useMemo<QualityProfile[]>(() => {
    if (!capabilities) return DEFAULT_QUALITY_PROFILES;
    const currentCam = capabilities.cameras.find(c => c.id === selectedCamera) ?? capabilities.cameras[0];
    const formats = currentCam?.formats || [];
    if (formats.length === 0) return DEFAULT_QUALITY_PROFILES;

    const list: QualityProfile[] = [];

    // Highest frame rate we can really RECORD at exactly w×h: the recorder must offer the size, and the
    // encoder must accept it at that rate (8K is often HEVC-only, 24/30 fps). 0 = not recordable.
    const recFps = (w: number, h: number) => formats
      .filter(f => f.width === w && f.height === h && f.recordable !== false)
      .reduce((m, f) => {
        const enc = f.hevcMaxFps === undefined && f.h264MaxFps === undefined
          ? f.maxFps
          : Math.max(f.hevcMaxFps ?? 0, f.h264MaxFps ?? 0);
        return Math.max(m, Math.min(f.maxFps, enc));
      }, 0);

    // 8K UHD: only when 7680×4320 itself is recordable (big photo-only sensor sizes do not count).
    const maxFps8K = recFps(7680, 4320);
    const has8K = maxFps8K >= 24;
    if (has8K) {
      if (maxFps8K >= 30) {
        list.push({label: '8K 30', width: 7680, height: 4320, fps: 30, desc: 'Ultra Cinema 8K 30fps Master (100 Mbps)', bitrate: 100_000_000});
      }
      list.push({label: '8K 24', width: 7680, height: 4320, fps: 24, desc: 'Ultra Cinema 8K 24fps Film Native (85 Mbps)', bitrate: 85_000_000});
    }

    // Check for DCI 4K Cinema Scope (4096x2160)
    const hasDCI4K = recFps(4096, 2160) >= 24;
    if (hasDCI4K) {
      list.push({label: 'DCI 4K 24', width: 4096, height: 2160, fps: 24, desc: 'DCI 4K 24fps Cinema Scope Native (55 Mbps)', bitrate: 55_000_000});
    }

    // Check for 4K Ultra HD (3840x2160)
    const maxFps4K = recFps(3840, 2160);
    const has4K = maxFps4K >= 24;
    if (has4K) {
      if (maxFps4K >= 120) {
        list.push({label: '4K 120', width: 3840, height: 2160, fps: 120, desc: 'Ultra HD 120fps Cinema HFR (85 Mbps)', bitrate: 85_000_000});
      }
      if (maxFps4K >= 60) {
        list.push({label: '4K 60', width: 3840, height: 2160, fps: 60, desc: 'Ultra HD 60fps Cinema Master (60 Mbps)', bitrate: 60_000_000});
      }
      if (maxFps4K >= 30) list.push({label: '4K 30', width: 3840, height: 2160, fps: 30, desc: 'Ultra HD 30fps Cinema 4K (45 Mbps)', bitrate: 45_000_000});
      list.push({label: '4K 24', width: 3840, height: 2160, fps: 24, desc: 'Ultra HD 24fps Film Native (40 Mbps)', bitrate: 40_000_000});
    }

    // Check for 1080p Full HD (1920x1080)
    const maxFps1080p = recFps(1920, 1080);
    const has1080p = maxFps1080p >= 24;
    if (has1080p) {
      if (maxFps1080p >= 240) {
        list.push({label: '1080p 240', width: 1920, height: 1080, fps: 240, desc: 'Full HD 240fps Super Slow-Mo (50 Mbps)', bitrate: 50_000_000});
      }
      if (maxFps1080p >= 120) {
        list.push({label: '1080p 120', width: 1920, height: 1080, fps: 120, desc: 'Full HD 120fps HFR Slow-Mo (40 Mbps)', bitrate: 40_000_000});
      }
      if (maxFps1080p >= 60) {
        list.push({label: '1080p 60', width: 1920, height: 1080, fps: 60, desc: 'Full HD 60fps Ultra Smooth (25 Mbps)', bitrate: 25_000_000});
      }
      list.push({label: '1080p 30', width: 1920, height: 1080, fps: 30, desc: 'Full HD 30fps Standard (18 Mbps)', bitrate: 18_000_000});
      list.push({label: '1080p 24', width: 1920, height: 1080, fps: 24, desc: 'Full HD 24fps Cinema Cadence (15 Mbps)', bitrate: 15_000_000});
    }

    // Check for 720p HD (1280x720)
    const maxFps720p = Math.max(recFps(1280, 720), 30);
    const has720p = recFps(1280, 720) >= 24;
    if (has720p || list.length === 0) {
      if (maxFps720p >= 240) {
        list.push({label: '720p 240', width: 1280, height: 720, fps: 240, desc: 'HD 240fps Action Slow-Mo (25 Mbps)', bitrate: 25_000_000});
      }
      if (maxFps720p >= 120) {
        list.push({label: '720p 120', width: 1280, height: 720, fps: 120, desc: 'HD 120fps Fast Action (16 Mbps)', bitrate: 16_000_000});
      }
      if (maxFps720p >= 60) {
        list.push({label: '720p 60', width: 1280, height: 720, fps: 60, desc: 'HD 60fps Smooth (12 Mbps)', bitrate: 12_000_000});
      }
      list.push({label: '720p 30', width: 1280, height: 720, fps: 30, desc: 'HD 720p Lightweight (8 Mbps)', bitrate: 8_000_000});
    }
    return list;
  }, [capabilities, selectedCamera]);

  const [selectedQuality, setSelectedQuality] = useState<QualityProfile>(DEFAULT_QUALITY_PROFILES[0]);

  // Update selected quality to the highest hardware profile when capabilities load
  useEffect(() => {
    if (hardwareQualityProfiles.length > 0) {
      // Default to a standard-speed profile: 120/240 fps need a high-speed session the normal
      // recorder can't open, and made preview + recording stutter on most phones.
      const preferred = ['4K 30', '1080p 30', '720p 30'];
      const pick = preferred.map(l => hardwareQualityProfiles.find(p => p.label === l)).find(Boolean);
      setSelectedQuality(pick ?? hardwareQualityProfiles[hardwareQualityProfiles.length - 1]);
    }
  }, [hardwareQualityProfiles]);

  useEffect(() => {
    Animated.timing(liveFade, {toValue: cameraLive ? 0 : 1, duration: cameraLive ? 320 : 0, useNativeDriver: true}).start();
  }, [cameraLive, liveFade]);
  // Never let the cover hide an error: reveal after 4 s even if no frame stats arrived.
  useEffect(() => {
    if (cameraLive) return;
    const t = setTimeout(() => setCameraLive(true), 4000);
    return () => clearTimeout(t);
  }, [cameraLive]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => { if (st !== 'active') setCameraLive(false); });
    return () => sub.remove();
  }, []);
  // Motion-sharp exposure is a video tool; photo keeps normal auto exposure.
  // Re-sent whenever the camera (re)comes live: a call made before the preview view exists is rejected.
  useEffect(() => {
    if (!cameraLive) return;
    const send = () => (CameraAPI.setManualControls as any)({
      motionSharp: motionSharp && captureMode === 'video',
      motionSharpFps: selectedQuality.fps,
    });
    send().catch(() => { setTimeout(() => send().catch(() => {}), 600); });
  }, [motionSharp, captureMode, selectedQuality.fps, cameraLive]);

  /**
   * After every saved photo or clip: remember its LOG curve, frame ratio and slate, and add it to the
   * shot list as the active shot's next take. Reads refs only, so it is safe from native events.
   * Returns the slate ("SC 1 · SH 2 · TK 3") when it was a take.
   */
  const noteCapture = (m: {uri?: string; galleryUri?: string; isVideo: boolean; durationMs?: number}, logId: string | null): string | null => {
    const key = m.galleryUri ?? m.uri;
    if (!key) return null;
    const rec = recordTake(shotListRef.current, {uri: key, isVideo: m.isVideo, at: Date.now(), durationMs: m.durationMs});
    if (rec) setShotList(rec.list);
    const info = {
      log: logId ?? undefined,
      ratio: frameRatioRef.current ?? undefined,
      slate: rec ? {scene: rec.shot.scene, shot: rec.shot.shot, take: rec.take.n} : undefined,
    };
    // Under both names: the gallery copy (gallery, studio library) and the app's own file (last-shot thumbnail).
    rememberCapture(key, info);
    if (m.uri && m.uri !== key) rememberCapture(m.uri, info);
    return rec ? `SC ${rec.shot.scene} · SH ${rec.shot.shot} · TK ${rec.take.n}` : null;
  };

  // Screen turned off / app left while recording: native finished the clip — reflect that here.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('CineCameraRecordingInterrupted', (e: {saved: boolean; uri?: string; galleryUri?: string; durationMs?: number}) => {
      setRecording(false);
      setBusy(false);
      if (e.saved && e.uri) {
        setLastMedia({uri: e.uri, galleryUri: e.galleryUri, isVideo: true, durationMs: e.durationMs});
        const slate = noteCapture({uri: e.uri, galleryUri: e.galleryUri, isVideo: true, durationMs: e.durationMs},
          logActiveRef.current ? logProfileRef.current : null);
        showToast(slate ? `${slate} saved when the screen turned off` : 'Recording saved when the screen turned off');
      } else {
        showToast('Recording stopped when the screen turned off');
      }
    });
    return () => sub.remove();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Audio level meter while recording. Driven through Animated values so it never re-renders the screen.
  const audioLevel = useRef(new Animated.Value(0)).current;
  const audioClip = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!recording) { audioLevel.setValue(0); audioClip.setValue(0); return; }
    const sub = subscribeAudioMeter(d => {
      const v = Math.max(0, Math.min(1, ((d.dbfs ?? -100) + 60) / 60));
      audioLevel.setValue(v);
      audioClip.setValue(d.clipping ? 1 : 0);
    });
    return () => sub.remove();
  }, [recording, audioLevel, audioClip]);

  // REC indicator blink (native-driven)
  const recBlink = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!recording) { recBlink.setValue(1); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(recBlink, {toValue: 0.2, duration: 600, useNativeDriver: true}),
      Animated.timing(recBlink, {toValue: 1, duration: 600, useNativeDriver: true}),
    ]));
    loop.start();
    return () => loop.stop();
  }, [recording, recBlink]);

  // Recording Timer
  useEffect(() => {
    let interval: any = null;
    if (recording) {
      setRecordingSeconds(0);
      interval = setInterval(() => {
        setRecordingSeconds(s => s + 1);
      }, 1000);
    } else {
      setRecordingSeconds(0);
    }
    return () => { if (interval) clearInterval(interval); };
  }, [recording]);

  // Clear any pending self-timer on unmount
  useEffect(() => () => {
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
  }, []);

  // Telemetry Listener
  useEffect(() => {
    let last = 0;
    const sub = subscribeCameraTelemetry(data => {
      setCameraLive(true);
      const now = Date.now();
      if (now - last < SENSOR_UI_INTERVAL_MS) return;
      last = now;
      if (selectedCamera && data.cameraId !== selectedCamera) return;
      // Only re-render the (large) camera screen when a value the HUD shows has changed.
      setTelemetry(prev => (prev
        && prev.iso === data.iso
        && prev.aeState === data.aeState
        && Math.round((prev.exposureMs ?? 0) * 100) === Math.round((data.exposureMs ?? 0) * 100)
        && Math.round((prev.focusDistanceDiopters ?? 0) * 10) === Math.round((data.focusDistanceDiopters ?? 0) * 10)
      ) ? prev : data);
    });
    return () => sub.remove();
  }, [selectedCamera]);

  // Frame Analysis (Histogram & Assists) Listener
  useEffect(() => {
    if (!histogramActive && !zebrasActive && !peakingActive && !falseColorActive) {
      setFrameAnalysis(null);
      return;
    }
    let last = 0;
    const sub = subscribeFrameAnalysis(data => {
      const now = Date.now();
      if (now - last < SENSOR_UI_INTERVAL_MS) return;
      last = now;
      if (!selectedCamera || data.cameraId === selectedCamera) setFrameAnalysis(data);
    });
    return () => sub.remove();
  }, [selectedCamera, histogramActive, zebrasActive, peakingActive, falseColorActive]);

  // Virtual Horizon & Device Orientation Updates
  useEffect(() => {
    let isSubscribed = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const startUpdates = () => {
      CameraAPI.startHorizonUpdates().catch(() => {
        if (isSubscribed) {
          retryTimer = setTimeout(startUpdates, 500);
        }
      });
    };

    startUpdates();

    let lastStateTime = 0;
    const sub = subscribeHorizon((reading: HorizonReading) => {
      const roll = typeof reading.rollDegrees === 'number' && !isNaN(reading.rollDegrees) ? reading.rollDegrees : 0;
      const pitch = typeof reading.pitchDegrees === 'number' && !isNaN(reading.pitchDegrees) ? reading.pitchDegrees : 0;

      // Update Native Animated Values: 60 FPS silky smooth horizon line with ZERO React re-renders!
      horizonRollAnim.setValue(roll);
      horizonPitchAnim.setValue(Math.max(-8, Math.min(8, pitch * 0.3)));

      const now = Date.now();
      // Throttle React state update for text badge to 5 FPS (200ms) to keep JS thread 100% responsive
      if (now - lastStateTime >= 200) {
        lastStateTime = now;
        const shown = Math.round(roll * 10) / 10;
        setHorizonRoll(prev => (prev === shown ? prev : shown));
      }
      if (typeof reading.uiRotationDegrees === 'number') {
        const nextRot = reading.uiRotationDegrees;
        setDeviceUiRotation(prev => prev === nextRot ? prev : nextRot);
      }
    });

    return () => {
      isSubscribed = false;
      if (retryTimer) clearTimeout(retryTimer);
      sub.remove();
      CameraAPI.stopHorizonUpdates().catch(() => {});
    };
  }, []);

  // Initialise Camera Hardware
  useEffect(() => {
    let isMounted = true;
    const init = async () => {
      try {
        if (Platform.OS === 'android') {
          await PermissionsAndroid.requestMultiple([
            PermissionsAndroid.PERMISSIONS.CAMERA,
            PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          ]);
        }
        const caps = await CameraAPI.getCapabilities();
        if (!isMounted) return;
        setCapabilities(caps);
        const back = caps.cameras.find(c => c.facing === 'back');
        const initial = back ?? caps.cameras[0];
        setSelectedCamera(initial?.id);
      } catch (e: any) {
        console.error('Camera init error:', e);
      }
    };
    init();
    return () => { isMounted = false; };
  }, []);

  // Filter List by Category
  const displayedFilters = useMemo(() => {
    if (selectedCategory === 'All') return CAPCUT_FILTER_PRESETS;
    return CAPCUT_FILTER_PRESETS.filter(f => f.category === selectedCategory || f.id === 'original');
  }, [selectedCategory]);

  // Toast Display
  const showToast = (msg: string) => {
    const seq = ++toastSeqRef.current;
    toastOpacity.stopAnimation();
    toastOpacity.setValue(0);
    setToastMessage(msg);
    Animated.sequence([
      Animated.timing(toastOpacity, {toValue: 1, duration: 160, useNativeDriver: true}),
      Animated.delay(2200),
      Animated.timing(toastOpacity, {toValue: 0, duration: 250, useNativeDriver: true}),
    ]).start(({finished}) => {
      if (finished && seq === toastSeqRef.current) setToastMessage(null);
    });
  };

  // Sync Manual Controls to Hardware
  const syncManualControls = async (overrides: {
    filter?: FilterPreset;
    iso?: number | null;
    shutterMs?: number | null;
    wb?: number | null;
    focus?: number | null;
    ev?: number;
    flash?: FlashMode;
    aeLock?: boolean;
    log?: boolean;
    logProfile?: string;
  } = {}) => {
    const f = overrides.filter ?? activeFilter;
    const i = overrides.iso !== undefined ? overrides.iso : manualIso;
    const s = overrides.shutterMs !== undefined ? overrides.shutterMs : manualShutterMs;
    const w = overrides.wb !== undefined ? overrides.wb : manualWbKelvin;
    const foc = overrides.focus !== undefined ? overrides.focus : manualFocus;
    const exp = overrides.ev !== undefined ? overrides.ev : exposureComp;
    const fl = overrides.flash !== undefined ? overrides.flash : flashMode;
    const lock = overrides.aeLock !== undefined ? overrides.aeLock : aeLocked;
    const isLog = overrides.log !== undefined ? overrides.log : logActive;
    const profile = overrides.logProfile ?? selectedLogProfile.nativeParams.logProfile;

    // LOG owns the tone curve; otherwise the filter grade is compiled to ISP curves (AWB keeps running).
    const toneCurve = isLog || isNeutralFilter(f) || Object.keys(f.grade).length === 0 ? null : getToneCurves(f);

    try {
      // Native treats negative / zero values as "back to auto", so always send explicit values.
      await (CameraAPI.setManualControls as any)({
        // Every control sync also carries the motion-sharp state, so it can never be lost.
        motionSharp: motionSharp && captureMode === 'video',
        motionSharpFps: selectedQuality.fps,
        cameraId: selectedCamera,
        iso: i ?? 0,
        shutterMs: s ?? 0,
        focus: foc ?? -1,
        whiteBalanceKelvin: w ?? 0,
        filterEffect: isLog ? 'none' : f.nativeParams.filterEffect,
        toneCurve,
        exposureComp: exp ?? 0,
        flashMode: fl,
        aeLocked: lock,
        logProfile: isLog ? profile : 'off',
      });
    } catch (e) {
      console.warn('Sync manual controls error:', e);
    }
  };

  // Flash Toggle Cycle: off -> auto -> on -> torch
  const cycleFlash = async () => {
    // Video can only use a continuous light; photo cycles the full still-flash set.
    const next: FlashMode = captureMode === 'video'
      ? (flashMode === 'off' ? 'torch' : 'off')
      : flashMode === 'off' ? 'auto' : flashMode === 'auto' ? 'on' : flashMode === 'on' ? 'torch' : 'off';
    setFlashMode(next);
    await syncManualControls({flash: next});
    showToast(next === 'off' ? 'Flash off' : next === 'torch' ? 'Torch on' : `Flash ${next}`);
  };

  // Grid quick-cycle
  const cycleGrid = () => {
    const nextIdx = (GRID_OPTIONS.findIndex(g => g.type === gridType) + 1) % GRID_OPTIONS.length;
    setGridType(GRID_OPTIONS[nextIdx].type);
    showToast(`Grid: ${GRID_OPTIONS[nextIdx].label}`);
  };

  // HDR Toggle
  const toggleHdr = () => {
    const next = !hdrActive;
    setHdrActive(next);
    showToast(next ? 'HDR on' : 'HDR off');
  };

  // LOG Profile Toggle
  const toggleLog = async () => {
    const next = !logActive;
    // LOG is an ISP tone curve; without curve support it would silently record standard Rec.709.
    if (next && !toneCurveSupported) {
      showToast('LOG isn’t supported by this camera');
      return;
    }
    setLogActive(next);
    await syncManualControls({log: next});
    showToast(next ? `${selectedLogProfile.name} · grey ${selectedLogProfile.middleGreyPercent}%` : 'LOG off · Rec.709');
  };

  const cycleLogProfile = async () => {
    const idx = (CINEMA_LOG_PROFILES.findIndex(p => p.id === selectedLogProfile.id) + 1) % CINEMA_LOG_PROFILES.length;
    const nextProfile = CINEMA_LOG_PROFILES[idx];
    setSelectedLogProfile(nextProfile);
    if (!toneCurveSupported) {
      showToast('LOG isn’t supported by this camera');
      return;
    }
    setLogActive(true);
    await syncManualControls({log: true, logProfile: nextProfile.nativeParams.logProfile});
    showToast(`${nextProfile.name} · grey ${nextProfile.middleGreyPercent}%`);
  };

  // AE Lock Toggle
  const toggleAeLock = async () => {
    const next = !aeLocked;
    setAeLocked(next);
    await syncManualControls({aeLock: next});
    showToast(next ? 'Exposure locked' : 'Exposure auto');
  };

  // AF / MF Toggle
  const toggleFocusMode = async () => {
    if (focusMode === 'af') {
      setFocusMode('mf');
      setManualFocus(0.5);
      await syncManualControls({focus: 0.5});
      setActiveTelemetryParam('focus');
      showToast('Manual focus');
    } else {
      setFocusMode('af');
      setManualFocus(null);
      await syncManualControls({focus: null});
      if (activeTelemetryParam === 'focus') setActiveTelemetryParam(null);
      showToast('Continuous autofocus');
    }
  };

  // Zoom Quick Switch / Pinch Zoom: Works during preview & recording
  // minZoom: use hardware wide-angle limit when available (CONTROL_ZOOM_RATIO_RANGE lower < 1 on API 30+)
  const currentCamera = useMemo(
    () => capabilities?.cameras.find(c => c.id === selectedCamera) ?? capabilities?.cameras[0],
    [capabilities, selectedCamera],
  );
  // Looks render inside the Android ISP (tone curves + colour effects). iOS has no in-camera path yet.
  const toneCurveSupported = Platform.OS === 'android' && currentCamera?.supportsToneCurve !== false;
  const supportedEffects = currentCamera?.supportedEffects;
  const isLookUsable = useCallback((f: FilterPreset) => {
    if (isNeutralFilter(f)) return true;
    if (Platform.OS !== 'android') return false;
    if (f.nativeParams.filterEffect !== 'none') return true; // colour-matrix B&W / sepia (native fallback to ISP effect)
    return toneCurveSupported;
  }, [supportedEffects, toneCurveSupported]);
  const minZoom = currentCamera?.minZoomFactor ?? 1;
  const maxZoom = Math.min(10, Math.max(1, currentCamera?.maxZoomFactor ?? 8));
  const zoomSteps = useMemo(() => {
    const steps: number[] = [];
    if (minZoom <= 0.6) steps.push(0.5);
    steps.push(1);
    if (maxZoom >= 2) steps.push(2);
    if (maxZoom >= 3) steps.push(3);
    if (maxZoom >= 5) steps.push(5);
    return steps.reverse();
  }, [minZoom, maxZoom]);

  // A camera switch restarts the native session at 1x; mirror that in the UI.
  useEffect(() => {
    zoomFactorRef.current = 1;
    setZoomFactor(1);
    setFocusBox(null);
  }, [selectedCamera]);

  const selectZoom = useCallback(async (factor: number) => {
    const clamped = Math.max(minZoom, Math.min(maxZoom, Math.round(factor * 10) / 10));
    zoomFactorRef.current = clamped;
    const flush = () => {
      lastZoomCallRef.current = Date.now();
      zoomTrailingRef.current = null;
      const value = zoomFactorRef.current;
      setZoomFactor(value);
      CameraAPI.setZoom(value, 70).catch(() => {});
    };
    // Leading + trailing throttle (~30 fps): smooth while pinching, and the final value always lands.
    if (Date.now() - lastZoomCallRef.current > 33) {
      if (zoomTrailingRef.current) { clearTimeout(zoomTrailingRef.current); zoomTrailingRef.current = null; }
      flush();
    } else if (!zoomTrailingRef.current) {
      zoomTrailingRef.current = setTimeout(flush, 34);
    }
  }, [minZoom, maxZoom]);

  // Lens-button zoom: a native ease-out glide (like a cinema zoom), not a jump.
  const glideZoom = useCallback((factor: number) => {
    const clamped = Math.max(minZoom, Math.min(maxZoom, factor));
    if (zoomTrailingRef.current) { clearTimeout(zoomTrailingRef.current); zoomTrailingRef.current = null; }
    zoomFactorRef.current = clamped;
    setZoomFactor(clamped);
    CameraAPI.setZoom(clamped, 320).catch(() => {});
  }, [minZoom, maxZoom]);

  // Multi-Touch Pinch & Tap-to-Focus PanResponder
  const viewfinderPanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_evt, gestureState) => {
      return gestureState.numberActiveTouches >= 2 || Math.hypot(gestureState.dx, gestureState.dy) > 6;
    },
    onPanResponderGrant: (evt) => {
      const touches = evt.nativeEvent.touches;
      if (touches && touches.length >= 2) {
        isPinchingRef.current = true;
        const dx = touches[0].pageX - touches[1].pageX;
        const dy = touches[0].pageY - touches[1].pageY;
        pinchStartDistRef.current = Math.hypot(dx, dy);
        pinchStartZoomRef.current = zoomFactorRef.current;
      } else {
        isPinchingRef.current = false;
        pinchStartDistRef.current = null;
        touchStartPosRef.current = {x: evt.nativeEvent.pageX, y: evt.nativeEvent.pageY};
        touchStartTimeRef.current = Date.now();
      }
    },
    onPanResponderMove: (evt) => {
      const touches = evt.nativeEvent.touches;
      if (touches && touches.length >= 2) {
        isPinchingRef.current = true;
        const dx = touches[0].pageX - touches[1].pageX;
        const dy = touches[0].pageY - touches[1].pageY;
        const currentDist = Math.hypot(dx, dy);
        // If second finger touched after grant, establish starting distance on first 2-touch frame
        if (!pinchStartDistRef.current || pinchStartDistRef.current <= 10) {
          pinchStartDistRef.current = currentDist;
          pinchStartZoomRef.current = zoomFactorRef.current;
          return;
        }
        const scale = currentDist / pinchStartDistRef.current;
        const targetZoom = Math.max(minZoom, Math.min(10.0, Math.round(pinchStartZoomRef.current * scale * 10) / 10));
        if (Math.abs(targetZoom - zoomFactorRef.current) >= 0.05) {
          selectZoom(targetZoom);
          showDynamicZoom(targetZoom);
        }
      }
    },
    onPanResponderRelease: (evt, gestureState) => {
      if (isPinchingRef.current) {
        isPinchingRef.current = false;
        pinchStartDistRef.current = null;
        return;
      }
      pinchStartDistRef.current = null;
      const elapsed = Date.now() - touchStartTimeRef.current;
      const moved = Math.hypot(gestureState.dx, gestureState.dy);
      if (elapsed < 350 && moved < 16) {
        const {pageX, pageY} = evt.nativeEvent;
        const localX = pageX - vfOriginRef.current.x;
        const localY = pageY - vfOriginRef.current.y;
        const now = Date.now();
        // Double-tap resets focus & resets zoom to 1.0x
        if (now - lastTouchTimeRef.current < 320) {
          lastTouchTimeRef.current = 0;
          selectZoom(1.0);
          showDynamicZoom(1.0);
          CameraAPI.resetFocus().catch(() => {});
          setFocusBox(null);
          showToast('Focus & zoom reset');
          return;
        }
        lastTouchTimeRef.current = now;

        // Single tap to focus:
        setFocusBox({x: localX, y: localY});
        focusBoxAnim.stopAnimation();
        focusBoxAnim.setValue(1.4);
        Animated.spring(focusBoxAnim, {
          toValue: 1.0,
          friction: 6,
          tension: 45,
          useNativeDriver: true,
        }).start();

        if (vfSize.w > 0 && vfSize.h > 0) {
          const normX = Math.max(0, Math.min(1, localX / vfSize.w));
          const normY = Math.max(0, Math.min(1, localY / vfSize.h));
          // Tap = autofocus on that spot (also ends MF / a rack-focus pull).
          setFocusMode('af');
          setManualFocus(null);
          CameraAPI.triggerTapToFocus(normX, normY).catch(() => {});
        }
      }
    },
  }), [vfSize, selectZoom, showDynamicZoom, minZoom]);

  // Filter Selection
  const handleSelectFilter = async (filter: FilterPreset) => {
    // Tapping the active look again returns to the untouched camera image.
    const next = filter.id === activeFilter.id && !isNeutralFilter(filter) ? CAPCUT_FILTER_PRESETS[0] : filter;
    setActiveFilter(next);
    await syncManualControls({filter: next});
  };

  // Telemetry Tap to Open Quick Slider
  const handleTelemetryTap = (param: TelemetryParam) => {
    setActiveTelemetryParam(cur => cur === param ? null : param);
  };

  // Camera Facing Switch
  const toggleCameraFacing = () => {
    if (!capabilities || recording || busy) return;
    const current = capabilities.cameras.find(c => c.id === selectedCamera);
    const targetFacing = current?.facing === 'front' ? 'back' : 'front';
    const next = capabilities.cameras.find(c => c.facing === targetFacing) ?? capabilities.cameras[0];
    if (next && next.id !== selectedCamera) {
      setSelectedCamera(next.id);
    }
  };

  // Shutter Press (Fast Photo Capture or Video Recording)
  const executeShutter = async () => {
    if (busy) return;
    setBusy(true);

    if (captureMode === 'photo') {
      try {
        setPhotoFlash(true);
        setTimeout(() => setPhotoFlash(false), 100);

        const result = await CameraAPI.capturePhoto({saveToGallery: true});
        // Prefer the local file for the thumbnail (instant decode); the gallery copy is for the system library.
        setLastMedia({uri: result.uri ?? result.galleryUri ?? '', galleryUri: result.galleryUri, isVideo: false});
        const slate = noteCapture({uri: result.uri, galleryUri: result.galleryUri, isVideo: false}, logActive ? selectedLogProfile.id : null);
        appliedLutRef.current = selectedLut;
        popThumbnail();
        if (result.galleryError) showToast('Saved to app storage (gallery unavailable)');
        else if (slate) showToast(`${slate} saved`);
      } catch (e: any) {
        showToast(`Capture failed: ${e?.message ?? 'Error taking photo'}`);
      } finally {
        setBusy(false);
      }
    } else {
      // VIDEO or PRO MODE RECORDING
      if (recording) {
        try {
          const result = await CameraAPI.stopRecording();
          const recDurationMs = result.durationMs ?? recordingSeconds * 1000;
          setRecording(false);
          setLastMedia({uri: result.uri ?? result.galleryUri ?? '', galleryUri: result.galleryUri, isVideo: true, durationMs: recDurationMs});
          const slate = noteCapture({uri: result.uri, galleryUri: result.galleryUri, isVideo: true, durationMs: recDurationMs},
            logActive ? selectedLogProfile.id : null);
          appliedLutRef.current = selectedLut;
          popThumbnail();
          showToast(`${slate ?? 'Saved'} · ${formatTimer(Math.round(recDurationMs / 1000))}`);
        } catch (e: any) {
          showToast(`Stop failed: ${e?.message ?? 'Error saving'}`);
          setRecording(false);
        } finally {
          setBusy(false);
        }
      } else {
        try {
          // Use maximum hardware bitrate & HEVC codec for highest possible cinema quality
          await CameraAPI.startRecording({
            cameraId: selectedCamera,
            fps: selectedQuality.fps,
            width: selectedQuality.width,
            height: selectedQuality.height,
            bitrate: selectedQuality.bitrate,
            audioEnabled: true,
            audioBitrate: 320_000,
            audioSampleRate: 48_000,
            codec: 'HEVC',
            hdr: hdrActive && Platform.OS !== 'android',
            filterEffect: logActive ? 'none' : activeFilter.nativeParams.filterEffect,
            exposureComp,
            logProfile: logActive ? selectedLogProfile.nativeParams.logProfile : 'off',
          });
          setRecording(true);
        } catch (e: any) {
          showToast(`Recording failed: ${e?.message ?? 'Camera error'}`);
        } finally {
          setBusy(false);
        }
      }
    }
  };

  // Shutter Trigger with Countdown Timer Support
  const handleShutterTrigger = () => {
    if (recording) {
      executeShutter();
      return;
    }
    if (countdownTimerRef.current) {
      // Second tap during countdown cancels it
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
      setCountdown(null);
      return;
    }
    if (timerSetting > 0) {
      let count = timerSetting;
      setCountdown(count);
      countdownTimerRef.current = setInterval(() => {
        count -= 1;
        if (count <= 0) {
          if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
          setCountdown(null);
          executeShutter();
        } else {
          setCountdown(count);
        }
      }, 1000);
    } else {
      executeShutter();
    }
  };

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Mini RGB / Luminance Histogram Bars (memoised: only rebuilt when analysis data changes)
  // Luma histogram from real sensor analysis: bins pooled to 32 columns and normalised to the peak.
  // Clipped ends are flagged red so over/under-exposure is visible at a glance. No data → no fake graph.
  const histogramBars = useMemo(() => {
    const hist = frameAnalysis?.histogram;
    if (!hist || hist.length === 0) return null;
    const count = Math.min(32, hist.length);
    const per = hist.length / count;
    const pooled: number[] = [];
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let j = Math.floor(i * per); j < Math.floor((i + 1) * per); j++) sum += hist[j] ?? 0;
      pooled.push(sum);
    }
    const peak = Math.max(1, ...pooled);
    return pooled.map((v, i) => {
      const clipped = (i === 0 || i === count - 1) && v / peak > 0.35;
      return (
        <View
          key={`bar-${i}`}
          style={[
            styles.histBar,
            {height: `${Math.max(3, Math.sqrt(v / peak) * 100)}%`},
            clipped && styles.histBarClipped,
          ]}
        />
      );
    });
  }, [frameAnalysis]);

  // Render Composition Grid based on gridType
  const renderCompositionGrid = () => {
    if (gridType === 'off') return null;

    if (gridType === 'thirds') {
      return (
        <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <View style={[styles.gridLineH, {top: '33.33%'}]} />
          <View style={[styles.gridLineH, {top: '66.66%'}]} />
          <View style={[styles.gridLineV, {left: '33.33%'}]} />
          <View style={[styles.gridLineV, {left: '66.66%'}]} />
        </View>
      );
    }

    if (gridType === 'phi') {
      return (
        <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <View style={[styles.gridLineH, {top: '38.2%'}]} />
          <View style={[styles.gridLineH, {top: '61.8%'}]} />
          <View style={[styles.gridLineV, {left: '38.2%'}]} />
          <View style={[styles.gridLineV, {left: '61.8%'}]} />
        </View>
      );
    }

    if (gridType === 'spiral') {
      return (
        <View pointerEvents="none" style={styles.spiralContainer}>
          {/* Fibonacci Golden Spiral Geometry */}
          <View style={styles.spiralBoxOuter}>
            <View style={styles.spiralArc1} />
            <View style={styles.spiralBoxInner1}>
              <View style={styles.spiralArc2} />
              <View style={styles.spiralBoxInner2}>
                <View style={styles.spiralArc3} />
                <View style={styles.spiralBoxInner3}>
                  <View style={styles.spiralArc4} />
                </View>
              </View>
            </View>
          </View>
        </View>
      );
    }

    if (gridType === 'crosshair') {
      return (
        <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <View style={[styles.gridLineH, {top: '50%'}]} />
          <View style={[styles.gridLineV, {left: '50%'}]} />
          <View style={styles.crosshairCenterRing} />
        </View>
      );
    }

    if (gridType === 'diagonal') {
      return (
        <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <View style={[styles.diagonalLine, {transform: [{rotate: '45deg'}]}]} />
          <View style={[styles.diagonalLine, {transform: [{rotate: '-45deg'}]}]} />
          <View style={[styles.gridLineH, {top: '50%'}]} />
          <View style={[styles.gridLineV, {left: '50%'}]} />
        </View>
      );
    }

    if (gridType === 'cinema239') {
      return (
        <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <View style={[styles.letterboxBar, {top: 0, height: '14%'}]} />
          <View style={[styles.letterboxBar, {bottom: 0, height: '14%'}]} />
          <View style={[styles.gridLineH, {top: '14%', backgroundColor: '#F4B400'}]} />
          <View style={[styles.gridLineH, {bottom: '14%', backgroundColor: '#F4B400'}]} />
        </View>
      );
    }

    if (gridType === 'square') {
      return (
        <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <View style={[styles.letterboxBar, {top: 0, height: '22%'}]} />
          <View style={[styles.letterboxBar, {bottom: 0, height: '22%'}]} />
          <View style={[styles.gridLineH, {top: '22%', backgroundColor: '#FFFFFF'}]} />
          <View style={[styles.gridLineH, {bottom: '22%', backgroundColor: '#FFFFFF'}]} />
        </View>
      );
    }

    return null;
  };

  const topInset = Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 0, 32) : 12;
  const bottomInset = Platform.OS === 'android' ? 10 : 4;
  const modalListMax = Math.max(160, Math.min(460, Math.round(height * 0.55)));

  const handleResetAllDefaults = async () => {
    setManualIso(null);
    setManualShutterMs(null);
    setManualWbKelvin(null);
    setManualFocus(null);
    setExposureComp(0);
    setZoomFactor(1);
    zoomFactorRef.current = 1;
    try { await CameraAPI.setZoom(1); } catch {}
    try { await CameraAPI.resetFocus(); } catch {}
    setFocusBox(null);
    setAeLocked(false);
    setFlashMode('off');
    setLogActive(false);
    setSelectedLogProfile(CINEMA_LOG_PROFILES[0]);
    setActiveFilter(CAPCUT_FILTER_PRESETS[0]);
    setSelectedLut(CINEMA_LUT_PRESETS[0]);
    appliedLutRef.current = CINEMA_LUT_PRESETS[0];
    setGridType('thirds');
    setLevelActive(true);
    setHistogramActive(true);
    setZebrasActive(false);
    setPeakingActive(false);
    setFalseColorActive(false);
    setTimerSetting(0);
    await syncManualControls({
      filter: CAPCUT_FILTER_PRESETS[0],
      iso: null,
      shutterMs: null,
      wb: null,
      focus: null,
      ev: 0,
      flash: 'off',
      aeLock: false,
      log: false,
      logProfile: 'off',
    });
    setSettingsModalOpen(false);
    showToast('All settings reset');
  };

  // ── Round HUD button: square footprint, so it rotates with the device without clipping ──
  const renderRoundButton = (
    label: string,
    onPress: () => void,
    opts: {active?: boolean; onLongPress?: () => void; a11y?: string; dot?: string; disabled?: boolean; icon?: IconName; color?: string} = {},
  ) => (
    <Pressable
      key={opts.a11y ?? label}
      onPress={onPress}
      onLongPress={opts.onLongPress}
      disabled={opts.disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={opts.a11y ?? label}
      accessibilityState={{selected: !!opts.active, disabled: !!opts.disabled}}
      style={({pressed}) => [
        styles.roundBtn,
        opts.active && styles.roundBtnActive,
        opts.active && opts.color ? {borderColor: opts.color, backgroundColor: opts.color + '30'} : null,
        pressed && styles.pressedScale,
        opts.disabled && styles.disabledBtn,
      ]}
    >
      <Animated.View style={[styles.roundBtnInner, uiRotateStyle]}>
        {opts.icon ? (
          <Icon name={opts.icon} size={18} stroke={1.9} color={opts.active ? (opts.color ?? ACCENT) : 'rgba(255,255,255,0.94)'} />
        ) : (
          <Text numberOfLines={1} style={[styles.roundBtnText, opts.active && styles.roundBtnTextActive, opts.active && opts.color ? {color: opts.color} : null]}>
            {label}
          </Text>
        )}
      </Animated.View>
      {opts.dot ? <View style={[styles.roundBtnDot, {backgroundColor: opts.dot}]} /> : null}
    </Pressable>
  );

  // ── Toolbar button: flat icon + caption, Blackmagic-style. Amber = on. Only the glyph rotates. ──
  const uiSideways = deviceUiRotation === 90 || deviceUiRotation === 270;
  const renderToolButton = (
    caption: string,
    onPress: () => void,
    opts: {active?: boolean; on?: boolean; onLongPress?: () => void; a11y?: string; disabled?: boolean; icon?: IconName; glyph?: string; warn?: boolean} = {},
  ) => {
    const lit = !!opts.active;
    const col = opts.warn ? '#E5252A' : lit ? ACCENT : 'rgba(255,255,255,0.92)';
    return (
      <Pressable
        key={opts.a11y ?? caption}
        onPress={onPress}
        onLongPress={opts.onLongPress}
        disabled={opts.disabled}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={opts.a11y ?? caption}
        accessibilityState={{selected: lit, disabled: !!opts.disabled}}
        style={({pressed}) => [styles.toolBtn, pressed && styles.pressedDim, opts.disabled && styles.disabledBtn]}
      >
        <Animated.View style={[styles.toolGlyphBox, uiRotateStyle]}>
          {opts.icon ? (
            <Icon name={opts.icon} size={20} stroke={1.8} color={col} />
          ) : (
            <View style={[styles.toolTextGlyph, {borderColor: col}]}>
              <Text style={[styles.toolTextGlyphText, {color: col}]}>{opts.glyph ?? caption}</Text>
            </View>
          )}
        </Animated.View>
        <Text numberOfLines={1} style={[styles.toolCaption, lit && {color: ACCENT}, uiSideways && {opacity: 0}]}>{caption}</Text>
        <View style={[styles.toolOnBar, (opts.on ?? lit) && {backgroundColor: opts.warn ? '#E5252A' : ACCENT}]} />
      </Pressable>
    );
  };

  const qualityParts = selectedQuality.label.split(' ');
  const qualityRes = qualityParts.slice(0, -1).join(' ') || selectedQuality.label;
  const qualityFps = qualityParts.length > 1 ? qualityParts[qualityParts.length - 1] : '';
  const isLevel = Math.abs(horizonRoll) <= 0.8;
  // Any panel over the viewfinder: side rails and the level step aside so nothing ever overlaps.
  const panelOpen = cineOpen || filterDrawerOpen || !!activeShot || (!!poseGuide && poseVisible && captureMode === 'photo');
  const filterActive = !isNeutralFilter(activeFilter);

  // ── CINE tools ──
  const cinemaActive = selectedQuality.fps === 24 && manualShutterMs !== null
    && Math.abs(manualShutterMs - 1000 / 48) < 0.5;
  const toggleCinemaMode = () => {
    if (cinemaActive) {
      setManualShutterMs(null);
      setManualIso(null);
      syncManualControls({shutterMs: null, iso: null});
      showToast('Cinema mode off · auto exposure');
      return;
    }
    const p24 = hardwareQualityProfiles.find(p => p.fps === 24 && p.width === selectedQuality.width)
      ?? hardwareQualityProfiles.find(p => p.fps === 24);
    const fps = p24?.fps ?? selectedQuality.fps;
    const shutterMs = Math.round((1000 / (2 * fps)) * 100) / 100; // 180° shutter
    // Keep the same brightness: trade the exposure-time change into ISO.
    const baseIso = telemetry?.iso ?? 400;
    const baseExp = telemetry?.exposureMs ?? shutterMs;
    const iso = Math.max(50, Math.min(6400, Math.round((baseIso * baseExp) / shutterMs)));
    if (p24) setSelectedQuality(p24);
    setManualShutterMs(shutterMs);
    setManualIso(iso);
    syncManualControls({shutterMs, iso});
    showToast(p24 ? `Cinema ${p24.label} · 180° · ISO ${iso}` : `No 24 fps here · 180° at ${fps}p · ISO ${iso}`);
  };
  const smoothPush = (dir: 'in' | 'out') => {
    const cur = zoomFactorRef.current;
    const target = dir === 'in' ? Math.min(maxZoom, cur * 2) : Math.max(minZoom, cur / 2);
    if (Math.abs(target - cur) < 0.05) { showToast(dir === 'in' ? 'Already at max zoom' : 'Already at widest'); return; }
    zoomFactorRef.current = target;
    setZoomFactor(target);
    CameraAPI.setZoom(target, pushSecs * 1000).catch(() => {});
    showToast(`Push ${dir} · ${pushSecs}s`);
  };
  const markRack = async (which: 'A' | 'B') => {
    const v = await CameraAPI.getFocusPosition().catch(() => null);
    if (v == null) { showToast('Focus position unavailable on this lens'); return; }
    if (which === 'A') setRackA(v); else setRackB(v);
    showToast(`Focus ${which} set · tap to focus elsewhere, then set ${which === 'A' ? 'B' : 'A'}`);
  };
  const playRack = () => {
    if (rackA == null || rackB == null) { showToast('Set focus A and B first'); return; }
    const [from, to] = rackAtBRef.current ? [rackB, rackA] : [rackA, rackB];
    rackAtBRef.current = !rackAtBRef.current;
    CameraAPI.rackFocus(from, to, rackSecs * 1000)
      .then(() => { setFocusMode('mf'); setManualFocus(to); })
      .catch((e: any) => showToast(e?.message ?? 'Rack focus failed'));
  };

  // ── Pose guide ──
  const pickPoseReference = async () => {
    try {
      const res = await launchImageLibrary({mediaType: 'photo', selectionLimit: 1});
      const asset = res.assets?.[0];
      if (!asset?.uri) return;
      setPoseBusy(true);
      showToast('Finding the pose…');
      const g = await CameraAPI.extractPoseOutline(asset.uri);
      setPoseGuide(g);
      setPoseVisible(true);
      setPoseScale(1);
      showToast('Pose guide on · match the outline');
    } catch (e: any) {
      showToast(e?.message ?? 'Could not read that photo');
    } finally {
      setPoseBusy(false);
    }
  };
  const onPosePress = () => {
    if (!poseGuide) { pickPoseReference(); return; }
    setPoseVisible(v => !v);
    showToast(poseVisible ? 'Pose guide hidden · long-press POSE for a new photo' : 'Pose guide on');
  };
  const removePoseGuide = () => {
    setPoseGuide(null);
    AsyncStorage.removeItem(POSE_GUIDE_KEY).catch(() => {});
    showToast('Pose guide removed');
  };

  // Rebuild live look thumbnails whenever the drawer opens on the untouched image.

  // ── Top bar: one row, no scrolling, every control rotation-safe ──
  const topBar = (
    <View style={styles.topBarRow}>
      {renderToolButton(
        flashMode === 'torch' ? 'TORCH' : flashMode === 'on' ? 'FLASH' : flashMode === 'auto' ? 'AUTO' : 'FLASH',
        cycleFlash,
        {active: flashMode !== 'off', a11y: `Flash ${flashMode}`, disabled: !currentCamera?.supportsFlash,
          icon: flashMode === 'off' ? 'zap-off' : flashMode === 'torch' ? 'flashlight' : 'zap'},
      )}
      {Platform.OS !== 'android' && renderToolButton('HDR', toggleHdr, {active: hdrActive, disabled: recording, glyph: 'HDR'})}
      {renderToolButton('LOG', toggleLog, {active: logActive, onLongPress: cycleLogProfile, disabled: recording, a11y: 'Log profile (long-press to change)', glyph: 'LOG'})}
      {renderToolButton('LEVEL', () => {
        const next = !levelActive;
        setLevelActive(next);
        showToast(next ? 'Level on' : 'Level off');
      }, {active: levelActive, a11y: 'Electronic level', icon: 'circle-minus'})}
      {renderToolButton('GRID', cycleGrid, {active: gridType !== 'off', a11y: 'Composition grid', icon: 'grid-3x3'})}
      {renderToolButton('LOOK', () => { setFilterDrawerOpen(v => !v); setCineOpen(false); }, {
        active: filterDrawerOpen || filterActive,
        a11y: 'Looks',
        icon: 'palette',
      })}
      {captureMode === 'video'
        ? renderToolButton('CINE', () => { setCineOpen(v => !v); setFilterDrawerOpen(false); }, {
            active: cineOpen || cinemaActive,
            a11y: 'Cinema tools',
            icon: 'clapperboard',
          })
        : renderToolButton(poseBusy ? 'WAIT' : 'POSE', onPosePress, {
            active: !!poseGuide && poseVisible,
            onLongPress: pickPoseReference,
            disabled: poseBusy,
            a11y: 'Pose guide (long-press for a new photo)',
            icon: 'user-round',
          })}
      {renderToolButton('STUDIO', () => { setStudioItem(null); setStudioOpen(true); }, {active: studioOpen, disabled: recording, a11y: 'LUT Studio', icon: 'sliders-horizontal'})}
      {renderToolButton('SETUP', () => setSettingsModalOpen(true), {a11y: 'Settings', icon: 'settings-2'})}
    </View>
  );

  // ── Telemetry bar: live readouts; amber = manually set, white = auto. Square cells rotate cleanly. ──
  // Video speaks shutter ANGLE like a cinema camera (180° = 1/(2·fps)); photo speaks speed.
  const isVideoMode = captureMode === 'video';
  const exposureMsNow = manualShutterMs ?? telemetry?.exposureMs ?? null;
  const showAngle = isVideoMode && shutterUnit === 'angle';
  const shutterReadout = exposureMsNow == null
    ? '—'
    : showAngle
    ? `${Math.round(360 * selectedQuality.fps * exposureMsNow / 1000)}°`
    : shutterLabel(exposureMsNow);
  const telemetryCells: {param: TelemetryParam; label: string; value: string; manual: boolean}[] = [
    {param: 'iso', label: 'ISO', value: String(manualIso ?? telemetry?.iso ?? '—'), manual: manualIso !== null},
    {param: 'shutter', label: showAngle ? 'ANGLE' : 'SHUT', value: shutterReadout, manual: manualShutterMs !== null},
    {param: 'ev', label: 'EV', value: exposureComp > 0 ? `+${exposureComp.toFixed(1)}` : exposureComp.toFixed(1), manual: exposureComp !== 0},
    {param: 'wb', label: 'WB', value: manualWbKelvin ? `${manualWbKelvin}K` : 'AWB', manual: manualWbKelvin !== null},
    {param: 'focus', label: 'FOCUS', value: manualFocus !== null ? (manualFocus === 0 ? '∞' : `${Math.round(manualFocus * 100)}%`) : 'AF', manual: manualFocus !== null},
  ];
  // Blackmagic-style status strip: format · shutter · ISO · WB · EV · focus · timecode.
  // Every cell is tappable; amber = manually set, white = auto, red timecode = recording.
  const timecode = (() => {
    const t = recordingSeconds;
    const hh = String(Math.floor(t / 3600)).padStart(2, '0');
    const mm = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
    const ss = String(t % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}:00`;
  })();
  const telemetryBar = (
    <View style={styles.bmStrip}>
      <Pressable
        onPress={() => setQualityModalOpen(true)}
        disabled={recording || !isVideoMode}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`Video format ${selectedQuality.label}`}
        style={({pressed}) => [styles.bmCell, styles.bmCellFormat, pressed && styles.pressedDim, recording && styles.bmCellLocked]}
      >
        <Animated.View style={[styles.bmCellInner, uiRotateStyle]}>
          <Text numberOfLines={1} style={styles.bmLabel}>{isVideoMode ? qualityRes : 'PHOTO'}</Text>
          <Text numberOfLines={1} style={styles.bmValue}>{isVideoMode ? (qualityFps || '—') : (frameRatio == null ? '4:3' : ratioLabel(frameRatio))}</Text>
        </Animated.View>
      </Pressable>
      {telemetryCells.map(cell => {
        const open = activeTelemetryParam === cell.param;
        return (
          <Pressable
            key={cell.param}
            onPress={() => handleTelemetryTap(cell.param)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`${cell.label} ${cell.value}`}
            accessibilityState={{expanded: open}}
            style={({pressed}) => [styles.bmCell, open && styles.bmCellOpen, pressed && styles.pressedDim]}
          >
            <Animated.View style={[styles.bmCellInner, uiRotateStyle]}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.bmLabel, open && styles.bmLabelActive]}>{cell.label}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.bmValue, cell.manual && styles.bmValueManual]}>
                {cell.value}
              </Text>
            </Animated.View>
          </Pressable>
        );
      })}
      <View style={[styles.bmTimecode, recording && styles.bmTimecodeRec]}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.bmTimecodeText, recording && styles.bmTimecodeTextRec]}>
          {timecode}
        </Text>
      </View>
    </View>
  );

  // Cinema shutter angles for the current frame rate (value = exposure in ms).
  const angleOptions = [
    {label: 'AUTO', value: null as number | null},
    ...[360, 270, 180, 172.8, 144, 90, 45, 22.5].map(deg => ({
      label: `${deg}°`,
      value: Math.round((deg / 360 / selectedQuality.fps) * 1000 * 100) / 100,
    })),
  ];

  // ── Quick dial options for the selected telemetry parameter ──
  const dialOptions: {label: string; value: number | null}[] | null =
    activeTelemetryParam === 'iso' ? ISO_OPTIONS :
    activeTelemetryParam === 'shutter' ? (!isVideoMode ? SHUTTER_OPTIONS : showAngle ? angleOptions : videoShutterOptions(selectedQuality.fps)) :
    activeTelemetryParam === 'ev' ? EV_OPTIONS :
    activeTelemetryParam === 'wb' ? WB_OPTIONS :
    activeTelemetryParam === 'focus' ? FOCUS_STEPS : null;

  const dialCurrent =
    activeTelemetryParam === 'iso' ? manualIso :
    activeTelemetryParam === 'shutter' ? manualShutterMs :
    activeTelemetryParam === 'ev' ? exposureComp :
    activeTelemetryParam === 'wb' ? manualWbKelvin :
    activeTelemetryParam === 'focus' ? manualFocus : null;

  const applyDialOption = (value: number | null) => {
    switch (activeTelemetryParam) {
      case 'iso': setManualIso(value); syncManualControls({iso: value}); break;
      case 'shutter': setManualShutterMs(value); syncManualControls({shutterMs: value}); break;
      case 'ev': setExposureComp(value ?? 0); syncManualControls({ev: value ?? 0}); break;
      case 'wb': setManualWbKelvin(value); syncManualControls({wb: value}); break;
      case 'focus': setManualFocus(value); syncManualControls({focus: value}); break;
    }
  };

  // ── Viewfinder with HUD (all HUD pieces live in a flex column, so they can never overlap) ──
  const viewfinder = (
    <View ref={vfRef} collapsable={false} style={styles.viewfinder} onLayout={onViewfinderLayout} {...viewfinderPanResponder.panHandlers}>
      <View style={StyleSheet.absoluteFill}>
        {selectedCamera && !studioOpen ? (
          <NativeCameraPreview
            style={StyleSheet.absoluteFill}
            cameraId={selectedCamera}
            zebraThreshold={zebrasActive ? 220 : 255}
            focusThreshold={peakingActive ? 30 : 100}
            analysisEnabled={histogramActive || zebrasActive || peakingActive || falseColorActive}
            previewAspect={captureMode === 'photo' && !recording ? '4:3' : '16:9'}
          />
        ) : (
          <View style={styles.loadingContainer}>
            <Text style={styles.loadingText}>Opening Pro Camera…</Text>
          </View>
        )}

        {renderCompositionGrid()}

        {levelActive && !panelOpen && (
          <View pointerEvents="none" style={styles.levelOverlayCenter}>
            <Animated.View style={[styles.levelFrameRotate, uiRotateStyle]}>
              {/* Center Reference Crosshair */}
              <View style={styles.levelCenterMark}>
                <View style={[styles.levelCrossH, Math.abs(horizonRoll) <= 0.8 && styles.levelCrossHLevel]} />
                <View style={[styles.levelCrossV, Math.abs(horizonRoll) <= 0.8 && styles.levelCrossVLevel]} />
              </View>

              {/* Fixed Left & Right Horizon Brackets */}
              <View style={styles.levelFixedCrosshairWrap}>
                <View style={[styles.levelFixedTickLeft, Math.abs(horizonRoll) <= 0.8 && styles.levelGlowGreen]} />
                <View style={{width: 60}} />
                <View style={[styles.levelFixedTickRight, Math.abs(horizonRoll) <= 0.8 && styles.levelGlowGreen]} />
              </View>

              {/* Dynamic Articulated Horizon Line (Driven at 60 FPS on native thread) */}
              <Animated.View style={[styles.levelDynamicGimbal, horizonLineStyle]}>
                <View style={[styles.levelWingLeft, Math.abs(horizonRoll) <= 0.8 && styles.levelWingLevel]} />
                <View style={styles.levelWingCenterGap} />
                <View style={[styles.levelWingRight, Math.abs(horizonRoll) <= 0.8 && styles.levelWingLevel]} />
              </Animated.View>

              {/* Subtle Minimal Angle Readout HUD */}
              <View style={[styles.levelAngleBadge, Math.abs(horizonRoll) <= 0.8 && styles.levelAngleBadgeLevel]}>
                <Text style={[styles.levelAngleText, Math.abs(horizonRoll) <= 0.8 && styles.levelAngleTextLevel]}>
                  {Math.abs(horizonRoll) <= 0.8 ? '0.0°' : `${horizonRoll > 0 ? '+' : ''}${horizonRoll.toFixed(1)}°`}
                </Text>
              </View>
            </Animated.View>
          </View>
        )}

        {/* Dynamic Zoom Badge on Viewfinder */}
        {dynamicZoomDisplay !== null && (
          <View style={styles.dynamicZoomBadge} pointerEvents="none">
            <Text style={styles.dynamicZoomText}>{dynamicZoomDisplay.toFixed(1)}×</Text>
            <View style={styles.dynamicZoomBarWrap}>
              <View style={[styles.dynamicZoomBarFill, {width: `${Math.min(100, ((dynamicZoomDisplay - minZoom) / Math.max(0.1, maxZoom - minZoom)) * 100)}%`}]} />
            </View>
          </View>
        )}

        {/* Focus reticle: centered by default, follows taps (clamped inside the viewfinder) */}
        {focusBox ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.focusBoxContainer,
              {
                left: Math.max(0, Math.min(focusBox.x - RETICLE / 2, Math.max(0, vfSize.w - RETICLE))),
                top: Math.max(0, Math.min(focusBox.y - RETICLE / 2, Math.max(0, vfSize.h - RETICLE))),
                transform: [{scale: focusBoxAnim}],
              },
            ]}
          >
            <View style={styles.focusReticleFrame}>
              <View style={styles.focusCornerTL} />
              <View style={styles.focusCornerTR} />
              <View style={styles.focusCornerBL} />
              <View style={styles.focusCornerBR} />
              <View style={styles.focusCenterCrossH} />
              <View style={styles.focusCenterCrossV} />
              <View style={styles.focusSunDial} />
            </View>
          </Animated.View>
        ) : null}

        {photoFlash && <View pointerEvents="none" style={styles.photoFlashOverlay} />}

        {countdown !== null && (
          <View pointerEvents="none" style={styles.countdownOverlay}>
            <Animated.View style={uiRotateStyle}>
              <Text style={styles.countdownNumber}>{countdown}</Text>
            </Animated.View>
          </View>
        )}
      </View>
    </View>
  );

  // ── Floating HUD: status badges + histogram (top), AF/AE (left), zoom (right) ──
  const hudMiddleView = (
    <View style={styles.hudMiddleRoot} pointerEvents="box-none">
      <View style={styles.hudTop} pointerEvents="box-none">
        <View style={styles.hudBadgeColumn} pointerEvents="none">
          {recording && (
            <View style={styles.recBadge}>
              <Animated.View style={[styles.recDot, {opacity: recBlink}]} />
              <Text style={styles.recText}>{formatTimer(recordingSeconds)}</Text>
            </View>
          )}
          {logActive && (
            <View style={styles.assistBadge}>
              <Text style={styles.assistBadgeText}>{selectedLogProfile.name.toUpperCase()}</Text>
            </View>
          )}
          {!logActive && filterActive && !filterDrawerOpen && (
            <View style={styles.assistBadge}>
              <Text style={styles.assistBadgeText}>{activeFilter.name.toUpperCase()}</Text>
            </View>
          )}
          {aeLocked && (
            <View style={styles.assistBadge}>
              <Text style={styles.assistBadgeText}>AE-L</Text>
            </View>
          )}
          {peakingActive && (
            <View style={styles.assistBadge}>
              <Text style={styles.assistBadgeText}>PEAKING</Text>
            </View>
          )}
          {zebrasActive && (
            <View style={styles.assistBadge}>
              <Text style={styles.assistBadgeText}>ZEBRA</Text>
            </View>
          )}
          {falseColorActive && (
            <View style={styles.assistBadge}>
              <Text style={styles.assistBadgeText}>FALSE COLOR</Text>
            </View>
          )}
        </View>

        {histogramActive && histogramBars && (
          <View style={styles.histogramCard} pointerEvents="none">
            <View style={styles.histBarsContainer}>{histogramBars}</View>
          </View>
        )}
      </View>

      <View style={[styles.hudMiddle, panelOpen && {opacity: 0}]} pointerEvents={panelOpen ? 'none' : 'box-none'}>
        <View style={styles.leftFloatingColumn} pointerEvents="box-none">
          {renderRoundButton(focusMode === 'mf' ? 'MF' : 'AF', toggleFocusMode, {active: focusMode === 'mf', a11y: 'Focus mode'})}
          <View style={{height: 10}} />
          {renderRoundButton(aeLocked ? 'AE-L' : 'AE', toggleAeLock, {active: aeLocked, a11y: 'Exposure lock'})}
        </View>

        <View style={{flex: 1}} pointerEvents="none" />

        <View style={styles.zoomStepperContainer} pointerEvents="auto">
          {zoomSteps.map(step => {
            const nextStep = zoomSteps[zoomSteps.indexOf(step) - 1] ?? Infinity;
            // Highlight the lens bucket the current zoom falls into, and show the live value inside it.
            const isActive = zoomFactor >= step - 0.05 && zoomFactor < nextStep - 0.05;
            const label = isActive && Math.abs(zoomFactor - step) >= 0.05
              ? `${zoomFactor.toFixed(1)}`
              : step === 0.5 ? '.5' : `${step}`;
            return (
              <Pressable
                key={`zoom-${step}`}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={`Zoom ${step}x`}
                onPress={() => {
                  glideZoom(step);
                  showDynamicZoom(step);
                }}
                style={[styles.zoomStepBtn, isActive && styles.zoomStepBtnActive]}
              >
                <Animated.View style={uiRotateStyle}>
                  <Text style={[styles.zoomStepText, isActive && styles.zoomStepTextActive]}>
                    {label}{isActive ? '×' : ''}
                  </Text>
                </Animated.View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {toastMessage && (
        <View pointerEvents="none" style={styles.toastOverlay}>
          <Animated.View style={[styles.toastContainer, {opacity: toastOpacity}, uiRotateStyle]}>
            <Text numberOfLines={2} style={styles.toastText}>{toastMessage}</Text>
          </Animated.View>
        </View>
      )}
    </View>
  );

  // ── Mode bar (labels stay upright like every native camera; only square controls rotate) ──
  const switchMode = (mode: CaptureMode) => {
    if (mode === captureMode || recording || busy || modeSwitchingRef.current) return;
    modeSwitchingRef.current = true;
    Animated.timing(shutterMode, {toValue: mode === 'video' ? 1 : 0, duration: 260, useNativeDriver: true}).start();
    Animated.timing(modeFade, {toValue: 1, duration: 120, useNativeDriver: true}).start(() => {
      setCaptureMode(mode);
      setCineOpen(false);
      // Still-flash modes are meaningless for video; fall back to off.
      if (mode === 'video' && (flashMode === 'on' || flashMode === 'auto')) {
        setFlashMode('off');
        syncManualControls({flash: 'off'});
      }
      // Wait for the new stream's first frames, then reveal.
      setTimeout(() => {
        Animated.timing(modeFade, {toValue: 0, duration: 240, useNativeDriver: true}).start(() => {
          modeSwitchingRef.current = false;
        });
      }, 420);
    });
  };

  const modeBar = (
    <View style={styles.modeBarContainer}>
      {(['photo', 'video'] as CaptureMode[]).map(mode => {
        const isSelected = captureMode === mode;
        return (
          <Pressable
            key={`mode-${mode}`}
            disabled={recording || busy}
            hitSlop={8}
            accessibilityRole="tab"
            accessibilityState={{selected: isSelected}}
            onPress={() => switchMode(mode)}
            style={styles.modePill}
          >
            <Text style={[styles.modeText, isSelected && styles.modeTextSelected]}>
              {mode === 'photo' ? 'PHOTO' : 'VIDEO'}
            </Text>
            <View style={[styles.modeIndicator, isSelected && styles.modeIndicatorActive]} />
          </Pressable>
        );
      })}
    </View>
  );

  // ── Bottom deck: gallery · shutter · flip ──
  const bottomDeck = (
    <View style={styles.bottomDeck}>
      <Pressable
        disabled={recording}
        onPress={() => {
          setGalleryOpen(true);
        }}
        style={({pressed}) => [styles.galleryThumbnailBtn, pressed && styles.pressedScale, recording && styles.disabledBtn]}
      >
        <Animated.View style={[styles.galleryThumbnailInner, {transform: [...uiRotateStyle.transform, {scale: thumbScale}]}]}>
          {lastMedia ? (
            <>
              {lastMedia.isVideo ? (
                lastThumbUri
                  ? <Image source={{uri: lastThumbUri}} style={styles.galleryThumbnailImg} />
                  : <View style={styles.galleryThumbnailImg} />
              ) : (
                <Image source={{uri: lastMedia.uri}} style={styles.galleryThumbnailImg} resizeMethod="resize" />
              )}
              {lastMedia.isVideo && <View style={styles.galleryVideoBadge}><View style={styles.galleryVideoTriangle} /></View>}
            </>
          ) : (
            <View style={styles.galleryPlaceholderBox} />
          )}
        </Animated.View>
      </Pressable>

      <Pressable
        onPress={handleShutterTrigger}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={recording ? 'Stop recording' : captureMode === 'photo' ? 'Take photo' : 'Start recording'}
        style={({pressed}) => [
          styles.shutterOuterRing,
          recording && styles.shutterOuterRingRecording,
          busy && styles.shutterBusy,
          pressed && styles.shutterPressed,
        ]}
      >
        {recording ? (
          <Animated.View style={[styles.recordingSquare, uiRotateStyle]} />
        ) : (
          <View style={styles.shutterInnerWrap}>
            <Animated.View style={[styles.shutterPhotoInner, styles.shutterLayer, {opacity: shutterMode.interpolate({inputRange: [0, 1], outputRange: [1, 0]})}]} />
            <Animated.View style={[styles.shutterVideoInner, styles.shutterLayer, {opacity: shutterMode}]} />
          </View>
        )}
      </Pressable>

      <Pressable
        onPress={toggleCameraFacing}
        disabled={recording || busy}
        accessibilityRole="button"
        accessibilityLabel="Switch camera"
        style={({pressed}) => [styles.flipCameraBtn, pressed && styles.pressedScale, (recording || busy) && styles.disabledBtn]}
      >
        <Animated.View style={[styles.flipIconWrap, uiRotateStyle]}>
          <Icon name="switch-camera" size={22} stroke={1.8} color="#FFFFFF" />
        </Animated.View>
      </Pressable>
    </View>
  );

  const handleDismissPostShot = () => {
    setSelectedLut(appliedLutRef.current);
    setPostShotReviewVisible(false);
  };

  const handleResetPostShotLut = () => {
    setSelectedLut(CINEMA_LUT_PRESETS[0]);
    appliedLutRef.current = CINEMA_LUT_PRESETS[0];
    setPostShotLutIntensity(1.0);
    setPostShotCompareMode('log');
    showToast('LUT cleared');
  };

  const handleSavePostShotLut = () => {
    appliedLutRef.current = selectedLut;
    setPostShotReviewVisible(false);
    showToast(`LUT set: ${selectedLut.name}`);
  };

  // The live image is the recorded 16:9 frame, fitted (never cropped or stretched) between the strips.
  // Video records 16:9; photos are the sensor's native 4:3. Width / height while held upright.
  const portraitAspect = captureMode === 'photo' && !recording ? 3 / 4 : 9 / 16;
  // Pose guide is a photo tool: only shown in PHOTO mode.
  const showPose = !!poseGuide && poseVisible && captureMode === 'photo';
  // The window is always portrait; the frame shape depends only on the capture mode.
  const FRAME_ASPECT = portraitAspect;
  const frameW = frameArea.w > 0 ? Math.min(frameArea.w, frameArea.h * FRAME_ASPECT) : 0;
  const frameH = frameW / FRAME_ASPECT;
  const lookName = logActive ? selectedLogProfile.name : filterActive ? activeFilter.name : 'Rec.709';
  const recInfo = (captureMode === 'photo' && !recording
    ? ['PHOTO', frameRatio == null ? '4:3' : ratioLabel(frameRatio), 'JPEG', lookName]
    : [`${selectedQuality.width}×${selectedQuality.height}`, `${selectedQuality.fps}p`, 'HEVC', ...(frameRatio == null ? [] : [ratioLabel(frameRatio)]), lookName]
  ).join('  ·  ');

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" translucent />

      {/* Top chrome: Blackmagic-style status strip */}
      <View style={[styles.bmTopChrome, {paddingTop: topInset}]}>
        {telemetryBar}
        {topBar}
      </View>

      {/* Frame area: the exact recording frame, letterboxed on black */}
      <View style={styles.frameArea} onLayout={onFrameAreaLayout}>
        {frameW > 0 && (
          <View style={[styles.frameBox, {width: frameW, height: frameH}]}>
            {viewfinder}
            {(() => {
              // The chosen ratio, as mattes over the recorded frame. They turn with the phone.
              const m = matte(frameW, frameH, frameRatio, deviceUiRotation === 90 || deviceUiRotation === 270);
              if (!m || m.bar < 1) return null;
              return m.axis === 'vertical' ? (
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <View style={[styles.matte, {left: 0, top: 0, bottom: 0, width: m.bar, borderRightWidth: 1}]} />
                  <View style={[styles.matte, {right: 0, top: 0, bottom: 0, width: m.bar, borderLeftWidth: 1}]} />
                </View>
              ) : (
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <View style={[styles.matte, {top: 0, left: 0, right: 0, height: m.bar, borderBottomWidth: 1}]} />
                  <View style={[styles.matte, {bottom: 0, left: 0, right: 0, height: m.bar, borderTopWidth: 1}]} />
                </View>
              );
            })()}
            {/* Ratio and slate badges: always one tap away, also while recording. */}
            <View style={styles.frameBadges} pointerEvents="box-none">
              <Pressable onPress={() => { setRatioOpen(v => !v); setCineOpen(false); }} hitSlop={8}
                accessibilityRole="button" accessibilityLabel={`Frame ratio ${ratioLabel(frameRatio)}. Change`}
                style={({pressed}) => [styles.frameBadge, (deviceUiRotation === 90 || deviceUiRotation === 270) && styles.frameBadgeSideways,
                  (ratioOpen || frameRatio != null) && styles.frameBadgeOn, pressed && styles.pressedDim]}>
                <Animated.Text style={[styles.frameBadgeText, (ratioOpen || frameRatio != null) && styles.frameBadgeTextOn, uiRotateStyle]}>
                  {ratioLabel(frameRatio)}
                </Animated.Text>
              </Pressable>
              <Pressable onPress={() => setShotListOpen(true)} hitSlop={8}
                accessibilityRole="button" accessibilityLabel={nextSlate(shotList) ? `Shot list, next take ${nextSlate(shotList)!.take}` : 'Shot list'}
                style={({pressed}) => [styles.frameBadge, nextSlate(shotList) && styles.frameBadgeOn, pressed && styles.pressedDim]}>
                <Text style={[styles.frameBadgeText, nextSlate(shotList) && styles.frameBadgeTextOn]}>
                  {(() => { const sl = nextSlate(shotList); return sl ? `SC ${sl.scene} · SH ${sl.shot} · TK ${sl.take}` : 'SHOTS'; })()}
                </Text>
              </Pressable>
            </View>
            {showPose && (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Image
                source={{uri: poseMode === 'photo' && poseGuide?.ghostUri ? poseGuide.ghostUri : poseGuide?.uri}}
                resizeMode="contain"
                fadeDuration={0}
                style={[StyleSheet.absoluteFill, {
                  opacity: poseMode === 'photo' ? Math.min(poseOpacity, 0.75) : poseOpacity,
                  transform: [{scale: poseScale}, ...(currentCamera?.facing === 'front' ? [{scaleX: -1}] : [])],
                }]}
              />
              </View>
            )}
            {showPose && poseGuide && (
              <View style={styles.posePanelWrap}>
                <Panel title="Pose guide" onClose={removePoseGuide} right={<Btn label="Change" onPress={pickPoseReference} />}>
                  <Segmented
                    grow
                    value={poseMode}
                    onChange={setPoseMode}
                    options={[{value: 'outline', label: 'Outline'}, {value: 'photo', label: 'Photo', disabled: !poseGuide.ghostUri}]}
                  />
                  <UIRow label="SIZE">
                    <Stepper value={`${Math.round(poseScale * 100)}%`}
                      onMinus={() => setPoseScale(v => Math.max(0.4, Math.round((v - 0.1) * 10) / 10))}
                      onPlus={() => setPoseScale(v => Math.min(2.5, Math.round((v + 0.1) * 10) / 10))} />
                  </UIRow>
                  <UIRow label="OPACITY">
                    <Stepper value={`${Math.round(poseOpacity * 100)}%`}
                      onMinus={() => setPoseOpacity(v => Math.max(0.2, Math.round((v - 0.1) * 10) / 10))}
                      onPlus={() => setPoseOpacity(v => Math.min(1, Math.round((v + 0.1) * 10) / 10))} />
                  </UIRow>
                </Panel>
              </View>
            )}
            <View style={styles.frameOverlay} pointerEvents="box-none">
              <View style={styles.overlayMiddle} pointerEvents="box-none">
                {hudMiddleView}
              </View>
            </View>
            {recording && <View pointerEvents="none" style={styles.frameRecBorder} />}
            {activeShot && captureMode === 'video' && (
              <ShotGuideOverlay
                shot={activeShot}
                recording={recording}
                onToggleRecord={() => { executeShutter(); }}
                onZoom={(target, ms) => { zoomFactorRef.current = target; setZoomFactor(target); CameraAPI.setZoom(target, ms).catch(() => {}); }}
                zoom={zoomFactor}
                maxZoom={maxZoom}
                onExit={() => setActiveShot(null)}
              />
            )}
            <Animated.View pointerEvents="none" style={[styles.startCover, {opacity: liveFade}]}>
              <Image source={require('../assets/logo_mark.png')} style={styles.startLogo} />
              <Text style={styles.startText}>Starting camera…</Text>
            </Animated.View>
          </View>
        )}

        <Animated.View pointerEvents="none" style={[styles.modeFadeOverlay, {opacity: modeFade}]} />

        {/* Pop-up panels float over the frame so the image never jumps */}
        <View style={styles.framePopups} pointerEvents="box-none">
          {ratioOpen && (
            <FadeIn>
              <Panel title={`Frame ratio · ${ratioLabel(frameRatio)}`} onClose={() => setRatioOpen(false)}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                  <View style={styles.ratioChips}>
                    {[{label: 'FULL', r: null as RatioChoice}, ...FRAME_RATIOS].map(o => {
                      const on = o.r == null ? frameRatio == null : frameRatio != null && Math.abs(frameRatio - o.r) < 0.005;
                      return (
                        <Pressable key={o.label} onPress={() => { setFrameRatio(o.r); showToast(o.r == null ? 'Full frame' : `Frame ${o.label}`); }}
                          accessibilityRole="button" accessibilityLabel={`Ratio ${o.label}`} accessibilityState={{selected: on}}
                          style={[styles.ratioChip, on && styles.ratioChipOn]}>
                          <View style={[styles.ratioShape, o.r == null ? styles.ratioShapeFull
                            : o.r >= 1 ? {width: 22, height: Math.max(6, 22 / o.r)} : {height: 22, width: Math.max(6, 22 * o.r)}, on && styles.ratioShapeOn]} />
                          <Text style={[styles.ratioChipText, on && styles.ratioChipTextOn]}>{o.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </ScrollView>
                <Text style={styles.ratioNote}>
                  The whole frame is always recorded. The ratio is saved with each shot and LUT Studio opens it cropped, so you can change it any time later.
                </Text>
              </Panel>
            </FadeIn>
          )}
          {cineOpen && captureMode === 'video' && (
            <FadeIn>
              <Panel title="Cinema tools" onClose={() => setCineOpen(false)}>
                <UIRow label="CINEMA">
                  <Btn label="24p · 180° shutter" onPress={toggleCinemaMode} active={cinemaActive} grow />
                </UIRow>
                <UIRow label="FRAME">
                  <Btn label={`Ratio · ${ratioLabel(frameRatio)}`} active={frameRatio != null} grow
                    onPress={() => { setCineOpen(false); setRatioOpen(true); }} />
                </UIRow>
                <UIRow label="PUSH">
                  <Btn label="In" onPress={() => smoothPush('in')} />
                  <Btn label="Out" onPress={() => smoothPush('out')} />
                  <Segmented grow value={pushSecs} onChange={setPushSecs} options={[{value: 3, label: '3s'}, {value: 6, label: '6s'}, {value: 10, label: '10s'}]} />
                </UIRow>
                <UIRow label="RACK">
                  <Btn label="Set A" onPress={() => markRack('A')} active={rackA != null} />
                  <Btn label="Set B" onPress={() => markRack('B')} active={rackB != null} />
                  <Btn label="Pull" variant="primary" onPress={playRack} />
                  <Segmented value={rackSecs} onChange={setRackSecs} options={[{value: 2, label: '2s'}, {value: 3, label: '3s'}, {value: 5, label: '5s'}]} />
                </UIRow>
                <UIRow label="LEARN">
                  <Btn label="Shot Guide · 12 cinematic moves" variant="primary" grow onPress={() => { setCineOpen(false); setShotPickerOpen(true); }} />
                </UIRow>
              </Panel>
            </FadeIn>
          )}

          {dialOptions && (
            <FadeIn style={styles.quickDialContainer}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.quickDialScroll}
              >
                {activeTelemetryParam === 'shutter' && isVideoMode && (
                  <Pressable
                    onPress={toggleShutterUnit}
                    accessibilityRole="button"
                    accessibilityLabel={showAngle ? 'Show shutter as speed' : 'Show shutter as angle'}
                    style={({pressed}) => [styles.dialOptionChip, styles.dialUnitChip, pressed && styles.pressedDim]}
                  >
                    <Text style={[styles.dialOptionText, styles.dialUnitText]}>{showAngle ? 'ANGLE ⇄ SPEED' : 'SPEED ⇄ ANGLE'}</Text>
                  </Pressable>
                )}
                {dialOptions.map(opt => {
                  const selected = dialCurrent === opt.value;
                  return (
                    <Pressable
                      key={`${activeTelemetryParam}-${opt.label}`}
                      onPress={() => applyDialOption(opt.value)}
                      style={({pressed}) => [styles.dialOptionChip, selected && styles.dialOptionChipActive, pressed && styles.pressedDim]}
                    >
                      <Text style={[styles.dialOptionText, selected && styles.dialOptionTextActive]}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </FadeIn>
          )}

          {filterDrawerOpen && (
            <View
              style={[styles.filterStripContainer, (recording || logActive) && styles.filterStripLocked]}
              pointerEvents={recording || logActive ? 'none' : 'auto'}
            >
              {(logActive || !toneCurveSupported) && (
                <Text style={styles.filterNotice}>
                  {logActive
                    ? 'Looks are disabled while LOG is active — grade LOG in post.'
                    : 'Some looks are unavailable — this camera can’t render them in-camera.'}
                </Text>
              )}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoryScroll}
                style={styles.categoryScrollWrap}
              >
                {FILTER_CATEGORIES.map(cat => {
                  const isCatActive = selectedCategory === cat;
                  return (
                    <Pressable
                      key={`cat-${cat}`}
                      onPress={() => setSelectedCategory(cat)}
                      hitSlop={{top: 6, bottom: 6}}
                      style={[styles.categoryChip, isCatActive && styles.categoryChipActive]}
                    >
                      <Text style={[styles.categoryChipText, isCatActive && styles.categoryChipTextActive]}>
                        {cat}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <FlatList
                key={`looks-${selectedCategory}`}
                horizontal
                data={displayedFilters}
                keyExtractor={item => item.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterCardsScroll}
                initialNumToRender={8}
                windowSize={5}
                extraData={activeFilter.id}
                renderItem={({item}) => {
                  const isSelected = activeFilter.id === item.id;
                  const usable = isLookUsable(item);
                  return (
                    <Pressable
                      onPress={() => handleSelectFilter(item)}
                      disabled={!usable}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.name} look`}
                      accessibilityState={{selected: isSelected, disabled: !usable}}
                      style={({pressed}) => [styles.filterCard, pressed && styles.pressedScale, !usable && styles.disabledBtn]}
                    >
                      <View style={[styles.filterCardThumbnail, isSelected && styles.filterCardThumbSelected]}>
                        {lookPreviews[item.id] || LOOK_THUMBNAILS[item.id] ? (
                          <Image source={lookPreviews[item.id] ? {uri: lookPreviews[item.id]} : LOOK_THUMBNAILS[item.id]}
                            style={styles.filterThumbImage} fadeDuration={0} />
                        ) : (
                          item.swatchColors.map((c, i) => (
                            <View key={i} style={[styles.filterSwatchBand, {backgroundColor: c}]} />
                          ))
                        )}
                      </View>
                      <Text numberOfLines={1} style={[styles.filterCardName, isSelected && styles.filterCardNameSelected]}>
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                }}
              />
            </View>
          )}

        </View>
      </View>

      {/* Bottom chrome: info line · mode · shutter deck */}
      <View style={[styles.bmBottomChrome, {paddingBottom: bottomInset + 6}]}>
        {recording ? (
          <View style={styles.bmMeterRow}>
            <Text style={styles.bmMeterLabel}>AUDIO</Text>
            <View style={styles.bmMeterTrack}>
              <Animated.View style={[styles.bmMeterFill, {
                width: audioLevel.interpolate({inputRange: [0, 1], outputRange: ['0%', '100%']}),
              }]} />
              <Animated.View pointerEvents="none" style={[styles.bmMeterClip, {opacity: audioClip}]} />
              {/* -12 dBFS and -6 dBFS marks */}
              <View style={[styles.bmMeterTick, {left: '80%'}]} />
              <View style={[styles.bmMeterTick, {left: '90%'}]} />
            </View>
          </View>
        ) : (
          <View style={styles.bmInfoRow}>
            <Text numberOfLines={1} style={[styles.bmInfoLine, {flex: 1}]}>{recInfo}</Text>
            <Pressable
              onPress={() => {
                const next: OrientationLock = orientationLock === 'auto' ? 'portrait' : orientationLock === 'portrait' ? 'landscape' : 'auto';
                applyOrientationLock(next);
                showToast(next === 'auto' ? 'Orientation follows the phone' : `Locked to ${next}`);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Orientation ${orientationLock}`}
              style={[styles.lockChip, orientationLock !== 'auto' && styles.lockChipOn]}
            >
              <Text style={[styles.lockChipText, orientationLock !== 'auto' && styles.lockChipTextOn]}>
                {orientationLock === 'auto' ? 'AUTO-ROTATE' : orientationLock === 'portrait' ? 'LOCKED · PORTRAIT' : 'LOCKED · LANDSCAPE'}
              </Text>
            </Pressable>
          </View>
        )}
        {modeBar}
        {bottomDeck}
      </View>

      {/* All recorded videos and photos (in-app gallery) */}
      <MediaGallery visible={galleryOpen} onClose={() => { setGalleryOpen(false); refreshLastMedia(); }} onChanged={refreshLastMedia}
        onOpenStudio={m => { setStudioItem(m); setStudioOpen(true); }} />
      <LutStudio visible={studioOpen} initial={studioItem} onClose={() => { setStudioOpen(false); setStudioItem(null); refreshLastMedia(); }} />

      {/* HARDWARE RESOLUTION & FPS SELECTOR MODAL */}
      <Sheet
        visible={qualityModalOpen}
        onClose={() => setQualityModalOpen(false)}
        title="Video format"
        subtitle="Resolution and frame rate supported by this camera"
        bottomInset={bottomInset}
      >
        <ScrollView style={{maxHeight: modalListMax}} showsVerticalScrollIndicator={false}>
          <View style={styles.sheetCard}>
            {hardwareQualityProfiles.map((prof, idx) => {
              const isSelected = selectedQuality.label === prof.label;
              return (
                <Pressable
                  key={prof.label}
                  onPress={() => {
                    setSelectedQuality(prof);
                    setQualityModalOpen(false);
                    showToast(prof.label);
                  }}
                  style={[styles.sheetRow, idx < hardwareQualityProfiles.length - 1 && styles.sheetRowDivider]}
                >
                  <View style={{flex: 1}}>
                    <Text style={styles.sheetRowLabel}>{prof.label}</Text>
                    <Text style={styles.sheetRowDesc}>{prof.desc}</Text>
                  </View>
                  <View style={[styles.radio, isSelected && styles.radioOn]}>{isSelected ? <View style={styles.radioDot} /> : null}</View>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </Sheet>

      <ShotListSheet
        visible={shotListOpen}
        onClose={() => setShotListOpen(false)}
        list={shotList}
        onChange={setShotList}
        bottomInset={bottomInset}
        recording={recording}
      />

      <ShotPicker
        visible={shotPickerOpen}
        onClose={() => setShotPickerOpen(false)}
        bottomInset={bottomInset}
        onPick={shot => { setShotPickerOpen(false); setFilterDrawerOpen(false); setActiveShot(shot); }}
      />

      {/* Settings: grouped sheet (capture · assists · grid · LOG · reset) */}
      <SettingsSheet
        visible={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        bottomInset={bottomInset}
        timer={timerSetting}
        onTimer={setTimerSetting}
        orientation={orientationLock}
        onOrientation={applyOrientationLock}
        stabilization={stabilizationActive}
        onStabilization={async () => {
          const next = !stabilizationActive;
          setStabilizationActive(next);
          try { await CameraAPI.setStabilization(next, next); } catch {}
        }}
        toggles={[
          {label: 'Motion-sharp exposure', desc: 'Video: 180° shutter, ISO adapts — no smear when moving', on: motionSharp, onToggle: () => setMotionSharp(v => !v)},
          {label: 'Level', desc: 'Electronic horizon', on: levelActive, onToggle: () => setLevelActive(v => !v)},
          {label: 'Histogram', desc: 'Live luma histogram', on: histogramActive, onToggle: () => setHistogramActive(v => !v)},
          {label: 'Focus peaking', desc: 'Highlights sharp edges', on: peakingActive, onToggle: () => setPeakingActive(v => !v)},
          {label: 'Zebras', desc: 'Warns of clipped highlights', on: zebrasActive, onToggle: () => setZebrasActive(v => !v)},
          {label: 'False colour', desc: 'Exposure map', on: falseColorActive, onToggle: () => setFalseColorActive(v => !v)},
        ]}
        grids={GRID_OPTIONS.map(g => ({value: g.type, label: g.label.replace(/ \(.*\)$/, ''), icon: g.icon}))}
        grid={gridType}
        onGrid={g => setGridType(g)}
        logProfiles={CINEMA_LOG_PROFILES}
        logProfileId={selectedLogProfile.id}
        onLogProfile={id => {
          const prof = CINEMA_LOG_PROFILES.find(x => x.id === id);
          if (!prof) return;
          setSelectedLogProfile(prof);
          if (logActive) syncManualControls({log: true, logProfile: prof.nativeParams.logProfile});
        }}
        onReset={handleResetAllDefaults}
      />

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },

  // ── Blackmagic-style chrome ──
  bmTopChrome: {
    backgroundColor: '#000000',
    paddingHorizontal: 6,
    paddingBottom: 6,
    zIndex: 20,
  },
  bmStrip: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: '#0B0B0C',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.10)',
    overflow: 'hidden',
    height: 48,
  },
  bmCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: 'rgba(255, 255, 255, 0.08)',
  },
  bmCellFormat: {
    flex: 1.15,
  },
  bmCellOpen: {
    backgroundColor: 'rgba(255, 181, 52, 0.14)',
  },
  bmCellLocked: {
    opacity: 0.55,
  },
  bmCellInner: {
    // Square and no wider than the narrowest cell, so it can rotate 90° without overlapping neighbours.
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bmLabel: {
    color: 'rgba(255, 255, 255, 0.45)',
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 2,
  },
  bmLabelActive: {
    color: ACCENT,
  },
  bmValue: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    maxWidth: 40,
  },
  bmValueManual: {
    color: ACCENT,
  },
  bmTimecode: {
    flex: 1.9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  bmTimecodeRec: {
    backgroundColor: '#C4161C',
  },
  bmTimecodeText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.5,
  },
  bmTimecodeTextRec: {
    color: '#FFFFFF',
  },
  frameArea: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000000',
  },
  frameBox: {
    overflow: 'hidden',
    backgroundColor: '#050505',
  },
  frameOverlay: {
    ...StyleSheet.absoluteFillObject,
  },
  frameToggles: {
    zIndex: 20,
  },
  frameRecBorder: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 2,
    borderColor: '#E5252A',
  },
  framePopups: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    gap: 6,
    zIndex: 30,
  },
  bmBottomChrome: {
    backgroundColor: '#000000',
    paddingHorizontal: 12,
    paddingTop: 6,
    gap: 4,
  },
  bmInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 22, // fixed: swapping info line ↔ audio meter must never change the frame size
  },
  lockChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  lockChipOn: {
    backgroundColor: ACCENT,
    borderColor: ACCENT,
  },
  lockChipText: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  lockChipTextOn: {
    color: '#121212',
  },
  bmMeterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 22,
    gap: 8,
  },
  startCover: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    zIndex: 40,
  },
  startLogo: {
    width: 64,
    height: 64,
    opacity: 0.9,
  },
  startText: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  bmMeterLabel: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
  },
  bmMeterTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    overflow: 'hidden',
  },
  bmMeterFill: {
    height: '100%',
    backgroundColor: '#3DDC84',
  },
  bmMeterClip: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: '10%',
    backgroundColor: '#FF3B30',
  },
  bmMeterTick: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  bmInfoLine: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.6,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },

  // Viewfinder
  viewfinder: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: '#888888',
    fontSize: 14,
    letterSpacing: 1,
  },

  // Grid Lines
  gridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  gridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  diagonalLine: {
    position: 'absolute',
    top: '50%',
    left: '-50%',
    width: '200%',
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.20)',
  },
  crosshairCenterRing: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 64,
    height: 64,
    marginLeft: -32,
    marginTop: -32,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  letterboxBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
  },

  // Fibonacci Spiral
  spiralContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spiralBoxOuter: {
    width: '90%',
    height: '75%',
    borderWidth: 1,
    borderColor: 'rgba(244, 180, 0, 0.4)',
    position: 'relative',
  },
  spiralArc1: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    borderTopLeftRadius: 180,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
    borderColor: 'rgba(244, 180, 0, 0.75)',
  },
  spiralBoxInner1: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: '61.8%',
    height: '61.8%',
    borderWidth: 1,
    borderColor: 'rgba(244, 180, 0, 0.3)',
  },
  spiralArc2: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: '100%',
    height: '100%',
    borderBottomRightRadius: 120,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: 'rgba(244, 180, 0, 0.75)',
  },
  spiralBoxInner2: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '61.8%',
    height: '61.8%',
    borderWidth: 1,
    borderColor: 'rgba(244, 180, 0, 0.3)',
  },
  spiralArc3: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    borderTopLeftRadius: 75,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
    borderColor: 'rgba(244, 180, 0, 0.75)',
  },
  spiralBoxInner3: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: '61.8%',
    height: '61.8%',
  },
  spiralArc4: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: '100%',
    height: '100%',
    borderTopRightRadius: 45,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: 'rgba(244, 180, 0, 0.85)',
  },

  // Professional Sony FX3 Cinema Electronic Level / Horizon
  levelOverlayCenter: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelFrameRotate: {
    width: 140,
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelCenterMark: {
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
  },
  levelCrossH: {
    position: 'absolute',
    width: 12,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  levelCrossHLevel: {
    backgroundColor: '#00FF66',
    shadowColor: '#00FF66',
    shadowOpacity: 0.9,
    shadowRadius: 5,
  },
  levelCrossV: {
    position: 'absolute',
    width: 1.5,
    height: 12,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  levelCrossVLevel: {
    backgroundColor: '#00FF66',
    shadowColor: '#00FF66',
    shadowOpacity: 0.9,
    shadowRadius: 5,
  },
  levelFixedCrosshairWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
  },
  levelFixedTickLeft: {
    width: 14,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  levelFixedTickRight: {
    width: 14,
    height: 1.5,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  levelFixedCenterCross: {
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelFixedCenterCrossLevel: {
    shadowColor: '#00FF66',
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  levelCrossLevel: {
    backgroundColor: '#00FF66',
  },
  levelCenterDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#FFFFFF',
  },
  levelCenterDotLevel: {
    backgroundColor: '#00FF66',
  },
  levelGlowGreen: {
    backgroundColor: '#00FF66',
    shadowColor: '#00FF66',
    shadowOpacity: 0.9,
    shadowRadius: 4,
  },
  levelDynamicGimbal: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: 130,
    position: 'absolute',
  },
  levelWingLeft: {
    width: 44,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
  },
  levelWingRight: {
    width: 44,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
  },
  levelWingCenterGap: {
    width: 30,
  },
  levelWingLevel: {
    backgroundColor: '#00FF66',
    shadowColor: '#00FF66',
    shadowOpacity: 1,
    shadowRadius: 6,
  },
  levelAngleBadge: {
    position: 'absolute',
    top: '50%',
    marginTop: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(10, 14, 20, 0.7)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  levelAngleBadgeLevel: {
    borderColor: 'rgba(0, 255, 102, 0.55)',
    backgroundColor: 'rgba(0, 20, 8, 0.8)',
  },
  levelStatusDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#F4B400',
    marginRight: 5,
  },
  levelStatusDotLevel: {
    backgroundColor: '#00FF66',
    shadowColor: '#00FF66',
    shadowOpacity: 1,
    shadowRadius: 4,
  },
  levelAngleText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 10,
    fontWeight: '700',
    fontFamily: Platform.OS === 'android' ? 'monospace' : 'Courier',
    letterSpacing: 0.5,
  },
  levelAngleTextLevel: {
    color: '#00FF66',
    fontWeight: '800',
  },
  // Keep legacy aliases for safety
  levelLine: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '46%',
  },
  levelLineCalibrated: {},
  levelDot: {},
  levelBar: {},
  levelCenterPip: {},
  levelCenterPipOk: {},
  logOverlay: {
    backgroundColor: 'rgba(128, 128, 128, 0.08)',
  },

  // Focus Reticle Frame (always centered via flex, never offset by siblings)
  centerFocusDefault: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusBoxContainer: {
    position: 'absolute',
    width: RETICLE,
    height: RETICLE,
  },
  focusReticleFrame: {
    width: RETICLE,
    height: RETICLE,
    position: 'relative',
  },
  focusCornerTL: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 14,
    height: 14,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderColor: '#F4B400',
    borderTopLeftRadius: 6,
  },
  focusCornerTR: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 14,
    height: 14,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderColor: '#F4B400',
    borderTopRightRadius: 6,
  },
  focusCornerBL: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 14,
    height: 14,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderColor: '#F4B400',
    borderBottomLeftRadius: 6,
  },
  focusCornerBR: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 14,
    height: 14,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderColor: '#F4B400',
    borderBottomRightRadius: 6,
  },
  focusCenterCrossH: {
    position: 'absolute',
    top: RETICLE / 2 - 0.5,
    left: RETICLE / 2 - 6,
    width: 12,
    height: 1,
    backgroundColor: '#F4B400',
  },
  focusCenterCrossV: {
    position: 'absolute',
    top: RETICLE / 2 - 6,
    left: RETICLE / 2 - 0.5,
    width: 1,
    height: 12,
    backgroundColor: '#F4B400',
  },
  focusSunDial: {
    position: 'absolute',
    top: RETICLE / 2 - 5,
    right: -14,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#F4B400',
    backgroundColor: 'rgba(244, 180, 0, 0.25)',
  },
  focusBadgeWrap: {
    position: 'absolute',
    top: RETICLE + 4,
    left: -14,
    right: -14,
    alignItems: 'center',
  },
  focusReticleLabel: {
    color: '#F4B400',
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.8,
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
  },
  dynamicZoomBadge: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 24,
    backgroundColor: 'rgba(10, 10, 10, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 6,
    alignItems: 'center',
    zIndex: 20,
  },
  dynamicZoomText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  dynamicZoomBarWrap: {
    width: 50,
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 2,
    marginTop: 4,
    overflow: 'hidden',
  },
  dynamicZoomBarFill: {
    height: '100%',
    backgroundColor: ACCENT,
  },

  // ── HUD design system ──
  // Glass surfaces over live video, hairline borders, one accent colour (ACCENT) for "manual / active".
  // Every control that rotates with the device has a square footprint so rotation never clips it.
  hud: {
    ...StyleSheet.absoluteFillObject,
    padding: 8,
    flexDirection: 'column',
  },
  hudTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  hudBadgeColumn: {
    alignItems: 'flex-start',
    flexShrink: 1,
    gap: 4,
  },
  hudMiddle: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toastOverlay: {
    position: 'absolute',
    top: '30%',
    left: 24,
    right: 24,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99,
  },

  // Status badges
  recBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 59, 48, 0.92)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  recDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#FFFFFF',
    marginRight: 6,
  },
  recText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.5,
  },
  assistBadge: {
    backgroundColor: 'rgba(14, 16, 20, 0.6)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 181, 52, 0.6)',
  },
  assistBadgeText: {
    color: ACCENT,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.8,
  },

  photoFlashOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    opacity: 0.85,
  },
  countdownOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  countdownNumber: {
    color: '#FFFFFF',
    fontSize: 96,
    fontWeight: '200',
    fontVariant: ['tabular-nums'],
  },

  // Overlay layout
  overlayRoot: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
  },
  topBarContainer: {
    zIndex: 20,
  },
  overlayMiddle: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  hudMiddleRoot: {
    flex: 1,
    justifyContent: 'space-between',
  },
  bottomPanel: {
    paddingHorizontal: 12,
    paddingTop: 8,
    zIndex: 20,
    gap: 6,
  },

  // Shared press feedback
  pressedScale: {
    transform: [{scale: 0.92}],
  },
  pressedDim: {
    opacity: 0.6,
  },
  disabledBtn: {
    opacity: 0.35,
  },

  // Top bar
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    paddingTop: 6,
  },
  toolBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 2,
    minHeight: 48,
  },
  toolGlyphBox: {
    width: 28,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolTextGlyph: {
    borderWidth: 1.5,
    borderRadius: 4,
    paddingHorizontal: 3,
    height: 18,
    justifyContent: 'center',
  },
  toolTextGlyphText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  toolCaption: {
    marginTop: 3,
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  toolOnBar: {
    marginTop: 4,
    width: 14,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'transparent',
  },
  roundBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundBtnActive: {
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    borderColor: ACCENT,
  },
  roundBtnInner: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundBtnText: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  roundBtnTextActive: {
    color: ACCENT,
  },
  roundBtnDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  qualityBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(14, 16, 20, 0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityBtnInner: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qualityRes: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  qualityFps: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 9,
    fontWeight: '700',
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  resetModalBtn: {
    backgroundColor: 'rgba(255, 69, 58, 0.12)',
    borderColor: 'rgba(255, 69, 58, 0.6)',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  resetModalBtnText: {
    color: '#FF6961',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },

  // Luma histogram
  histogramCard: {
    width: 84,
    height: 40,
    backgroundColor: 'rgba(14, 16, 20, 0.55)',
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 4,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  histBarsContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  histBar: {
    width: 2,
    borderTopLeftRadius: 1,
    borderTopRightRadius: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
  },
  histBarClipped: {
    backgroundColor: '#FF453A',
  },

  // Side rails
  leftFloatingColumn: {
    justifyContent: 'center',
  },
  zoomStepperContainer: {
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    borderRadius: 12,
    padding: 3,
    gap: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  zoomStepBtn: {
    width: 38,
    height: 36,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomStepBtnActive: {
    backgroundColor: 'rgba(14, 16, 20, 0.85)',
    borderWidth: 1,
    borderColor: ACCENT,
  },
  zoomStepText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  zoomStepTextActive: {
    color: ACCENT,
    fontSize: 11.5,
  },

  // Quick dial
  quickDialContainer: {
    backgroundColor: 'rgba(14, 14, 16, 0.95)',
    borderRadius: 16,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.lineStrong,
  },
  quickDialScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 6,
  },
  dialUnitChip: {backgroundColor: 'transparent', borderWidth: 1, borderColor: ACCENT},
  dialUnitText: {color: ACCENT, letterSpacing: 0.5},
  dialOptionChip: {
    minWidth: 48,
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: theme.surface3,
  },
  dialOptionChipActive: {
    backgroundColor: ACCENT,
  },
  dialOptionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  dialOptionTextActive: {
    color: '#121212',
  },

  // Telemetry
  telemetryBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(14, 16, 20, 0.6)',
    borderRadius: 16,
    padding: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  telemetrySection: {
    flex: 1,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  telemetrySectionOpen: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  telemetrySectionInner: {
    width: 50,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  telemetryLabel: {
    color: 'rgba(255, 255, 255, 0.45)',
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 3,
  },
  telemetryLabelActive: {
    color: ACCENT,
  },
  telemetryValue: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    maxWidth: 50,
  },
  telemetryValueManual: {
    color: ACCENT,
  },

  // Looks drawer
  filterStripContainer: {
    backgroundColor: 'rgba(14, 14, 16, 0.95)',
    borderRadius: 16,
    paddingTop: 10,
    paddingBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.lineStrong,
  },
  filterStripLocked: {
    opacity: 0.45,
  },
  filterNotice: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 11,
    paddingHorizontal: 14,
    paddingBottom: 6,
  },
  categoryScrollWrap: {
    flexGrow: 0,
  },
  categoryScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 8,
  },
  categoryChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 9,
    backgroundColor: theme.surface3,
  },
  categoryChipActive: {
    backgroundColor: theme.selected,
  },
  categoryChipText: {
    color: theme.textDim,
    fontSize: 12,
    fontWeight: '700',
  },
  categoryChipTextActive: {
    color: '#000000',
    fontWeight: '800',
  },
  filterCardsScroll: {
    paddingHorizontal: 10,
    gap: 8,
  },
  filterCard: {
    width: 60,
    alignItems: 'center',
  },
  filterCardThumbnail: {
    width: 58,
    height: 58,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  filterCardThumbSelected: {
    borderColor: ACCENT,
  },
  filterThumbImage: {
    width: '100%',
    height: '100%',
  },
  ratioChips: {
    flexDirection: 'row',
    gap: 6,
  },
  ratioChip: {
    width: 54,
    height: 56,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: theme.surface3,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  ratioChipOn: {
    borderColor: ACCENT,
    backgroundColor: theme.primarySoft,
  },
  ratioShape: {
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.55)',
    borderRadius: 2,
  },
  ratioShapeFull: {
    width: 16,
    height: 22,
    borderStyle: 'dashed',
  },
  ratioShapeOn: {
    borderColor: ACCENT,
  },
  ratioChipText: {
    color: theme.textDim,
    fontSize: 11,
    fontWeight: '800',
  },
  ratioChipTextOn: {
    color: ACCENT,
  },
  ratioNote: {
    color: theme.textFaint,
    fontSize: 11,
    lineHeight: 15,
  },
  frameBadges: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    gap: 6,
    zIndex: 15,
  },
  frameBadge: {
    minWidth: 48,
    height: 28,
    paddingHorizontal: 9,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  // Held sideways the label is turned on its side: a square keeps it inside.
  frameBadgeSideways: {
    width: 48,
    height: 48,
    minWidth: 0,
    paddingHorizontal: 0,
    borderRadius: 12,
  },
  frameBadgeOn: {
    borderColor: ACCENT,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  frameBadgeText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    fontVariant: ['tabular-nums'],
  },
  frameBadgeTextOn: {
    color: ACCENT,
  },
  matte: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 0, 0, 0.82)',
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  cinePanel: {
    backgroundColor: 'rgba(10, 10, 12, 0.86)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  cineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  cineLabel: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
    width: 46,
  },
  cineChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
  },
  cineChipOn: {
    backgroundColor: ACCENT,
  },
  cineChipRec: {
    backgroundColor: '#E5252A',
  },
  cineChipGuide: {
    backgroundColor: ACCENT,
    flex: 1,
    alignItems: 'center',
  },
  cineChipPlay: {
    backgroundColor: 'rgba(255, 181, 52, 0.22)',
  },
  cineChipText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  cineChipTextOn: {
    color: '#121212',
  },
  sheetCard: {
    backgroundColor: theme.surface2,
    borderRadius: theme.radius,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.line,
  },
  sheetRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 12, minHeight: 52},
  sheetRowDivider: {borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.line},
  sheetRowLabel: {color: theme.text, fontSize: 15, fontWeight: '600'},
  sheetRowDesc: {color: theme.textDim, fontSize: 12, marginTop: 2},
  radio: {width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: theme.lineStrong, alignItems: 'center', justifyContent: 'center'},
  radioOn: {borderColor: theme.accent},
  radioDot: {width: 10, height: 10, borderRadius: 5, backgroundColor: theme.accent},
  posePanelWrap: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    zIndex: 25,
  },
  posePanel: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    zIndex: 25,
    gap: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.66)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 181, 52, 0.5)',
  },
  poseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  poseSeg: {
    flexDirection: 'row',
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 10,
    padding: 2,
  },
  poseSegBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
    borderRadius: 8,
  },
  poseSegBtnActive: {
    backgroundColor: ACCENT,
  },
  poseSegText: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  poseSegTextActive: {
    color: '#121212',
  },
  poseLabel: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  poseStep: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  poseStepText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginTop: -1,
  },
  poseValue: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    minWidth: 34,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  poseChipText: {
    color: ACCENT,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  poseChipAction: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  filterSwatchBand: {
    flex: 1,
  },
  filterCardName: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'center',
    width: 60,
  },
  filterCardNameSelected: {
    color: ACCENT,
    fontWeight: '800',
  },

  // Mode switcher
  modeBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    paddingTop: 2,
  },
  modePill: {
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  modeText: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  modeTextSelected: {
    color: ACCENT,
  },
  modeIndicator: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 4,
    backgroundColor: 'transparent',
  },
  modeIndicatorActive: {
    backgroundColor: ACCENT,
  },

  // Capture deck
  bottomDeck: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 2,
  },
  galleryThumbnailBtn: {
    width: 52,
    height: 52,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    overflow: 'hidden',
    backgroundColor: 'rgba(14, 16, 20, 0.6)',
  },
  galleryThumbnailInner: {
    flex: 1,
  },
  galleryThumbnailImg: {
    width: '100%',
    height: '100%',
  },
  galleryPlaceholderBox: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  galleryVideoBadge: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryVideoTriangle: {
    marginLeft: 2,
    width: 0,
    height: 0,
    borderTopWidth: 4,
    borderBottomWidth: 4,
    borderLeftWidth: 6,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderLeftColor: '#FFFFFF',
  },
  shutterOuterRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuterRingRecording: {
    borderColor: 'rgba(255, 255, 255, 0.9)',
  },
  shutterPressed: {
    transform: [{scale: 0.94}],
  },
  shutterBusy: {
    opacity: 0.6,
  },
  shutterVideoInner: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#FF3B30',
  },
  shutterInnerWrap: {
    width: 62,
    height: 62,
  },
  shutterLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  modeFadeOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    zIndex: 28,
  },
  shutterPhotoInner: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#FFFFFF',
  },
  recordingSquare: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: '#FF3B30',
  },
  flipCameraBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(14, 16, 20, 0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flipIconWrap: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flipCameraIcon: {
    fontSize: 24,
    color: '#FFFFFF',
    fontWeight: '400',
  },

  // Post-Shot Cinema Review & LUT Studio Modal
  postShotModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'flex-end',
  },
  postShotModalContent: {
    backgroundColor: '#0c0f14',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: ACCENT,
    padding: 16,
    maxHeight: '90%',
  },
  postShotHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  postShotHeaderTitleCol: {
    flex: 1,
  },
  postShotTitle: {
    color: ACCENT,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 1,
  },
  postShotSubtitle: {
    color: '#8995a0',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
  postShotCloseBtn: {
    backgroundColor: '#1e2630',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  postShotCloseText: {
    color: '#C0C0C0',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  postShotPreviewArea: {
    marginBottom: 12,
  },
  postShotMediaWrap: {
    height: 180,
    backgroundColor: '#000000',
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: '#263342',
  },
  postShotVideo: {
    width: '100%',
    height: '100%',
  },
  postShotImage: {
    width: '100%',
    height: '100%',
  },
  postShotPreviewBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 55, 0.5)',
  },
  postShotPreviewBadgeText: {
    color: ACCENT,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  postShotCompareRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  compareBtn: {
    flex: 1,
    backgroundColor: '#171e26',
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#263342',
  },
  compareBtnActive: {
    backgroundColor: '#2b2313',
    borderColor: ACCENT,
  },
  compareBtnText: {
    color: '#83919e',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  compareBtnTextActive: {
    color: ACCENT,
  },
  postShotSectionTitle: {
    color: ACCENT,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.8,
    marginVertical: 6,
  },
  lutScrollContainer: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  lutCard: {
    width: 140,
    backgroundColor: '#161c24',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#263342',
  },
  lutCardActive: {
    backgroundColor: '#262013',
    borderColor: ACCENT,
  },
  lutCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  lutSwatch: {
    width: 24,
    height: 14,
    borderRadius: 3,
    overflow: 'hidden',
    position: 'relative',
  },
  lutSwatchHalf: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: '50%',
  },
  lutCategoryText: {
    color: '#6e7b88',
    fontSize: 7,
    fontWeight: '800',
  },
  lutCardTitle: {
    color: '#d6dde4',
    fontSize: 11,
    fontWeight: '900',
    marginBottom: 3,
  },
  lutCardTitleActive: {
    color: ACCENT,
  },
  lutCardDesc: {
    color: '#7a8794',
    fontSize: 8,
    lineHeight: 11,
  },
  lutIntensityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 10,
  },
  lutIntensityLabel: {
    color: '#8995a0',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  lutIntensityChips: {
    flexDirection: 'row',
    gap: 6,
  },
  intensityChip: {
    backgroundColor: '#161c24',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#263342',
  },
  intensityChipActive: {
    backgroundColor: '#2b2313',
    borderColor: ACCENT,
  },
  intensityText: {
    color: '#83919e',
    fontSize: 9,
    fontWeight: '800',
  },
  intensityTextActive: {
    color: ACCENT,
  },
  postShotActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  oneGoSaveBtn: {
    flex: 1,
    backgroundColor: ACCENT,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  oneGoSaveText: {
    color: '#080b0e',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  postShotResetBtn: {
    flex: 1,
    backgroundColor: '#1C1C1E',
    borderWidth: 1,
    borderColor: '#3A3A3C',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postShotResetText: {
    color: '#E5E5EA',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  resetAllBtn: {
    backgroundColor: '#2C1B1B',
    borderWidth: 1,
    borderColor: '#8B2C2C',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetAllBtnText: {
    color: '#FF6B6B',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
  },

  // Toast
  toastContainer: {
    backgroundColor: 'rgba(18, 18, 18, 0.92)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#F4B400',
    maxWidth: '100%',
  },
  toastText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
    textAlign: 'center',
  },

  // Modals
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  modalItemText: {
    flexShrink: 1,
    paddingRight: 8,
  },
  modalCard: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: '#161616',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 16,
    letterSpacing: 0.5,
  },
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  modalItemSelected: {
    backgroundColor: 'rgba(244, 180, 0, 0.08)',
  },
  modalItemLabel: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  modalItemLabelSelected: {
    color: '#F4B400',
  },
  modalItemDesc: {
    color: '#888888',
    fontSize: 12,
    marginTop: 2,
  },
  modalCheck: {
    color: '#F4B400',
    fontSize: 18,
    fontWeight: '800',
  },

  // Settings & Grid Row Styles
  settingsSectionHeader: {
    marginTop: 14,
    marginBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
    paddingBottom: 4,
  },
  settingsSectionTitle: {
    color: '#F4B400',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  gridRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.05)',
  },
  gridRowItemSelected: {
    backgroundColor: 'rgba(244, 180, 0, 0.08)',
  },
  gridRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  gridRowIcon: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: '#AAAAAA',
    width: 46,
    textAlign: 'center',
    marginRight: 12,
  },
  gridRowIconSelected: {
    color: '#F4B400',
  },
  gridRowLabel: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  gridRowLabelSelected: {
    color: '#F4B400',
  },
  gridRowDesc: {
    color: '#777777',
    fontSize: 11,
    marginTop: 2,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  settingLabel: {
    flexShrink: 1,
    paddingRight: 8,
    color: '#DDDDDD',
    fontSize: 14,
    fontWeight: '600',
  },
  toggleBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  toggleBtnActive: {
    backgroundColor: '#F4B400',
  },
  toggleText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  toggleTextActive: {
    color: '#000000',
  },
  timerChipRow: {
    flexDirection: 'row',
    flexShrink: 0,
  },
  timerChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginLeft: 6,
  },
  timerChipActive: {
    backgroundColor: '#F4B400',
  },
  timerChipText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  timerChipTextActive: {
    color: '#000000',
  },
});
