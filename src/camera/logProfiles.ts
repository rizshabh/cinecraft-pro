export interface CinemaLogProfile {
  id: string;
  name: string;
  curveName: string;
  colorSpace: string;
  latitudeStops: number;
  tagline: string;
  nativeParams: {
    logProfile: 'slog3' | 'logc' | 'clog' | 'dlog' | 'flat';
    colorGains: [number, number, number];
  };
}

export const CINEMA_LOG_PROFILES: CinemaLogProfile[] = [
  {
    id: 'slog3',
    name: 'Sony S-Log3',
    curveName: 'S-Log3 / S-Gamut3.Cine',
    colorSpace: 'S-Gamut3.Cine',
    latitudeStops: 15.0,
    tagline: 'Sony Venice / FX CineAlta profile with lifted shadows and 15 stops latitude',
    nativeParams: {
      logProfile: 'slog3',
      colorGains: [1.08, 1.0, 1.12],
    },
  },
  {
    id: 'logc',
    name: 'ARRI LogC3',
    curveName: 'LogC3 / Alexa Wide Gamut',
    colorSpace: 'Alexa Wide Gamut',
    latitudeStops: 14.5,
    tagline: 'Hollywood gold standard logarithmic curve with organic shoulder roll-off',
    nativeParams: {
      logProfile: 'logc',
      colorGains: [1.05, 1.0, 1.08],
    },
  },
  {
    id: 'clog',
    name: 'Canon C-Log2',
    curveName: 'C-Log2 / Cinema Gamut',
    colorSpace: 'Cinema Gamut',
    latitudeStops: 16.0,
    tagline: 'Canon Cinema EOS curve engineered for skin tones and maximum shadow latitude',
    nativeParams: {
      logProfile: 'clog',
      colorGains: [1.04, 1.0, 1.06],
    },
  },
  {
    id: 'dlog',
    name: 'DJI D-Log M',
    curveName: 'D-Log M / Rec.709',
    colorSpace: 'Rec.709 Flat',
    latitudeStops: 13.0,
    tagline: 'Calibrated flat profile for high-detail gimbal and mobile sensor recording',
    nativeParams: {
      logProfile: 'dlog',
      colorGains: [1.02, 1.0, 1.03],
    },
  },
  {
    id: 'flat',
    name: 'Universal Cine Flat',
    curveName: 'Rec.709 Cinema Flat',
    colorSpace: 'Rec.709 Flat',
    latitudeStops: 12.0,
    tagline: 'Universal wide latitude sensor curve with zero digital sharpening halos',
    nativeParams: {
      logProfile: 'flat',
      colorGains: [1.0, 1.0, 1.0],
    },
  },
];

export function getLogProfileById(id: string): CinemaLogProfile {
  return CINEMA_LOG_PROFILES.find(p => p.id === id) || CINEMA_LOG_PROFILES[0];
}
