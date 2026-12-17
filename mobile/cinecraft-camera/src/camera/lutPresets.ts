export type LutCategory = 'LOG Conversion' | 'Film Print' | 'Blockbuster' | 'Creative';

export interface CinemaLutGrade {
  exposureStops: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  fade: number;
}

export interface CinemaLutPreset {
  id: string;
  name: string;
  tagline: string;
  category: LutCategory;
  swatchColors: [string, string];
  previewTone: {
    tintColor: string;
    opacity: number;
  };
  nativeParams: {
    colorGains: [number, number, number];
    exposureComp: number;
    whiteBalanceKelvin: number;
  };
  grade: CinemaLutGrade;
  liftGammaGain: {
    lift: [number, number, number];
    gamma: [number, number, number];
    gain: [number, number, number];
  };
}

export const CINEMA_LUT_PRESETS: CinemaLutPreset[] = [
  {
    id: 'arri_rec709',
    name: 'ARRI LogC709',
    tagline: 'Industry reference ARRI Alexa LogC3 to Rec.709 neutral normalization',
    category: 'LOG Conversion',
    swatchColors: ['#3A3D40', '#E5A93B'],
    previewTone: {
      tintColor: 'rgba(235, 175, 75, 0.08)',
      opacity: 0.75,
    },
    nativeParams: {
      colorGains: [1.25, 1.0, 1.15],
      exposureComp: 0,
      whiteBalanceKelvin: 5500,
    },
    grade: {
      exposureStops: 0.05,
      contrast: 1.22,
      saturation: 1.18,
      temperature: 0.015,
      tint: 0.0,
      fade: 0.01,
    },
    liftGammaGain: {
      lift: [0.0, 0.0, 0.0],
      gamma: [1.05, 1.0, 0.98],
      gain: [1.02, 1.0, 1.0],
    },
  },
  {
    id: 'slog3_rec709',
    name: 'Sony S-Log3 709',
    tagline: 'Sony S-Log3 / S-Gamut3.Cine cinema punch with pristine natural skin tones',
    category: 'LOG Conversion',
    swatchColors: ['#282C34', '#D4AF37'],
    previewTone: {
      tintColor: 'rgba(212, 175, 55, 0.07)',
      opacity: 0.7,
    },
    nativeParams: {
      colorGains: [1.22, 1.0, 1.2],
      exposureComp: 0,
      whiteBalanceKelvin: 5600,
    },
    grade: {
      exposureStops: 0.08,
      contrast: 1.28,
      saturation: 1.22,
      temperature: 0.02,
      tint: -0.005,
      fade: 0.008,
    },
    liftGammaGain: {
      lift: [0.01, 0.0, -0.01],
      gamma: [1.04, 1.0, 0.96],
      gain: [1.04, 1.02, 0.98],
    },
  },
  {
    id: 'teal_orange',
    name: 'Teal & Orange',
    tagline: 'Hollywood blockbuster color split: moody teal shadows & luminous warm skin',
    category: 'Blockbuster',
    swatchColors: ['#0E4D64', '#FF8C42'],
    previewTone: {
      tintColor: 'rgba(255, 140, 66, 0.12)',
      opacity: 0.85,
    },
    nativeParams: {
      colorGains: [1.85, 1.02, 1.45],
      exposureComp: 0,
      whiteBalanceKelvin: 5800,
    },
    grade: {
      exposureStops: -0.05,
      contrast: 1.35,
      saturation: 1.3,
      temperature: 0.08,
      tint: -0.02,
      fade: 0.02,
    },
    liftGammaGain: {
      lift: [-0.03, 0.01, 0.05],
      gamma: [1.12, 0.98, 0.9],
      gain: [1.15, 1.05, 0.88],
    },
  },
  {
    id: 'kodak_2383',
    name: 'Kodak 2383 Print',
    tagline: 'Vintage Kodak Vision3 2383 motion picture print: rich blacks & organic warmth',
    category: 'Film Print',
    swatchColors: ['#3A1F04', '#D48828'],
    previewTone: {
      tintColor: 'rgba(212, 136, 40, 0.11)',
      opacity: 0.8,
    },
    nativeParams: {
      colorGains: [1.9, 1.05, 1.0],
      exposureComp: 0,
      whiteBalanceKelvin: 6000,
    },
    grade: {
      exposureStops: 0.02,
      contrast: 1.25,
      saturation: 1.15,
      temperature: 0.07,
      tint: 0.01,
      fade: 0.03,
    },
    liftGammaGain: {
      lift: [0.02, 0.01, -0.02],
      gamma: [1.08, 1.0, 0.94],
      gain: [1.1, 1.02, 0.92],
    },
  },
  {
    id: 'fuji_eterna',
    name: 'Fuji Eterna 500T',
    tagline: 'Subtle low-contrast film stock with creamy highlight rolloff & pastel tones',
    category: 'Film Print',
    swatchColors: ['#3C4A3E', '#9EAD86'],
    previewTone: {
      tintColor: 'rgba(158, 173, 134, 0.1)',
      opacity: 0.75,
    },
    nativeParams: {
      colorGains: [1.1, 1.08, 1.12],
      exposureComp: 0,
      whiteBalanceKelvin: 5200,
    },
    grade: {
      exposureStops: 0.0,
      contrast: 1.08,
      saturation: 0.92,
      temperature: -0.01,
      tint: -0.015,
      fade: 0.035,
    },
    liftGammaGain: {
      lift: [0.02, 0.025, 0.01],
      gamma: [0.98, 1.02, 0.99],
      gain: [0.98, 1.01, 0.96],
    },
  },
  {
    id: 'bleach_bypass',
    name: 'Bleach Bypass',
    tagline: 'Silver retention gritty contrast with desaturated tones and crushing blacks',
    category: 'Creative',
    swatchColors: ['#1C2127', '#88929A'],
    previewTone: {
      tintColor: 'rgba(136, 146, 154, 0.08)',
      opacity: 0.8,
    },
    nativeParams: {
      colorGains: [1.0, 1.0, 1.0],
      exposureComp: -1,
      whiteBalanceKelvin: 5000,
    },
    grade: {
      exposureStops: -0.15,
      contrast: 1.45,
      saturation: 0.55,
      temperature: -0.02,
      tint: 0.0,
      fade: 0.0,
    },
    liftGammaGain: {
      lift: [-0.04, -0.04, -0.03],
      gamma: [1.05, 1.05, 1.08],
      gain: [1.18, 1.18, 1.2],
    },
  },
  {
    id: 'golden_warmth',
    name: 'Golden Hour',
    tagline: 'Warm late-afternoon cinema glow with radiant highlights & rich amber skin',
    category: 'Creative',
    swatchColors: ['#7A3E00', '#F5A623'],
    previewTone: {
      tintColor: 'rgba(245, 166, 35, 0.14)',
      opacity: 0.85,
    },
    nativeParams: {
      colorGains: [2.15, 1.1, 0.8],
      exposureComp: 0,
      whiteBalanceKelvin: 6700,
    },
    grade: {
      exposureStops: 0.1,
      contrast: 1.18,
      saturation: 1.25,
      temperature: 0.12,
      tint: 0.02,
      fade: 0.015,
    },
    liftGammaGain: {
      lift: [0.02, 0.0, -0.03],
      gamma: [1.14, 1.04, 0.88],
      gain: [1.18, 1.06, 0.85],
    },
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk Neon',
    tagline: 'Stylized night cinema palette: intense electric cyan shadows and magenta flare',
    category: 'Creative',
    swatchColors: ['#00E5FF', '#FF007F'],
    previewTone: {
      tintColor: 'rgba(0, 229, 255, 0.1)',
      opacity: 0.8,
    },
    nativeParams: {
      colorGains: [1.3, 0.95, 2.1],
      exposureComp: 0,
      whiteBalanceKelvin: 4000,
    },
    grade: {
      exposureStops: -0.02,
      contrast: 1.32,
      saturation: 1.4,
      temperature: -0.15,
      tint: 0.12,
      fade: 0.02,
    },
    liftGammaGain: {
      lift: [-0.02, 0.03, 0.08],
      gamma: [1.1, 0.9, 1.2],
      gain: [1.15, 0.88, 1.25],
    },
  },
  {
    id: 'film_noir',
    name: 'Film Noir Silver',
    tagline: 'Classic Panavision black & white with deep velvet shadows & silver highlights',
    category: 'Film Print',
    swatchColors: ['#0A0A0A', '#E0E0E0'],
    previewTone: {
      tintColor: 'rgba(224, 224, 224, 0.05)',
      opacity: 0.7,
    },
    nativeParams: {
      colorGains: [1.0, 1.0, 1.0],
      exposureComp: 0,
      whiteBalanceKelvin: 5500,
    },
    grade: {
      exposureStops: 0.0,
      contrast: 1.38,
      saturation: 0.0,
      temperature: 0.0,
      tint: 0.0,
      fade: 0.015,
    },
    liftGammaGain: {
      lift: [-0.02, -0.02, -0.02],
      gamma: [1.05, 1.05, 1.05],
      gain: [1.12, 1.12, 1.12],
    },
  },
  {
    id: 'log_flat',
    name: 'Cinema LOG Flat',
    tagline: 'Maximum dynamic range unprocessed flat sensor curve (Un-graded RAW baseline)',
    category: 'LOG Conversion',
    swatchColors: ['#444444', '#777777'],
    previewTone: {
      tintColor: 'rgba(120, 120, 120, 0.05)',
      opacity: 0.5,
    },
    nativeParams: {
      colorGains: [1.05, 1.0, 1.05],
      exposureComp: 0,
      whiteBalanceKelvin: 5500,
    },
    grade: {
      exposureStops: 0.0,
      contrast: 0.88,
      saturation: 0.75,
      temperature: 0.0,
      tint: 0.0,
      fade: 0.05,
    },
    liftGammaGain: {
      lift: [0.04, 0.04, 0.04],
      gamma: [0.95, 0.95, 0.95],
      gain: [0.92, 0.92, 0.92],
    },
  },
];

export function getLutPresetById(id: string): CinemaLutPreset {
  return CINEMA_LUT_PRESETS.find(p => p.id === id) ?? CINEMA_LUT_PRESETS[0];
}

/** Apply a cinema LUT transformation to a normalized RGB triple [0..1] with blend intensity [0..1] */
export function applyCinemaLutToRgb(
  rgb: [number, number, number],
  preset: CinemaLutPreset,
  intensity = 1.0
): [number, number, number] {
  const blend = Math.max(0, Math.min(1, intensity));
  const {grade, liftGammaGain} = preset;

  // 1. Exposure
  const exposure = Math.pow(2, grade.exposureStops);
  let r = rgb[0] * exposure;
  let g = rgb[1] * exposure;
  let b = rgb[2] * exposure;

  // 2. Lift Gamma Gain
  r = Math.pow(Math.max(0, r + liftGammaGain.lift[0]), 1 / Math.max(0.1, liftGammaGain.gamma[0])) * liftGammaGain.gain[0];
  g = Math.pow(Math.max(0, g + liftGammaGain.lift[1]), 1 / Math.max(0.1, liftGammaGain.gamma[1])) * liftGammaGain.gain[1];
  b = Math.pow(Math.max(0, b + liftGammaGain.lift[2]), 1 / Math.max(0.1, liftGammaGain.gamma[2])) * liftGammaGain.gain[2];

  // 3. Contrast
  r = (r - 0.5) * grade.contrast + 0.5;
  g = (g - 0.5) * grade.contrast + 0.5;
  b = (b - 0.5) * grade.contrast + 0.5;

  // 4. Saturation
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  r = luma + (r - luma) * grade.saturation;
  g = luma + (g - luma) * grade.saturation;
  b = luma + (b - luma) * grade.saturation;

  // 5. Temperature, Tint & Fade
  r = r + grade.temperature + grade.fade;
  g = g + grade.tint + grade.fade;
  b = b - grade.temperature * 0.8 + grade.fade;

  // Clamp target
  const tr = Math.max(0, Math.min(1, r));
  const tg = Math.max(0, Math.min(1, g));
  const tb = Math.max(0, Math.min(1, b));

  // Blend with original
  return [
    rgb[0] * (1 - blend) + tr * blend,
    rgb[1] * (1 - blend) + tg * blend,
    rgb[2] * (1 - blend) + tb * blend,
  ];
}
