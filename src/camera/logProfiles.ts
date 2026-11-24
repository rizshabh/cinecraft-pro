export interface CinemaLogProfile {
  id: string;
  name: string;
  curveName: string;
  colorSpace: string;
  middleGreyPercent: number;
  tagline: string;
  nativeParams: {
    logProfile: 'slog3' | 'logc' | 'clog' | 'dlog' | 'flat';
    colorGains?: [number, number, number];
  };
}

export const CINEMA_LOG_PROFILES: CinemaLogProfile[] = [
  {
    id: 'slog3',
    name: 'S-Log3',
    curveName: 'Sony S-Log3',
    colorSpace: 'Rec.709',
    middleGreyPercent: 41,
    tagline: 'Sony S-Log3 gamma · grade with an S-Log3 → Rec.709 transform',
    nativeParams: {
      logProfile: 'slog3',
    },
  },
  {
    id: 'logc',
    name: 'LogC3',
    curveName: 'ARRI LogC3 (EI 800)',
    colorSpace: 'Rec.709',
    middleGreyPercent: 39,
    tagline: 'ARRI LogC3 EI 800 gamma · grade with a LogC3 → Rec.709 transform',
    nativeParams: {
      logProfile: 'logc',
    },
  },
  {
    id: 'clog',
    name: 'C-Log2',
    curveName: 'Canon Log 2',
    colorSpace: 'Rec.709',
    middleGreyPercent: 40,
    tagline: 'Canon Log 2 gamma · grade with a C-Log2 → Rec.709 transform',
    nativeParams: {
      logProfile: 'clog',
    },
  },
  {
    id: 'dlog',
    name: 'D-Log',
    curveName: 'DJI D-Log',
    colorSpace: 'Rec.709',
    middleGreyPercent: 40,
    tagline: 'DJI D-Log gamma · grade with a D-Log → Rec.709 transform',
    nativeParams: {
      logProfile: 'dlog',
    },
  },
  {
    id: 'flat',
    name: 'Cine Flat',
    curveName: 'Cine Flat (sRGB-based)',
    colorSpace: 'Rec.709',
    middleGreyPercent: 45,
    tagline: 'Gentle flat curve for grading by eye — no conversion LUT needed',
    nativeParams: {
      logProfile: 'flat',
    },
  },
];

export function getLogProfileById(id: string): CinemaLogProfile {
  return CINEMA_LOG_PROFILES.find(p => p.id === id) || CINEMA_LOG_PROFILES[0];
}
