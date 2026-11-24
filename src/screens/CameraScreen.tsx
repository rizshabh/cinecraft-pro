import React, {useCallback, useEffect, useMemo, useState, useRef} from 'react';
import {
  View, Text, Pressable, StyleSheet, ScrollView,
  PermissionsAndroid, Platform, StatusBar,
  useWindowDimensions, Animated, Image, Modal, FlatList,
  PanResponder,
  type LayoutChangeEvent,
} from 'react-native';
import Video from 'react-native-video';
import {
  CameraAPI,
  subscribeCameraTelemetry, type CameraTelemetry,
  subscribeFrameAnalysis, type FrameAnalysis,
  subscribeHorizon, type HorizonReading,
} from '../native/CameraNative';
import {NativeCameraPreview} from '../components/NativeCameraPreview';
import type {CameraCapabilities} from '../types/camera';
import {
  CAPCUT_FILTER_PRESETS,
  FILTER_CATEGORIES,
  isNeutralFilter,
  type FilterPreset,
  type FilterCategory,
} from '../camera/filterPresets';
import {buildToneCurves, type ToneCurves} from '../camera/filterGrade';
import {
  CINEMA_LUT_PRESETS,
  type CinemaLutPreset,
} from '../camera/lutPresets';
import {
  CINEMA_LOG_PROFILES,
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

// Shutter Speed Presets (ms)
const SHUTTER_OPTIONS = [
  {label: 'AUTO', value: null},
  {label: '1/24', value: 41.66},
  {label: '1/30', value: 33.33},
  {label: '1/48', value: 20.83},
  {label: '1/60', value: 16.66},
  {label: '1/120', value: 8.33},
  {label: '1/250', value: 4.0},
  {label: '1/500', value: 2.0},
  {label: '1/1000', value: 1.0},
  {label: '1/2000', value: 0.5},
];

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

// Tone curves are deterministic per filter, so build each one once.
const TONE_CURVE_CACHE = new Map<string, ToneCurves>();
function getToneCurves(filter: FilterPreset): ToneCurves {
  let curves = TONE_CURVE_CACHE.get(filter.id);
  if (!curves) {
    curves = buildToneCurves(filter.grade);
    TONE_CURVE_CACHE.set(filter.id, curves);
  }
  return curves;
}

const ACCENT = '#FFC53D';
const RETICLE = 64;
const SENSOR_UI_INTERVAL_MS = 400; // throttle native events to 2.5 FPS for silky smooth JS event loop

type FlashMode = 'off' | 'auto' | 'on' | 'torch';
type CaptureMode = 'photo' | 'video';
type TelemetryParam = 'iso' | 'shutter' | 'ev' | 'wb' | 'focus';
type CapturedMedia = {uri: string; isVideo: boolean; durationMs?: number};
type RoundButtonOptions = {
  active?: boolean;
  disabled?: boolean;
  /** Small status dot colour shown under the label. */
  dot?: string;
  /** Accessibility label (defaults to the visible label). */
  a11y?: string;
  onLongPress?: () => void;
};

export interface CameraScreenProps {
  onOpenEditor?: (uri: string | null, durationMs?: number, lutId?: string) => void;
}

export function CameraScreen({onOpenEditor}: CameraScreenProps = {}) {
  const {width, height} = useWindowDimensions();
  const isLandscape = width > height;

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
  const [aeLocked, setAeLocked] = useState(false);
  const [focusMode, setFocusMode] = useState<'af' | 'mf'>('af');

  // Cinema LUT preview (applied later in the editor)
  const [selectedLut, setSelectedLut] = useState<CinemaLutPreset>(CINEMA_LUT_PRESETS[0]);
  const appliedLutRef = useRef<CinemaLutPreset>(CINEMA_LUT_PRESETS[0]);
  const [postShotReviewVisible, setPostShotReviewVisible] = useState<boolean>(false);
  const [postShotCompareMode, setPostShotCompareMode] = useState<'lut' | 'log'>('lut');
  const [postShotLutIntensity, setPostShotLutIntensity] = useState<number>(1.0);
  const [postShotMedia, setPostShotMedia] = useState<CapturedMedia | null>(null);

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
  const [manualWbKelvin, setManualWbKelvin] = useState<number | null>(null);
  const [manualFocus, setManualFocus] = useState<number | null>(null);
  const [exposureComp, setExposureComp] = useState<number>(0);
  const [zoomFactor, setZoomFactor] = useState(1);
  const zoomFactorRef = useRef(1);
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
  const zoomFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
  const [horizonPitch, setHorizonPitch] = useState(0);

  // Interactive Focus Box Reticle
  const [focusBox, setFocusBox] = useState<{x: number; y: number} | null>(null);
  const focusBoxAnim = useRef(new Animated.Value(1)).current;
  const [vfSize, setVfSize] = useState({w: 0, h: 0});
  const onViewfinderLayout = useCallback((e: LayoutChangeEvent) => {
    const {width: w, height: h} = e.nativeEvent.layout;
    setVfSize(cur => (cur.w === w && cur.h === h ? cur : {w, h}));
  }, []);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const toastSeqRef = useRef(0);

  // Recent Media & Toast
  const [lastMedia, setLastMedia] = useState<CapturedMedia | null>(null);
  const thumbScaleAnim = useRef(new Animated.Value(1)).current;
  // Pops the gallery thumbnail when a new shot lands
  const bumpThumbnail = useCallback(() => {
    thumbScaleAnim.setValue(0.6);
    Animated.spring(thumbScaleAnim, {toValue: 1, friction: 5, tension: 120, useNativeDriver: true}).start();
  }, [thumbScaleAnim]);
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

    // Check for 8K UHD (7680x4320 or sensor formats >= 31 MP)
    const has8K = formats.some(f => (f.width >= 7680 && f.height >= 4320) || (f.width * f.height >= 31_000_000));
    const formats8K = formats.filter(f => (f.width >= 7680 && f.height >= 4320) || (f.width * f.height >= 31_000_000));
    const maxFps8K = formats8K.reduce((m, f) => Math.max(m, f.maxFps), 30);
    if (has8K) {
      if (maxFps8K >= 30) {
        list.push({label: '8K 30', width: 7680, height: 4320, fps: 30, desc: 'Ultra Cinema 8K 30fps Master (100 Mbps)', bitrate: 100_000_000});
      }
      list.push({label: '8K 24', width: 7680, height: 4320, fps: 24, desc: 'Ultra Cinema 8K 24fps Film Native (85 Mbps)', bitrate: 85_000_000});
    }

    // Check for DCI 4K Cinema Scope (4096x2160)
    const hasDCI4K = formats.some(f => f.width >= 4096 && f.height >= 2160);
    if (hasDCI4K) {
      list.push({label: 'DCI 4K 24', width: 4096, height: 2160, fps: 24, desc: 'DCI 4K 24fps Cinema Scope Native (55 Mbps)', bitrate: 55_000_000});
    }

    // Check for 4K Ultra HD (3840x2160)
    const has4K = formats.some(f => f.width >= 3840 && f.height >= 2160);
    const formats4K = formats.filter(f => f.width >= 3840 && f.height >= 2160);
    const maxFps4K = formats4K.reduce((m, f) => Math.max(m, f.maxFps), 30);
    if (has4K) {
      if (maxFps4K >= 120) {
        list.push({label: '4K 120', width: 3840, height: 2160, fps: 120, desc: 'Ultra HD 120fps Cinema HFR (85 Mbps)', bitrate: 85_000_000});
      }
      if (maxFps4K >= 60) {
        list.push({label: '4K 60', width: 3840, height: 2160, fps: 60, desc: 'Ultra HD 60fps Cinema Master (60 Mbps)', bitrate: 60_000_000});
      }
      list.push({label: '4K 30', width: 3840, height: 2160, fps: 30, desc: 'Ultra HD 30fps Cinema 4K (45 Mbps)', bitrate: 45_000_000});
      list.push({label: '4K 24', width: 3840, height: 2160, fps: 24, desc: 'Ultra HD 24fps Film Native (40 Mbps)', bitrate: 40_000_000});
    }

    // Check for 1080p Full HD (1920x1080)
    const has1080p = formats.some(f => f.width >= 1920 && f.height >= 1080);
    const formats1080p = formats.filter(f => f.width >= 1920 && f.height >= 1080);
    const maxFps1080p = formats1080p.reduce((m, f) => Math.max(m, f.maxFps), 30);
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
    const has720p = formats.some(f => f.width >= 1280 && f.height >= 720);
    const formats720p = formats.filter(f => f.width >= 1280 && f.height >= 720);
    const maxFps720p = formats720p.reduce((m, f) => Math.max(m, f.maxFps), 30);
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
      setSelectedQuality(hardwareQualityProfiles[0]);
    }
  }, [hardwareQualityProfiles]);

  // Pulsing REC indicator while recording
  const recDotAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!recording) {
      recDotAnim.setValue(1);
      return;
    }
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(recDotAnim, {toValue: 0.2, duration: 600, useNativeDriver: true}),
        Animated.timing(recDotAnim, {toValue: 1, duration: 600, useNativeDriver: true}),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [recording, recDotAnim]);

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
      const now = Date.now();
      if (now - last < SENSOR_UI_INTERVAL_MS) return;
      last = now;
      if (!selectedCamera || data.cameraId === selectedCamera) setTelemetry(data);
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
        setHorizonRoll(roll);
        setHorizonPitch(pitch);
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

    // Looks are rendered in-camera as tone curves. LOG owns the tone curve, and neutral looks keep the ISP untouched.
    const toneCurve = isLog || isNeutralFilter(f) || Object.keys(f.grade).length === 0 ? null : getToneCurves(f);

    try {
      // Explicit "unset" sentinels (0 / -1) so the native side clears previous manual values.
      await CameraAPI.setManualControls({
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

  // Flash: video toggles the torch; photo cycles off -> auto -> on -> torch
  const cycleFlash = async () => {
    const next: FlashMode = captureMode === 'video'
      ? (flashMode === 'off' ? 'torch' : 'off')
      : flashMode === 'off' ? 'auto'
        : flashMode === 'auto' ? 'on'
        : flashMode === 'on' ? 'torch' : 'off';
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

  // Hardware capabilities of the active camera
  const currentCamera = useMemo(
    () => capabilities?.cameras.find(c => c.id === selectedCamera) ?? capabilities?.cameras[0],
    [capabilities, selectedCamera],
  );
  // In-camera looks and LOG need a CONTRAST_CURVE tone map (Android Camera2)
  const toneCurveSupported = Platform.OS === 'android' && currentCamera?.supportsToneCurve !== false;
  const supportedEffects = currentCamera?.supportedEffects;
  const canRenderFilter = useCallback((filter: FilterPreset) => {
    if (isNeutralFilter(filter)) return true;
    if (Platform.OS !== 'android') return false;
    if (filter.nativeParams.filterEffect !== 'none') {
      // Hardware colour effect (mono/sepia/...): must be in the camera's supported list
      return !supportedEffects || supportedEffects.includes(filter.nativeParams.filterEffect);
    }
    return toneCurveSupported;
  }, [supportedEffects, toneCurveSupported]);

  // Zoom range reported by the camera (CONTROL_ZOOM_RATIO_RANGE); UI zoom is capped at 10x
  const minZoom = currentCamera?.minZoomFactor ?? 1;
  const maxZoom = Math.min(10, Math.max(1, currentCamera?.maxZoomFactor ?? 8));
  const zoomStops = useMemo(() => {
    const stops: number[] = [];
    if (minZoom <= 0.6) stops.push(0.5);
    stops.push(1);
    if (maxZoom >= 2) stops.push(2);
    if (maxZoom >= 3) stops.push(3);
    if (maxZoom >= 5) stops.push(5);
    return stops.reverse();
  }, [minZoom, maxZoom]);

  // Switching lenses starts again at 1x with focus reset
  useEffect(() => {
    zoomFactorRef.current = 1;
    setZoomFactor(1);
    setFocusBox(null);
  }, [selectedCamera]);

  // Zoom Quick Switch / Pinch Zoom: Works during preview & recording.
  // Native zoom calls are throttled to ~30 Hz with a trailing flush so the final value always lands.
  const selectZoom = useCallback(async (factor: number) => {
    const clamped = Math.max(minZoom, Math.min(maxZoom, Math.round(factor * 10) / 10));
    zoomFactorRef.current = clamped;
    const flush = () => {
      lastZoomCallRef.current = Date.now();
      zoomFlushTimerRef.current = null;
      const z = zoomFactorRef.current;
      setZoomFactor(z);
      CameraAPI.setZoom(z).catch(() => {});
    };
    if (Date.now() - lastZoomCallRef.current > 33) {
      if (zoomFlushTimerRef.current) {
        clearTimeout(zoomFlushTimerRef.current);
        zoomFlushTimerRef.current = null;
      }
      flush();
    } else if (!zoomFlushTimerRef.current) {
      zoomFlushTimerRef.current = setTimeout(flush, 34);
    }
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
        setFocusBox({x: pageX, y: pageY});
        focusBoxAnim.stopAnimation();
        focusBoxAnim.setValue(1.4);
        Animated.spring(focusBoxAnim, {
          toValue: 1.0,
          friction: 6,
          tension: 45,
          useNativeDriver: true,
        }).start();

        if (vfSize.w > 0 && vfSize.h > 0) {
          const normX = Math.max(0, Math.min(1, pageX / vfSize.w));
          const normY = Math.max(0, Math.min(1, pageY / vfSize.h));
          CameraAPI.triggerTapToFocus(normX, normY).catch(() => {});
        }
      }
    },
  }), [vfSize, selectZoom, showDynamicZoom, minZoom]);

  // Filter Selection: tapping the active look again returns to Original
  const handleSelectFilter = async (filter: FilterPreset) => {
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
        setLastMedia({uri: result.uri ?? result.galleryUri, isVideo: false});
        appliedLutRef.current = selectedLut;
        bumpThumbnail();
        if (result.galleryError) showToast('Saved to app storage (gallery unavailable)');
      } catch (e: any) {
        showToast(`Capture failed: ${e?.message ?? 'Error taking photo'}`);
      } finally {
        setBusy(false);
      }
    } else {
      // VIDEO RECORDING
      if (recording) {
        try {
          const result = await CameraAPI.stopRecording();
          const durationMs = result.durationMs ?? recordingSeconds * 1000;
          setRecording(false);
          setLastMedia({uri: result.uri ?? result.galleryUri, isVideo: true, durationMs});
          appliedLutRef.current = selectedLut;
          bumpThumbnail();
          showToast(`Saved · ${formatTimer(Math.round(durationMs / 1000))}`);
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
            // HDR recording is not implemented on Android yet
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

  // Luminance histogram: native bins re-binned to <= 32 bars, sqrt-scaled; edge bars turn red when clipping
  const histogramBars = useMemo(() => {
    const hist = frameAnalysis?.histogram;
    if (!hist || hist.length === 0) return null;
    const count = Math.min(32, hist.length);
    const step = hist.length / count;
    const bins: number[] = [];
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++) {
        sum += hist[j] ?? 0;
      }
      bins.push(sum);
    }
    const peak = Math.max(1, ...bins);
    return bins.map((value, i) => {
      const clipped = (i === 0 || i === count - 1) && value / peak > 0.35;
      return (
        <View
          key={`bar-${i}`}
          style={[
            styles.histBar,
            {height: `${Math.max(3, Math.sqrt(value / peak) * 100)}%`},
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

  // Round glass control button used by the top bar and the side rail
  const renderRoundButton = (label: string, onPress: () => void, opts: RoundButtonOptions = {}) => (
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
        pressed && styles.pressedScale,
        opts.disabled && styles.disabledBtn,
      ]}
    >
      <Animated.View style={[styles.roundBtnInner, uiRotateStyle]}>
        <Text numberOfLines={1} style={[styles.roundBtnText, opts.active && styles.roundBtnTextActive]}>
          {label}
        </Text>
      </Animated.View>
      {opts.dot ? <View style={[styles.roundBtnDot, {backgroundColor: opts.dot}]} /> : null}
    </Pressable>
  );

  // "4K 30" -> resolution "4K" + frame rate "30"
  const qualityParts = selectedQuality.label.split(' ');
  const qualityRes = qualityParts.slice(0, -1).join(' ') || selectedQuality.label;
  const qualityFps = qualityParts.length > 1 ? qualityParts[qualityParts.length - 1] : '';
  const isLevel = Math.abs(horizonRoll) <= 0.8;
  const filterActive = !isNeutralFilter(activeFilter);

  // ── Top bar: one row of round controls ──
  const topBar = (
    <View style={styles.topBarRow}>
      {renderRoundButton(
        flashMode === 'torch' ? 'TORCH' : flashMode === 'on' ? 'ON' : flashMode === 'auto' ? 'AUTO' : 'FLASH',
        cycleFlash,
        {active: flashMode !== 'off', a11y: `Flash ${flashMode}`, disabled: !currentCamera?.supportsFlash},
      )}

      {/* Quality / Resolution & FPS */}
      <Pressable
        onPress={() => setQualityModalOpen(true)}
        disabled={recording}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`Video format ${selectedQuality.label}`}
        style={({pressed}) => [styles.qualityBtn, pressed && styles.pressedScale, recording && styles.disabledBtn]}
      >
        <Animated.View style={[styles.qualityBtnInner, uiRotateStyle]}>
          <Text numberOfLines={1} style={styles.qualityRes}>{qualityRes}</Text>
          {qualityFps ? <Text numberOfLines={1} style={styles.qualityFps}>{qualityFps}</Text> : null}
        </Animated.View>
      </Pressable>

      {/* HDR video is not implemented on Android yet */}
      {Platform.OS !== 'android' && renderRoundButton('HDR', toggleHdr, {active: hdrActive, disabled: recording})}

      {renderRoundButton('LOG', toggleLog, {
        active: logActive,
        onLongPress: cycleLogProfile,
        disabled: recording,
        a11y: 'Log profile',
      })}

      {renderRoundButton(
        'LEVEL',
        () => {
          const next = !levelActive;
          setLevelActive(next);
          showToast(next ? 'Level on' : 'Level off');
        },
        {active: levelActive, dot: levelActive ? (isLevel ? '#34E37A' : ACCENT) : undefined, a11y: 'Electronic level'},
      )}

      {renderRoundButton(GRID_OPTIONS.find(g => g.type === gridType)?.icon ?? 'GRID', cycleGrid, {
        active: gridType !== 'off',
        a11y: 'Composition grid',
      })}

      {renderRoundButton('LOOK', () => setFilterDrawerOpen(v => !v), {
        active: filterDrawerOpen || filterActive,
        dot: filterActive ? ACCENT : undefined,
        a11y: 'Filters',
      })}

      {renderRoundButton('•••', () => setSettingsModalOpen(true), {a11y: 'Settings'})}
    </View>
  );

  // ── Telemetry bar ──
  const shutterValue = manualShutterMs
    ? `1/${Math.round(1000 / manualShutterMs)}`
    : telemetry?.exposureMs
    ? telemetry.exposureMs >= 1000
      ? `${(telemetry.exposureMs / 1000).toFixed(1)}"`
      : `1/${Math.round(1000 / telemetry.exposureMs)}`
    : '—';

  const telemetryItems: {param: TelemetryParam; label: string; value: string; manual: boolean}[] = [
    {param: 'iso', label: 'ISO', value: String(manualIso ?? telemetry?.iso ?? '—'), manual: manualIso !== null},
    {param: 'shutter', label: 'SHUTTER', value: shutterValue, manual: manualShutterMs !== null},
    {
      param: 'ev',
      label: 'EV',
      value: exposureComp > 0 ? `+${exposureComp.toFixed(1)}` : exposureComp.toFixed(1),
      manual: exposureComp !== 0,
    },
    {param: 'wb', label: 'WB', value: manualWbKelvin ? `${manualWbKelvin}K` : 'AWB', manual: manualWbKelvin !== null},
    {
      param: 'focus',
      label: 'FOCUS',
      value: manualFocus !== null ? (manualFocus === 0 ? '∞' : `${Math.round(manualFocus * 100)}%`) : 'AF',
      manual: manualFocus !== null,
    },
  ];

  const telemetryBar = (
    <View style={styles.telemetryBar}>
      {telemetryItems.map(item => {
        const open = activeTelemetryParam === item.param;
        return (
          <Pressable
            key={item.param}
            onPress={() => handleTelemetryTap(item.param)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`${item.label} ${item.value}`}
            accessibilityState={{expanded: open}}
            style={({pressed}) => [styles.telemetrySection, open && styles.telemetrySectionOpen, pressed && styles.pressedDim]}
          >
            <Animated.View style={[styles.telemetrySectionInner, uiRotateStyle]}>
              <Text numberOfLines={1} style={[styles.telemetryLabel, open && styles.telemetryLabelActive]}>
                {item.label}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.telemetryValue, item.manual && styles.telemetryValueManual]}
              >
                {item.value}
              </Text>
            </Animated.View>
          </Pressable>
        );
      })}
    </View>
  );

  // ── Quick dial options for the selected telemetry parameter ──
  const dialOptions: {label: string; value: number | null}[] | null =
    activeTelemetryParam === 'iso' ? ISO_OPTIONS :
    activeTelemetryParam === 'shutter' ? SHUTTER_OPTIONS :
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
    <View style={styles.viewfinder} onLayout={onViewfinderLayout} {...viewfinderPanResponder.panHandlers}>
      <View style={StyleSheet.absoluteFill}>
        {selectedCamera ? (
          <NativeCameraPreview
            style={StyleSheet.absoluteFill}
            cameraId={selectedCamera}
            zebraThreshold={zebrasActive ? 220 : 255}
            focusThreshold={peakingActive ? 30 : 100}
          />
        ) : (
          <View style={styles.loadingContainer}>
            <Text style={styles.loadingText}>Opening Pro Camera…</Text>
          </View>
        )}

        {renderCompositionGrid()}

        {levelActive && (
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
              <View
                style={[
                  styles.dynamicZoomBarFill,
                  {width: `${Math.min(100, ((dynamicZoomDisplay - minZoom) / Math.max(0.1, maxZoom - minZoom)) * 100)}%`},
                ]}
              />
            </View>
          </View>
        )}

        {/* Focus reticle: follows taps (clamped inside the viewfinder) */}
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

  // ── Floating HUD Middle: status badges, histogram, AF/AE controls, zoom ──
  const hudMiddleView = (
    <View style={styles.hudMiddleRoot} pointerEvents="box-none">
      {/* Status badges (left) & histogram (right) */}
      <View style={styles.hudTop} pointerEvents="box-none">
        <View style={styles.hudBadgeColumn} pointerEvents="none">
          {recording && (
            <View style={styles.recBadge}>
              <Animated.View style={[styles.recDot, {opacity: recDotAnim}]} />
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

      {/* Middle side controls: AF/AE on left, zoom steps on right */}
      <View style={styles.hudMiddle} pointerEvents="box-none">
        <View style={styles.leftFloatingColumn} pointerEvents="box-none">
          {renderRoundButton(focusMode === 'mf' ? 'MF' : 'AF', toggleFocusMode, {
            active: focusMode === 'mf',
            a11y: 'Focus mode',
          })}
          <View style={{height: 10}} />
          {renderRoundButton(aeLocked ? 'AE-L' : 'AE', toggleAeLock, {active: aeLocked, a11y: 'Exposure lock'})}
        </View>

        <View style={{flex: 1}} pointerEvents="none" />

        <View style={styles.zoomStepperContainer} pointerEvents="auto">
          {zoomStops.map(step => {
            // A stop is active while the zoom sits between it and the next larger stop
            const nextStop = zoomStops[zoomStops.indexOf(step) - 1] ?? Infinity;
            const isActive = zoomFactor >= step - 0.05 && zoomFactor < nextStop - 0.05;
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
                  selectZoom(step);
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

      {/* Floating Centered Toast Overlay */}
      {toastMessage && (
        <View pointerEvents="none" style={styles.toastOverlay}>
          <Animated.View style={[styles.toastContainer, {opacity: toastOpacity}, uiRotateStyle]}>
            <Text numberOfLines={2} style={styles.toastText}>{toastMessage}</Text>
          </Animated.View>
        </View>
      )}
    </View>
  );

  // ── Mode bar ──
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
            onPress={() => {
              if (mode === captureMode) return;
              setCaptureMode(mode);
              // Photo flash modes don't apply to video; the torch is the video light
              if (mode === 'video' && (flashMode === 'on' || flashMode === 'auto')) {
                setFlashMode('off');
                syncManualControls({flash: 'off'});
              }
            }}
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
          if (lastMedia) {
            appliedLutRef.current = selectedLut;
            setPostShotMedia(lastMedia);
            setPostShotReviewVisible(true);
          } else {
            showToast('Shots are saved to your gallery');
          }
        }}
        style={({pressed}) => [styles.galleryThumbnailBtn, pressed && styles.pressedScale, recording && styles.disabledBtn]}
      >
        <Animated.View
          style={[styles.galleryThumbnailInner, {transform: [...uiRotateStyle.transform, {scale: thumbScaleAnim}]}]}
        >
          {lastMedia ? (
            <>
              {lastMedia.isVideo ? (
                <Video
                  source={{uri: lastMedia.uri}}
                  style={styles.galleryThumbnailImg}
                  resizeMode="cover"
                  paused
                  muted
                />
              ) : (
                <Image source={{uri: lastMedia.uri}} style={styles.galleryThumbnailImg} />
              )}
              {lastMedia.isVideo && (
                <View style={styles.galleryVideoBadge}>
                  <View style={styles.galleryVideoTriangle} />
                </View>
              )}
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
        ) : captureMode === 'photo' ? (
          <Animated.View style={[styles.shutterPhotoInner, uiRotateStyle]} />
        ) : (
          <Animated.View style={[styles.shutterVideoInner, uiRotateStyle]} />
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
          <Text style={styles.flipCameraIcon}>↻</Text>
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


  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* Fullscreen Edge-to-Edge Camera Viewfinder */}
      <View style={StyleSheet.absoluteFill}>
        {viewfinder}
      </View>

      {/* Transparent Floating Pro Camera UI Overlay */}
      <View style={styles.overlayRoot} pointerEvents="box-none">
        <View style={[styles.topBarContainer, {paddingTop: topInset + 4}]} pointerEvents="box-none">
          {topBar}
        </View>

        <View style={styles.overlayMiddle} pointerEvents="box-none">
          {hudMiddleView}
        </View>

        <View style={[styles.bottomPanel, {paddingBottom: bottomInset + 8}]} pointerEvents="box-none">
          {dialOptions && (
            <View style={styles.quickDialContainer}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.quickDialScroll}
              >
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
            </View>
          )}

          {telemetryBar}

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
                      style={styles.categoryChip}
                    >
                      <Text style={[styles.categoryChipText, isCatActive && styles.categoryChipTextActive]}>
                        {cat}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <FlatList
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
                  const renderable = canRenderFilter(item);
                  return (
                    <Pressable
                      onPress={() => handleSelectFilter(item)}
                      disabled={!renderable}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.name} look`}
                      accessibilityState={{selected: isSelected, disabled: !renderable}}
                      style={({pressed}) => [styles.filterCard, pressed && styles.pressedScale, !renderable && styles.disabledBtn]}
                    >
                      <View style={[styles.filterCardThumbnail, isSelected && styles.filterCardThumbSelected]}>
                        {item.swatchColors.map((color, i) => (
                          <View key={i} style={[styles.filterSwatchBand, {backgroundColor: color}]} />
                        ))}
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

          {modeBar}
          {bottomDeck}
        </View>
      </View>

      {/* HARDWARE RESOLUTION & FPS SELECTOR MODAL */}
      <Modal
        visible={qualityModalOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setQualityModalOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setQualityModalOpen(false)}>
          <Pressable style={[styles.modalCard, {paddingBottom: 20 + bottomInset}]} onPress={() => {}}>
            <Text style={styles.modalTitle}>Hardware Video Profiles</Text>
            <ScrollView style={{maxHeight: modalListMax}}>
              {hardwareQualityProfiles.map(prof => {
                const isSelected = selectedQuality.label === prof.label;
                return (
                  <Pressable
                    key={prof.label}
                    onPress={() => {
                      setSelectedQuality(prof);
                      setQualityModalOpen(false);
                      showToast(prof.label);
                    }}
                    style={[styles.modalItem, isSelected && styles.modalItemSelected]}
                  >
                    <View style={styles.modalItemText}>
                      <Text style={[styles.modalItemLabel, isSelected && styles.modalItemLabelSelected]}>
                        {prof.label}
                      </Text>
                      <Text style={styles.modalItemDesc}>{prof.desc}</Text>
                    </View>
                    {isSelected && <Text style={styles.modalCheck}>●</Text>}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* PRO CAMERA & COMPOSITION GRID SETTINGS MODAL */}
      <Modal
        visible={settingsModalOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSettingsModalOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setSettingsModalOpen(false)}>
          <Pressable style={[styles.modalCard, {paddingBottom: 20 + bottomInset}]} onPress={() => {}}>
            <Text style={styles.modalTitle}>Pro Camera & Composition Tools</Text>

            <Pressable onPress={handleResetAllDefaults} style={styles.resetModalBtn}>
              <Text style={styles.resetModalBtnText}>↺ RESET ALL SETTINGS TO DEFAULT</Text>
            </Pressable>

            <ScrollView style={{maxHeight: modalListMax}}>
              <View style={styles.settingsSectionHeader}>
                <Text style={styles.settingsSectionTitle}>COMPOSITION GRIDS</Text>
              </View>
              {GRID_OPTIONS.map(opt => {
                const isSelected = gridType === opt.type;
                return (
                  <Pressable
                    key={`grid-opt-${opt.type}`}
                    onPress={() => {
                      setGridType(opt.type);
                      showToast(`Grid: ${opt.label}`);
                    }}
                    style={[styles.gridRowItem, isSelected && styles.gridRowItemSelected]}
                  >
                    <View style={styles.gridRowLeft}>
                      <Text style={[styles.gridRowIcon, isSelected && styles.gridRowIconSelected]}>
                        {opt.icon}
                      </Text>
                      <View style={styles.modalItemText}>
                        <Text style={[styles.gridRowLabel, isSelected && styles.gridRowLabelSelected]}>
                          {opt.label}
                        </Text>
                        <Text style={styles.gridRowDesc}>{opt.desc}</Text>
                      </View>
                    </View>
                    {isSelected && <Text style={styles.modalCheck}>●</Text>}
                  </Pressable>
                );
              })}

              <View style={styles.settingsSectionHeader}>
                <Text style={styles.settingsSectionTitle}>PRO ASSISTS & SENSORS</Text>
              </View>

              {([
                ['Virtual Horizon Level', levelActive, () => setLevelActive(v => !v)],
                ['Live RGB Histogram', histogramActive, () => setHistogramActive(v => !v)],
                ['Video Stabilization (EIS & OIS)', stabilizationActive, async () => {
                  const next = !stabilizationActive;
                  setStabilizationActive(next);
                  try {
                    await CameraAPI.setStabilization(next, next);
                  } catch {}
                }],
                ['Focus Peaking Assist', peakingActive, () => setPeakingActive(v => !v)],
                ['Exposure Zebras 90%', zebrasActive, () => setZebrasActive(v => !v)],
                ['False Color Monitor', falseColorActive, () => setFalseColorActive(v => !v)],
              ] as [string, boolean, () => void][]).map(([label, on, toggle]) => (
                <View key={label} style={styles.settingsRow}>
                  <Text style={styles.settingLabel}>{label}</Text>
                  <Pressable onPress={toggle} style={[styles.toggleBtn, on && styles.toggleBtnActive]}>
                    <Text style={[styles.toggleText, on && styles.toggleTextActive]}>{on ? 'ON' : 'OFF'}</Text>
                  </Pressable>
                </View>
              ))}

              <View style={styles.settingsRow}>
                <Text style={styles.settingLabel}>Self Timer</Text>
                <View style={styles.timerChipRow}>
                  {([0, 3, 5, 10] as const).map(sec => (
                    <Pressable
                      key={`timer-${sec}`}
                      onPress={() => setTimerSetting(sec)}
                      style={[styles.timerChip, timerSetting === sec && styles.timerChipActive]}
                    >
                      <Text style={[styles.timerChipText, timerSetting === sec && styles.timerChipTextActive]}>
                        {sec === 0 ? 'OFF' : `${sec}s`}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.settingsSectionHeader}>
                <Text style={styles.settingsSectionTitle}>CINEMA SENSOR LOG PROFILES</Text>
              </View>
              {CINEMA_LOG_PROFILES.map((prof) => {
                const isSelected = selectedLogProfile.id === prof.id;
                return (
                  <Pressable
                    key={prof.id}
                    onPress={() => {
                      setSelectedLogProfile(prof);
                      if (logActive) {
                        syncManualControls({log: true, logProfile: prof.nativeParams.logProfile});
                      }
                      showToast(`${prof.name} · grey ${prof.middleGreyPercent}%`);
                    }}
                    style={[styles.gridRowItem, isSelected && styles.gridRowItemSelected]}
                  >
                    <View style={styles.gridRowLeft}>
                      <Text style={[styles.gridRowIcon, isSelected && styles.gridRowIconSelected]}>
                        LOG
                      </Text>
                      <View style={styles.modalItemText}>
                        <Text style={[styles.gridRowLabel, isSelected && styles.gridRowLabelSelected]}>
                          {prof.name}
                        </Text>
                        <Text style={styles.gridRowDesc}>{prof.tagline}</Text>
                      </View>
                    </View>
                    {isSelected && <Text style={styles.modalCheck}>●</Text>}
                  </Pressable>
                );
              })}

              <View style={{height: 12}} />
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* POST-SHOT LUT PREVIEW MODAL (the LUT is applied later in the editor) */}
      <Modal
        visible={postShotReviewVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={handleDismissPostShot}
      >
        <View style={styles.postShotModalOverlay}>
          <View style={[styles.postShotModalContent, {paddingBottom: 24 + bottomInset}]}>
            {/* Header */}
            <View style={styles.postShotHeader}>
              <View style={styles.postShotHeaderTitleCol}>
                <Text style={styles.postShotTitle}>POST-SHOT CINEMA GRADING</Text>
                <Text style={styles.postShotSubtitle}>
                  {postShotMedia?.isVideo ? 'VIDEO' : 'PHOTO'} · PREVIEW A LUT FOR THE EDITOR
                </Text>
              </View>
              <Pressable
                onPress={handleDismissPostShot}
                style={styles.postShotCloseBtn}
                hitSlop={8}
              >
                <Text style={styles.postShotCloseText}>DISMISS</Text>
              </Pressable>
            </View>

            {/* Media Preview Area */}
            <View style={styles.postShotPreviewArea}>
              {postShotMedia?.uri ? (
                <View style={styles.postShotMediaWrap}>
                  {postShotMedia.isVideo ? (
                    <Video
                      source={{uri: postShotMedia.uri}}
                      style={styles.postShotVideo}
                      resizeMode="contain"
                      repeat
                      muted
                    />
                  ) : (
                    <Image
                      source={{uri: postShotMedia.uri}}
                      style={styles.postShotImage}
                      resizeMode="contain"
                    />
                  )}
                  {postShotCompareMode === 'lut' && (
                    <View
                      pointerEvents="none"
                      style={[
                        StyleSheet.absoluteFill,
                        {
                          backgroundColor: selectedLut.previewTone.tintColor,
                          opacity: selectedLut.previewTone.opacity * postShotLutIntensity,
                        },
                      ]}
                    />
                  )}
                  <View style={styles.postShotPreviewBadge} pointerEvents="none">
                    <Text style={styles.postShotPreviewBadgeText}>
                      {postShotCompareMode === 'lut' ? `LUT PREVIEW: ${selectedLut.name.toUpperCase()} (${Math.round(postShotLutIntensity * 100)}%)` : 'AS RECORDED'}
                    </Text>
                  </View>
                </View>
              ) : null}

              {/* Compare Toggle: as recorded vs LUT preview */}
              <View style={styles.postShotCompareRow}>
                <Pressable
                  onPress={() => setPostShotCompareMode('log')}
                  style={[styles.compareBtn, postShotCompareMode === 'log' && styles.compareBtnActive]}
                >
                  <Text style={[styles.compareBtnText, postShotCompareMode === 'log' && styles.compareBtnTextActive]}>
                    AS RECORDED
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setPostShotCompareMode('lut')}
                  style={[styles.compareBtn, postShotCompareMode === 'lut' && styles.compareBtnActive]}
                >
                  <Text style={[styles.compareBtnText, postShotCompareMode === 'lut' && styles.compareBtnTextActive]}>
                    WITH LUT
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* LUT Preset Selector Carousel */}
            <Text style={styles.postShotSectionTitle}>SELECT CINEMA LUT PRESET</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.lutScrollContainer}
            >
              {CINEMA_LUT_PRESETS.map((preset) => {
                const isSelected = selectedLut.id === preset.id;
                return (
                  <Pressable
                    key={preset.id}
                    onPress={() => {
                      setSelectedLut(preset);
                      setPostShotCompareMode('lut');
                    }}
                    style={[styles.lutCard, isSelected && styles.lutCardActive]}
                  >
                    <View style={styles.lutCardHeader}>
                      <View style={[styles.lutSwatch, {backgroundColor: preset.swatchColors[0]}]}>
                        <View style={[styles.lutSwatchHalf, {backgroundColor: preset.swatchColors[1]}]} />
                      </View>
                      <Text style={styles.lutCategoryText}>{preset.category.toUpperCase()}</Text>
                    </View>
                    <Text style={[styles.lutCardTitle, isSelected && styles.lutCardTitleActive]}>
                      {preset.name}
                    </Text>
                    <Text numberOfLines={2} style={styles.lutCardDesc}>{preset.tagline}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Intensity Row */}
            <View style={styles.lutIntensityRow}>
              <Text style={styles.lutIntensityLabel}>GRADE INTENSITY</Text>
              <View style={styles.lutIntensityChips}>
                {[0.25, 0.5, 0.75, 1.0].map((val) => (
                  <Pressable
                    key={`intensity-${val}`}
                    onPress={() => setPostShotLutIntensity(val)}
                    style={[styles.intensityChip, postShotLutIntensity === val && styles.intensityChipActive]}
                  >
                    <Text style={[styles.intensityText, postShotLutIntensity === val && styles.intensityTextActive]}>
                      {Math.round(val * 100)}%
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {/* Action Row: RESET TO DEFAULT + USE THIS LUT */}
            <View style={styles.postShotActionRow}>
              <Pressable
                onPress={handleResetPostShotLut}
                style={styles.postShotResetBtn}
              >
                <Text style={styles.postShotResetText}>RESET TO DEFAULT</Text>
              </Pressable>

              <Pressable
                onPress={handleSavePostShotLut}
                style={styles.oneGoSaveBtn}
              >
                <Text style={styles.oneGoSaveText}>USE THIS LUT</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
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
  centerFocusDefault: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusBoxContainer: {
    position: 'absolute',
    width: 64,
    height: 64,
  },
  focusReticleFrame: {
    width: 64,
    height: 64,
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
    top: 31.5,
    left: 26,
    width: 12,
    height: 1,
    backgroundColor: '#F4B400',
  },
  focusCenterCrossV: {
    position: 'absolute',
    top: 26,
    left: 31.5,
    width: 1,
    height: 12,
    backgroundColor: '#F4B400',
  },
  focusSunDial: {
    position: 'absolute',
    top: 27,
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
    top: 68,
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
    borderColor: '#D4AF37',
    borderRadius: 20,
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
    backgroundColor: '#D4AF37',
  },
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
    borderColor: 'rgba(255, 197, 61, 0.6)',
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
  pressedScale: {
    transform: [{scale: 0.92}],
  },
  pressedDim: {
    opacity: 0.6,
  },
  disabledBtn: {
    opacity: 0.35,
  },
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  roundBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(14, 16, 20, 0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundBtnActive: {
    backgroundColor: 'rgba(255, 197, 61, 0.16)',
    borderColor: 'rgba(255, 197, 61, 0.75)',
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
  leftFloatingColumn: {
    justifyContent: 'center',
  },
  zoomStepperContainer: {
    backgroundColor: 'rgba(14, 16, 20, 0.45)',
    borderRadius: 22,
    padding: 3,
    gap: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  zoomStepBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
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
  quickDialContainer: {
    backgroundColor: 'rgba(14, 16, 20, 0.78)',
    borderRadius: 14,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  quickDialScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 6,
  },
  dialOptionChip: {
    minWidth: 48,
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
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
    color: '#000000',
  },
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
  filterStripContainer: {
    backgroundColor: 'rgba(14, 16, 20, 0.72)',
    borderRadius: 16,
    paddingTop: 8,
    paddingBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.12)',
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
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  categoryChipText: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 12,
    fontWeight: '600',
  },
  categoryChipTextActive: {
    color: '#FFFFFF',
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
    borderColor: '#D4AF37',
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
    color: '#D4AF37',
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
    color: '#D4AF37',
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
    borderColor: '#D4AF37',
  },
  compareBtnText: {
    color: '#83919e',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  compareBtnTextActive: {
    color: '#D4AF37',
  },
  postShotSectionTitle: {
    color: '#D4AF37',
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
    borderColor: '#D4AF37',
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
    color: '#D4AF37',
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
    borderColor: '#D4AF37',
  },
  intensityText: {
    color: '#83919e',
    fontSize: 9,
    fontWeight: '800',
  },
  intensityTextActive: {
    color: '#D4AF37',
  },
  postShotActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  oneGoSaveBtn: {
    flex: 1,
    backgroundColor: '#D4AF37',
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
    fontSize: 18,
    color: '#AAAAAA',
    width: 28,
    textAlign: 'center',
    marginRight: 10,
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
