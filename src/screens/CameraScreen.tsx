import React, {useCallback, useEffect, useMemo, useState, useRef} from 'react';
import {
  View, Text, Pressable, StyleSheet, ScrollView,
  PermissionsAndroid, Platform, StatusBar,
  useWindowDimensions, Animated, Image, Linking, Modal, FlatList,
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
  type FilterPreset,
  type FilterCategory,
} from '../camera/filterPresets';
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

const RETICLE = 58;
const SENSOR_UI_INTERVAL_MS = 400; // throttle native events to 2.5 FPS for silky smooth JS event loop

type FlashMode = 'off' | 'auto' | 'on' | 'torch';
type CaptureMode = 'photo' | 'video';
type TelemetryParam = 'iso' | 'shutter' | 'ev' | 'wb' | 'focus';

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
  const [rawActive, setRawActive] = useState(false);
  const [aeLocked, setAeLocked] = useState(false);
  const [focusMode, setFocusMode] = useState<'af' | 'mf'>('af');

  // Cinema LUT & One-Go Workflow
  const [selectedLut, setSelectedLut] = useState<CinemaLutPreset>(CINEMA_LUT_PRESETS[0]);
  const appliedLutRef = useRef<CinemaLutPreset>(CINEMA_LUT_PRESETS[0]);
  const [autoOneGoLut, setAutoOneGoLut] = useState<boolean>(false);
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
  const [lastMediaUri, setLastMediaUri] = useState<string | null>(null);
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
    const exp = overrides.ev !== undefined ? overrides.ev : (exposureComp ?? f.nativeParams.exposureComp);
    const fl = overrides.flash !== undefined ? overrides.flash : flashMode;
    const lock = overrides.aeLock !== undefined ? overrides.aeLock : aeLocked;
    const isLog = overrides.log !== undefined ? overrides.log : logActive;
    const profile = overrides.logProfile ?? selectedLogProfile.nativeParams.logProfile;

    // Never pass artificial color gains in Log mode or for 'original' filter - keep camera ISP 100% color-neutral
    const colorGains = (isLog || f.id === 'original') ? undefined : (f.nativeParams.colorGains ? [...f.nativeParams.colorGains] as [number, number, number] : undefined);

    try {
      await CameraAPI.setManualControls({
        cameraId: selectedCamera,
        iso: i ?? undefined,
        shutterMs: s ?? undefined,
        focus: foc ?? undefined,
        whiteBalanceKelvin: w ?? undefined,
        filterEffect: f.nativeParams.filterEffect,
        colorGains: colorGains,
        exposureComp: exp ?? undefined,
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
    const next: FlashMode =
      flashMode === 'off' ? 'auto' :
      flashMode === 'auto' ? 'on' :
      flashMode === 'on' ? 'torch' : 'off';
    setFlashMode(next);
    await syncManualControls({flash: next});
    showToast(`Flash: ${next.toUpperCase()}`);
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
    showToast(next ? 'HDR 10-BIT ENABLED' : 'HDR STANDARD RANGE');
  };

  // LOG Profile Toggle
  const toggleLog = async () => {
    const next = !logActive;
    setLogActive(next);
    await syncManualControls({log: next});
    showToast(next ? `CINE-LOG ACTIVE: ${selectedLogProfile.name.toUpperCase()} (FLAT SENSOR)` : 'REC.709 STANDARD COLOR');
  };

  const cycleLogProfile = async () => {
    const idx = (CINEMA_LOG_PROFILES.findIndex(p => p.id === selectedLogProfile.id) + 1) % CINEMA_LOG_PROFILES.length;
    const nextProfile = CINEMA_LOG_PROFILES[idx];
    setSelectedLogProfile(nextProfile);
    if (logActive) {
      await syncManualControls({log: true, logProfile: nextProfile.nativeParams.logProfile});
      showToast(`LOG PROFILE: ${nextProfile.name.toUpperCase()} (${nextProfile.latitudeStops} STOPS)`);
    } else {
      setLogActive(true);
      await syncManualControls({log: true, logProfile: nextProfile.nativeParams.logProfile});
      showToast(`LOG ACTIVE: ${nextProfile.name.toUpperCase()} (${nextProfile.latitudeStops} STOPS)`);
    }
  };

  // RAW Capture Toggle
  const toggleRaw = () => {
    const next = !rawActive;
    setRawActive(next);
    showToast(next ? 'RAW DNG CAPTURE ACTIVE' : 'JPEG QUALITY 95');
  };

  // AE Lock Toggle
  const toggleAeLock = async () => {
    const next = !aeLocked;
    setAeLocked(next);
    await syncManualControls({aeLock: next});
    showToast(next ? 'EXPOSURE LOCKED (AE-L)' : 'AE AUTO TRACKING');
  };

  // AF / MF Toggle
  const toggleFocusMode = async () => {
    if (focusMode === 'af') {
      setFocusMode('mf');
      setManualFocus(0.5);
      await syncManualControls({focus: 0.5});
      setActiveTelemetryParam('focus');
      showToast('MANUAL FOCUS (MF) ACTIVE');
    } else {
      setFocusMode('af');
      setManualFocus(null);
      await syncManualControls({focus: null});
      if (activeTelemetryParam === 'focus') setActiveTelemetryParam(null);
      showToast('CONTINUOUS AUTO FOCUS (AF-C)');
    }
  };

  // Zoom Quick Switch / Pinch Zoom: Works during preview & recording
  // minZoom: use hardware wide-angle limit when available (CONTROL_ZOOM_RATIO_RANGE lower < 1 on API 30+)
  const minZoom = useMemo(() => {
    if (!capabilities) return 1;
    const cam = capabilities.cameras.find(c => c.id === selectedCamera) ?? capabilities.cameras[0];
    // The JS capabilities object doesn't expose minZoomFactor directly;
    // 0.5x is a safe lower bound — the native layer clamps to the actual hardware min.
    return (cam as any)?.minZoomFactor ?? 0.5;
  }, [capabilities, selectedCamera]);

  const selectZoom = useCallback(async (factor: number) => {
    const clamped = Math.max(minZoom, Math.min(10, Math.round(factor * 10) / 10));
    zoomFactorRef.current = clamped;
    const now = Date.now();
    if (now - lastZoomCallRef.current > 30) {
      lastZoomCallRef.current = now;
      setZoomFactor(clamped);
      try {
        await CameraAPI.setZoom(clamped);
      } catch {}
    }
  }, [minZoom]);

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
          showToast('AF CONTINUOUS TRACKING RESET (1.0x)');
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

  // Filter Selection
  const handleSelectFilter = async (filter: FilterPreset) => {
    setActiveFilter(filter);
    await syncManualControls({filter});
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
        const savedUri = result.galleryUri ?? result.uri;
        setLastMediaUri(savedUri);
        if (autoOneGoLut) {
          appliedLutRef.current = selectedLut;
          showToast(`ONE-GO: ${selectedLut.name.toUpperCase()} APPLIED & SAVED`);
        } else {
          showToast('PHOTO SAVED TO MEDIA LIBRARY');
          appliedLutRef.current = selectedLut;
          setPostShotMedia({uri: savedUri, isVideo: false});
          setPostShotReviewVisible(true);
        }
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
          const recDurationMs = recordingSeconds * 1000;
          setRecording(false);
          const savedUri = result.galleryUri ?? result.uri;
          setLastMediaUri(savedUri);
          if (autoOneGoLut) {
            showToast(`ONE-GO: ${selectedLut.name.toUpperCase()} ATTACHED & SAVED`);
          } else {
            showToast('VIDEO SAVED TO MEDIA LIBRARY');
            appliedLutRef.current = selectedLut;
            setPostShotMedia({uri: savedUri, isVideo: true, durationMs: recDurationMs});
            setPostShotReviewVisible(true);
          }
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
            hdr: hdrActive,
            filterEffect: activeFilter.nativeParams.filterEffect,
            colorGains: (logActive || activeFilter.id === 'original') ? undefined : activeFilter.nativeParams.colorGains,
            exposureComp: exposureComp ?? activeFilter.nativeParams.exposureComp,
            logProfile: logActive ? selectedLogProfile.nativeParams.logProfile : undefined,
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
  const histogramBars = useMemo(() => {
    const hist = frameAnalysis?.histogram || [];
    const count = 22;
    const bars = [];
    const step = Math.max(1, Math.floor(hist.length / count));
    for (let i = 0; i < count; i++) {
      const rawVal = hist[i * step] ?? Math.sin((i / count) * Math.PI) * 80 + 20;
      const heightPercent = Math.min(100, Math.max(10, (rawVal / 120) * 100));
      bars.push(
        <View
          key={`bar-${i}`}
          style={[
            styles.histBar,
            {
              height: `${heightPercent}%`,
              backgroundColor: i < 7 ? '#64B5F6' : i > 15 ? '#FFB74D' : '#81C784',
            },
          ]}
        />,
      );
    }
    return bars;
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
  const lastFilterable = recording; // filters are locked while recording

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
    showToast('ALL SETTINGS RESET TO FACTORY DEFAULTS');
  };

  // ── Top bar (horizontal scrolling cinema pro strip: guaranteed zero overlaps) ──
  const topBar = (
    <View style={styles.topBar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.topBarScroll}
        style={styles.topBarScrollView}
      >
        {/* Reset All Settings Button */}
        <Pressable onPress={handleResetAllDefaults} hitSlop={8} style={[styles.topPillBtn, styles.topPillBtnReset]}>
          <Animated.View style={uiRotateStyle}>
            <Text style={[styles.topPillText, styles.topPillTextReset]}>RESET</Text>
          </Animated.View>
        </Pressable>

        {/* Flash Mode */}
        <Pressable
          onPress={cycleFlash}
          hitSlop={8}
          style={[styles.topPillBtn, flashMode !== 'off' && styles.topPillBtnActive]}
        >
          <Animated.View style={uiRotateStyle}>
            <Text style={[styles.topPillText, flashMode !== 'off' && styles.topPillTextActive]}>
              {flashMode === 'torch' ? 'TORCH' : flashMode === 'on' ? 'FLASH' : flashMode === 'auto' ? 'AUTO' : 'FLASH'}
            </Text>
          </Animated.View>
        </Pressable>

        {/* Quality / Resolution & FPS */}
        <Pressable onPress={() => setQualityModalOpen(true)} hitSlop={8} style={styles.topQualityPill}>
          <Animated.View style={uiRotateStyle}>
            <Text numberOfLines={1} style={styles.topQualityPillText}>{selectedQuality.label} ▾</Text>
          </Animated.View>
        </Pressable>

        {/* Electronic Horizon / Level Toggle */}
        <Pressable
          onPress={() => {
            const next = !levelActive;
            setLevelActive(next);
            showToast(next ? 'ELECTRONIC HORIZON ON' : 'ELECTRONIC HORIZON OFF');
          }}
          hitSlop={8}
          style={[styles.topPillBtn, levelActive && styles.topPillBtnActive]}
        >
          <View style={[styles.topPillStatusDot, levelActive && (Math.abs(horizonRoll) <= 0.8 ? styles.topPillDotGreen : styles.topPillDotAmber)]} />
          <Animated.View style={uiRotateStyle}>
            <Text style={[styles.topPillText, levelActive && styles.topPillTextActive]}>
              {levelActive ? 'LEVEL' : 'OFF'}
            </Text>
          </Animated.View>
        </Pressable>

        {/* HDR */}
        <Pressable onPress={toggleHdr} hitSlop={8} style={[styles.topPillBtn, hdrActive && styles.topPillBtnActive]}>
          <Animated.View style={uiRotateStyle}>
            <Text style={[styles.topPillText, hdrActive && styles.topPillTextActive]}>HDR</Text>
          </Animated.View>
        </Pressable>

        {/* LOG */}
        <Pressable
          onPress={toggleLog}
          onLongPress={cycleLogProfile}
          hitSlop={8}
          style={[styles.topPillBtn, logActive && styles.topPillBtnActive]}
        >
          <Animated.View style={uiRotateStyle}>
            <Text style={[styles.topPillText, logActive && styles.topPillTextActive]}>LOG</Text>
          </Animated.View>
        </Pressable>

        {/* One-Go Workflow */}
        <Pressable
          onPress={() => {
            const next = !autoOneGoLut;
            setAutoOneGoLut(next);
            showToast(next ? `ONE-GO AUTO LUT ON (${selectedLut.name.toUpperCase()})` : 'ONE-GO AUTO LUT OFF');
          }}
          hitSlop={8}
          style={[styles.topPillBtn, autoOneGoLut && styles.topPillBtnActive]}
        >
          <Animated.View style={uiRotateStyle}>
            <Text style={[styles.topPillText, autoOneGoLut && styles.topPillTextActive]}>1-GO</Text>
          </Animated.View>
        </Pressable>

        {/* Composition Grid */}
        <Pressable
          onPress={cycleGrid}
          hitSlop={8}
          style={[styles.topPillBtn, gridType !== 'off' && styles.topPillBtnActive]}
        >
          <Animated.View style={uiRotateStyle}>
            <Text style={[styles.topPillText, gridType !== 'off' && styles.topPillTextActive]}>
              {GRID_OPTIONS.find(g => g.type === gridType)?.icon ?? 'GRID'}
            </Text>
          </Animated.View>
        </Pressable>

        {/* LUT Presets Drawer Toggle */}
        <Pressable
          onPress={() => setFilterDrawerOpen(v => !v)}
          hitSlop={8}
          style={[styles.topPillBtn, filterDrawerOpen && styles.topPillBtnActive]}
        >
          <Animated.View style={uiRotateStyle}>
            <Text style={[styles.topPillText, filterDrawerOpen && styles.topPillTextActive]}>LUT</Text>
          </Animated.View>
        </Pressable>

        {/* Settings Menu */}
        <Pressable onPress={() => setSettingsModalOpen(true)} hitSlop={8} style={styles.topPillBtn}>
          <Animated.View style={uiRotateStyle}>
            <Text style={styles.topPillText}>MENU</Text>
          </Animated.View>
        </Pressable>
      </ScrollView>
    </View>
  );

  // ── Telemetry bar (Sony FX3 style, zero overlaps) ──
  const telemetryBar = (
    <View style={styles.telemetryBar}>
      <Pressable onPress={() => handleTelemetryTap('iso')} hitSlop={8} style={styles.telemetrySection}>
        <Animated.View style={[styles.telemetrySectionInner, uiRotateStyle]}>
          <Text style={[styles.telemetryLabel, activeTelemetryParam === 'iso' && styles.telemetryLabelActive]}>ISO</Text>
          <Text numberOfLines={1} style={styles.telemetryValue}>{manualIso ?? telemetry?.iso ?? 'AUTO'}</Text>
        </Animated.View>
      </Pressable>

      <Pressable onPress={() => handleTelemetryTap('shutter')} hitSlop={8} style={styles.telemetrySection}>
        <Animated.View style={[styles.telemetrySectionInner, uiRotateStyle]}>
          <Text style={[styles.telemetryLabel, activeTelemetryParam === 'shutter' && styles.telemetryLabelActive]}>S</Text>
          <Text numberOfLines={1} style={styles.telemetryValue}>
            {manualShutterMs
              ? `1/${Math.round(1000 / manualShutterMs)}`
              : telemetry?.exposureMs
              ? `1/${Math.round(1000 / telemetry.exposureMs)}`
              : 'AUTO'}
          </Text>
        </Animated.View>
      </Pressable>

      <Pressable onPress={() => handleTelemetryTap('ev')} hitSlop={8} style={styles.telemetrySection}>
        <Animated.View style={[styles.telemetrySectionInner, uiRotateStyle]}>
          <Text style={[styles.telemetryLabel, activeTelemetryParam === 'ev' && styles.telemetryLabelActive]}>EV</Text>
          <Text numberOfLines={1} style={styles.telemetryValue}>
            {exposureComp >= 0 ? `+${exposureComp.toFixed(1)}` : exposureComp.toFixed(1)}
          </Text>
        </Animated.View>
      </Pressable>

      <Pressable onPress={() => handleTelemetryTap('wb')} hitSlop={8} style={styles.telemetrySection}>
        <Animated.View style={[styles.telemetrySectionInner, uiRotateStyle]}>
          <Text style={[styles.telemetryLabel, activeTelemetryParam === 'wb' && styles.telemetryLabelActive]}>WB</Text>
          <Text numberOfLines={1} style={styles.telemetryValue}>{manualWbKelvin ? `${manualWbKelvin}K` : 'AUTO'}</Text>
        </Animated.View>
      </Pressable>

      <Pressable onPress={() => handleTelemetryTap('focus')} hitSlop={8} style={styles.telemetrySection}>
        <Animated.View style={[styles.telemetrySectionInner, uiRotateStyle]}>
          <Text style={[styles.telemetryLabel, activeTelemetryParam === 'focus' && styles.telemetryLabelActive]}>MF</Text>
          <Text numberOfLines={1} style={styles.telemetryValue}>
            {manualFocus !== null ? (manualFocus === 0 ? '∞' : `${(manualFocus * 100).toFixed(0)}%`) : 'AF-C'}
          </Text>
        </Animated.View>
      </Pressable>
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

        {activeFilter.previewOverlay && (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: activeFilter.previewOverlay.tintColor,
                opacity: activeFilter.previewOverlay.opacity,
              },
            ]}
          />
        )}

        {logActive && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.logOverlay]} />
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
            <Animated.View style={uiRotateStyle}>
              <Text style={styles.dynamicZoomText}>{dynamicZoomDisplay.toFixed(1)}×</Text>
            </Animated.View>
            <View style={styles.dynamicZoomBarWrap}>
              <View style={[styles.dynamicZoomBarFill, {width: `${Math.min(100, (dynamicZoomDisplay / 10) * 100)}%`}]} />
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
            <View style={styles.focusBadgeWrap}>
              <Animated.View style={uiRotateStyle}>
                <Text style={styles.focusReticleLabel}>AF TARGET</Text>
              </Animated.View>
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

  // ── Floating HUD Middle: assist badges, histogram, pro pills (AF/AE/RAW), zoom ──
  const hudMiddleView = (
    <View style={styles.hudMiddleRoot} pointerEvents="box-none">
      {/* Top assists (left) & histogram (right) */}
      <View style={styles.hudTop} pointerEvents="box-none">
        <View style={styles.hudBadgeColumn} pointerEvents="none">
          {recording && (
            <View style={styles.recBadge}>
              <View style={styles.recDot} />
              <Animated.View style={uiRotateStyle}>
                <Text style={styles.recText}>{formatTimer(recordingSeconds)}</Text>
              </Animated.View>
            </View>
          )}
          {peakingActive && (
            <View style={styles.assistBadge}>
              <Animated.View style={uiRotateStyle}>
                <Text style={styles.assistBadgeText}>PEAKING</Text>
              </Animated.View>
            </View>
          )}
          {zebrasActive && (
            <View style={styles.assistBadge}>
              <Animated.View style={uiRotateStyle}>
                <Text style={styles.assistBadgeText}>ZEBRA 90%</Text>
              </Animated.View>
            </View>
          )}
          {falseColorActive && (
            <View style={styles.assistBadge}>
              <Animated.View style={uiRotateStyle}>
                <Text style={styles.assistBadgeText}>FALSE COLOR</Text>
              </Animated.View>
            </View>
          )}
        </View>

        {histogramActive && (
          <View style={styles.histogramCard} pointerEvents="none">
            <View style={styles.histBarsContainer}>{histogramBars}</View>
          </View>
        )}
      </View>

      {/* Middle side controls: AF/AE/RAW on left, zoom steps on right, interactive viewfinder in center */}
      <View style={styles.hudMiddle} pointerEvents="box-none">
        <View style={styles.leftFloatingColumn} pointerEvents="auto">
          <Pressable
            onPress={toggleFocusMode}
            hitSlop={8}
            style={[styles.leftBadgePill, focusMode === 'mf' && styles.leftBadgePillActive]}
          >
            <Animated.View style={uiRotateStyle}>
              <Text style={[styles.leftBadgeText, focusMode === 'mf' && styles.leftBadgeTextActive]}>
                {focusMode.toUpperCase()}
              </Text>
            </Animated.View>
          </Pressable>
          <Pressable
            onPress={toggleAeLock}
            hitSlop={8}
            style={[styles.leftBadgePill, aeLocked && styles.leftBadgePillActive]}
          >
            <Animated.View style={uiRotateStyle}>
              <Text style={[styles.leftBadgeText, aeLocked && styles.leftBadgeTextActive]}>
                {aeLocked ? 'AE-L' : 'AE'}
              </Text>
            </Animated.View>
          </Pressable>
          <Pressable
            onPress={toggleRaw}
            hitSlop={8}
            style={[styles.leftBadgePill, rawActive && styles.leftBadgePillActive]}
          >
            <Animated.View style={uiRotateStyle}>
              <Text style={[styles.leftBadgeText, rawActive && styles.leftBadgeTextActive]}>RAW</Text>
            </Animated.View>
          </Pressable>
        </View>

        <View style={{flex: 1}} pointerEvents="none" />

        <View style={styles.zoomStepperContainer} pointerEvents="auto">
          {[5, 3, 2, 1, 0.5].map(step => {
            const isActive = Math.abs(zoomFactor - step) < 0.2;
            return (
              <Pressable
                key={`zoom-${step}`}
                hitSlop={6}
                onPress={() => {
                  selectZoom(step);
                  showDynamicZoom(step);
                }}
                style={[styles.zoomStepBtn, isActive && styles.zoomStepBtnActive]}
              >
                <Animated.View style={uiRotateStyle}>
                  <Text style={[styles.zoomStepText, isActive && styles.zoomStepTextActive]}>
                    {step === 0.5 ? '.5x' : `${step}x`}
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
            disabled={recording}
            onPress={() => setCaptureMode(mode)}
            style={[styles.modePill, isSelected && styles.modePillSelected]}
          >
            <Animated.View style={uiRotateStyle}>
              <Text style={[styles.modeText, isSelected && styles.modeTextSelected]}>
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </Text>
            </Animated.View>
          </Pressable>
        );
      })}
    </View>
  );

  // ── Bottom deck: gallery · shutter · flip ──
  const bottomDeck = (
    <View style={styles.bottomDeck}>
      <Pressable
        onPress={() => {
          if (lastMediaUri) {
            appliedLutRef.current = selectedLut;
            setPostShotMedia({
              uri: lastMediaUri,
              isVideo: lastMediaUri.endsWith('.mp4') || lastMediaUri.includes('video') || lastMediaUri.includes('CineCraft_'),
              durationMs: recordingSeconds * 1000,
            });
            setPostShotReviewVisible(true);
          } else {
            showToast('Photos & videos save directly to Gallery');
          }
        }}
        style={styles.galleryThumbnailBtn}
      >
        <Animated.View style={uiRotateStyle}>
          {lastMediaUri ? (
            <Image source={{uri: lastMediaUri}} style={styles.galleryThumbnailImg} />
          ) : (
            <View style={styles.galleryPlaceholderBox}>
              <Text style={styles.galleryPlaceholderText}>REC</Text>
            </View>
          )}
        </Animated.View>
      </Pressable>

      <Pressable
        onPress={handleShutterTrigger}
        disabled={busy}
        style={[styles.shutterOuterRing, recording && styles.shutterOuterRingRecording, busy && styles.shutterBusy]}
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
        disabled={recording}
        style={[styles.flipCameraBtn, recording && styles.disabledBtn]}
      >
        <Animated.View style={uiRotateStyle}>
          <Text style={styles.flipCameraIcon}>FLIP</Text>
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
    showToast('RESET TO DEFAULT (ORIGINAL FLAT LOG)');
  };

  const handleSavePostShotLut = () => {
    appliedLutRef.current = selectedLut;
    setPostShotReviewVisible(false);
    showToast(`ONE-GO: ${selectedLut.name.toUpperCase()} APPLIED & SAVED`);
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
                      style={[styles.dialOptionChip, selected && styles.dialOptionChipActive]}
                    >
                      <Animated.View style={uiRotateStyle}>
                        <Text style={[styles.dialOptionText, selected && styles.dialOptionTextActive]}>
                          {opt.label}
                        </Text>
                      </Animated.View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {telemetryBar}

          {filterDrawerOpen && (
            <View
              style={[styles.filterStripContainer, lastFilterable && styles.filterStripLocked]}
              pointerEvents={lastFilterable ? 'none' : 'auto'}
            >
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
                      style={[styles.categoryChip, isCatActive && styles.categoryChipActive]}
                    >
                      <Animated.View style={uiRotateStyle}>
                        <Text style={[styles.categoryChipText, isCatActive && styles.categoryChipTextActive]}>
                          {cat}
                        </Text>
                      </Animated.View>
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
                renderItem={({item}) => {
                  const isSelected = activeFilter.id === item.id;
                  return (
                    <Pressable
                      onPress={() => handleSelectFilter(item)}
                      style={[styles.filterCard, isSelected && styles.filterCardSelected]}
                    >
                      <View style={[styles.filterCardThumbnail, {backgroundColor: item.swatchColors[0]}, isSelected && styles.filterCardThumbSelected]}>
                        <View style={[styles.filterCardGradientHalf, {backgroundColor: item.swatchColors[1]}]} />
                        {isSelected && <View style={styles.filterActiveDot} />}
                      </View>
                      <Animated.View style={uiRotateStyle}>
                        <Text numberOfLines={1} style={[styles.filterCardName, isSelected && styles.filterCardNameSelected]}>
                          {item.name}
                        </Text>
                      </Animated.View>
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
                      showToast(`Selected: ${prof.label}`);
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
                      showToast(`Selected: ${prof.name.toUpperCase()} (${prof.latitudeStops} Stops)`);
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

              <View style={{marginTop: 18, marginBottom: 8}}>
                <Pressable
                  onPress={handleResetAllDefaults}
                  style={styles.resetAllBtn}
                >
                  <Text style={styles.resetAllBtnText}>RESET ALL CONTROLS TO DEFAULTS</Text>
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* POST-SHOT CINEMA REVIEW & ONE-GO LUT STUDIO MODAL */}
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
                  {logActive ? 'LOG FOOTAGE CAPTURED · 1-TAP ONE-GO LUT GRADE' : 'SHOT REVIEW & COLOR PROFILE'}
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
                      {postShotCompareMode === 'lut' ? `LUT: ${selectedLut.name.toUpperCase()} (${Math.round(postShotLutIntensity * 100)}%)` : 'LOG FLAT (RAW SENSOR)'}
                    </Text>
                  </View>
                </View>
              ) : null}

              {/* Compare Toggle: RAW LOG vs GRADED LUT */}
              <View style={styles.postShotCompareRow}>
                <Pressable
                  onPress={() => setPostShotCompareMode('log')}
                  style={[styles.compareBtn, postShotCompareMode === 'log' && styles.compareBtnActive]}
                >
                  <Text style={[styles.compareBtnText, postShotCompareMode === 'log' && styles.compareBtnTextActive]}>
                    RAW LOG FLAT
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setPostShotCompareMode('lut')}
                  style={[styles.compareBtn, postShotCompareMode === 'lut' && styles.compareBtnActive]}
                >
                  <Text style={[styles.compareBtnText, postShotCompareMode === 'lut' && styles.compareBtnTextActive]}>
                    GRADED WITH LUT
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
                      showToast(`LUT SELECTED: ${preset.name.toUpperCase()}`);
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

            {/* Action Row: RESET TO DEFAULT + ONE-GO APPLY & SAVE */}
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
                <Text style={styles.oneGoSaveText}>ONE-GO: APPLY & SAVE</Text>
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

  // HUD layout (flex column over the viewfinder)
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
  },
  hudMiddle: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hudBottom: {
    flexDirection: 'column',
    justifyContent: 'flex-end',
  },
  toastSlot: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 6,
    paddingBottom: 4,
  },
  gestureSurface: {
    flex: 1,
    alignSelf: 'stretch',
    backgroundColor: 'transparent',
  },
  toastOverlay: {
    position: 'absolute',
    top: '28%',
    left: 20,
    right: 20,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99,
  },

  // Assists / Recording Badges
  recBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 4,
  },
  recDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF3B30',
    marginRight: 6,
  },
  recText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  assistBadge: {
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    borderColor: '#F4B400',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 4,
  },
  assistBadgeText: {
    color: '#F4B400',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },

  // Shutter Flash
  photoFlashOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFFFFF',
  },

  // Countdown Overlay
  countdownOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  countdownNumber: {
    color: '#FFFFFF',
    fontSize: 88,
    fontWeight: '900',
  },

  // Floating Overlay Roots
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
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 4,
  },
  hudMiddleRoot: {
    flex: 1,
    justifyContent: 'space-between',
  },
  portraitRoot: {
    flex: 1,
  },
  landscapeRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  landscapeMain: {
    flex: 1,
    minWidth: 0,
  },
  landscapeRail: {
    width: 128,
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingVertical: 8,
    paddingRight: 8,
  },
  bottomPanel: {
    paddingHorizontal: 12,
    paddingTop: 4,
    backgroundColor: 'transparent',
    zIndex: 20,
  },

  // Top Bar (Horizontal Scroll Cinema Pro Strip)
  topBar: {
    backgroundColor: 'transparent',
    zIndex: 20,
  },
  topBarScrollView: {
    flexGrow: 0,
  },
  topBarScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 7,
  },
  topPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(20, 24, 30, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.20)',
  },
  topPillBtnActive: {
    backgroundColor: 'rgba(244, 180, 0, 0.22)',
    borderColor: '#F4B400',
  },
  topPillBtnReset: {
    backgroundColor: 'rgba(255, 68, 68, 0.18)',
    borderColor: 'rgba(255, 68, 68, 0.6)',
  },
  topPillText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  topPillTextActive: {
    color: '#F4B400',
    fontWeight: '800',
  },
  topPillTextReset: {
    color: '#FF7777',
    fontWeight: '800',
  },
  resetModalBtn: {
    backgroundColor: 'rgba(255, 68, 68, 0.15)',
    borderColor: '#FF5555',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  resetModalBtnText: {
    color: '#FF6666',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  topQualityPill: {
    minHeight: 32,
    justifyContent: 'center',
    backgroundColor: 'rgba(32, 32, 32, 0.9)',
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  topQualityPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  topPillStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    marginRight: 6,
  },
  topPillDotGreen: {
    backgroundColor: '#00FF66',
    shadowColor: '#00FF66',
    shadowOpacity: 0.9,
    shadowRadius: 4,
  },
  topPillDotAmber: {
    backgroundColor: '#F4B400',
  },
  topIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(40, 40, 40, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topIconBtnActive: {
    backgroundColor: 'rgba(244, 180, 0, 0.25)',
    borderColor: '#F4B400',
    borderWidth: 1,
  },
  topIconText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
  topIconTextActive: {
    color: '#F4B400',
  },
  qualityPill: {
    minHeight: 34,
    justifyContent: 'center',
    backgroundColor: 'rgba(40, 40, 40, 0.85)',
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    flexShrink: 1,
  },
  qualityPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  badgePill: {
    minHeight: 30,
    justifyContent: 'center',
    backgroundColor: 'rgba(40, 40, 40, 0.85)',
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  badgePillActive: {
    borderColor: '#F4B400',
    backgroundColor: 'rgba(244, 180, 0, 0.2)',
  },
  badgePillText: {
    color: '#CCCCCC',
    fontSize: 11,
    fontWeight: '700',
  },
  badgePillTextActive: {
    color: '#F4B400',
  },

  // Live RGB Histogram
  histogramCard: {
    width: 76,
    height: 34,
    backgroundColor: 'rgba(15, 15, 15, 0.75)',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    padding: 3,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  histBarsContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    width: '100%',
    height: '100%',
  },
  histBar: {
    width: 2,
    borderRadius: 1,
  },

  // Left Floating Column
  leftFloatingColumn: {
    justifyContent: 'center',
  },
  leftBadgePill: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(20, 20, 20, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  leftBadgePillActive: {
    borderColor: '#F4B400',
    backgroundColor: 'rgba(244, 180, 0, 0.25)',
  },
  leftBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  leftBadgeTextActive: {
    color: '#F4B400',
  },

  // Right Zoom Stepper
  zoomStepperContainer: {
    backgroundColor: 'rgba(20, 20, 20, 0.7)',
    borderRadius: 22,
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  zoomStepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 1,
  },
  zoomStepBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  zoomStepText: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: 11,
    fontWeight: '700',
  },
  zoomStepTextActive: {
    color: '#000000',
  },

  // Quick dial
  quickDialContainer: {
    backgroundColor: 'rgba(15, 15, 15, 0.92)',
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 4,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  quickDialScroll: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dialOptionChip: {
    minWidth: 44,
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginHorizontal: 3,
  },
  dialOptionChipActive: {
    backgroundColor: '#F4B400',
  },
  dialOptionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  dialOptionTextActive: {
    color: '#000000',
  },

  // Telemetry capsule
  telemetryBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(18, 22, 28, 0.78)',
    borderRadius: 20,
    paddingVertical: 5,
    paddingHorizontal: 6,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    marginVertical: 3,
  },
  telemetrySection: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingVertical: 4,
    minHeight: 42,
    borderRadius: 12,
  },
  telemetrySectionInner: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 44,
    minHeight: 38,
  },
  telemetryLabel: {
    color: '#888888',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  telemetryLabelActive: {
    color: '#F4B400',
  },
  telemetryValue: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    fontFamily: Platform.OS === 'android' ? 'monospace' : 'Courier',
  },

  // Filter Presets Strip (inside viewfinder HUD)
  filterStripContainer: {
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    borderRadius: 14,
    paddingVertical: 6,
    marginBottom: 4,
  },
  filterStripLocked: {
    opacity: 0.4,
  },
  categoryScrollWrap: {
    flexGrow: 0,
  },
  categoryScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 6,
  },
  categoryChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(60, 60, 60, 0.75)',
    marginRight: 6,
  },
  categoryChipActive: {
    backgroundColor: '#FFFFFF',
  },
  categoryChipText: {
    color: '#CCCCCC',
    fontSize: 11,
    fontWeight: '600',
  },
  categoryChipTextActive: {
    color: '#000000',
    fontWeight: '800',
  },
  filterCardsScroll: {
    paddingHorizontal: 8,
  },
  filterCard: {
    width: 58,
    alignItems: 'center',
    marginRight: 6,
  },
  filterCardSelected: {
    opacity: 1,
  },
  filterCardThumbnail: {
    width: 54,
    height: 38,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  filterCardThumbSelected: {
    borderColor: '#F4B400',
  },
  filterCardGradientHalf: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '50%',
    opacity: 0.9,
  },
  filterActiveDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#F4B400',
  },
  filterCardName: {
    color: '#DDDDDD',
    fontSize: 9,
    fontWeight: '600',
    marginTop: 2,
    textAlign: 'center',
    width: 56,
  },
  filterCardNameSelected: {
    color: '#F4B400',
    fontWeight: '800',
  },

  // Mode Switcher Bar
  modeBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  modeBarLandscape: {
    flexDirection: 'column',
    paddingVertical: 0,
  },
  modePill: {
    paddingHorizontal: 16,
    paddingVertical: 5,
    borderRadius: 14,
    marginHorizontal: 4,
    marginVertical: 1,
    minHeight: 28,
    minWidth: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modePillSelected: {
    backgroundColor: '#FFFFFF',
  },
  modeText: {
    color: '#999999',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  modeTextSelected: {
    color: '#000000',
    fontWeight: '800',
  },

  // Bottom Control Deck
  bottomDeck: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 2,
    paddingBottom: 4,
  },
  bottomDeckLandscape: {
    flexDirection: 'column',
    paddingHorizontal: 0,
  },
  galleryThumbnailBtn: {
    width: 50,
    height: 50,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: 'rgba(30, 30, 30, 0.7)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryThumbnailImg: {
    width: '100%',
    height: '100%',
  },
  galleryPlaceholderBox: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1b222a',
  },
  galleryPlaceholderText: {
    fontSize: 10,
    color: '#D4AF37',
    fontWeight: '900',
    letterSpacing: 0.8,
  },

  // Shutter Button
  shutterOuterRing: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.1)',
    marginVertical: 6,
  },
  shutterOuterRingRecording: {
    borderColor: '#FF3B30',
  },
  shutterBusy: {
    opacity: 0.6,
  },
  disabledBtn: {
    opacity: 0.4,
  },
  shutterVideoInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FF3B30',
  },
  shutterPhotoInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FFFFFF',
  },
  shutterProInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#D4AF37',
  },
  recordingSquare: {
    width: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: '#FF3B30',
  },

  flipCameraBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(30, 30, 30, 0.7)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flipCameraIcon: {
    fontSize: 10,
    color: '#FFFFFF',
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  topTextBtn: {
    color: '#E0E0E0',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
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
