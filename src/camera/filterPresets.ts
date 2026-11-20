export type FilterCategory = 'All' | 'Trending' | 'Cinematic' | 'Film' | 'Vintage' | 'Aesthetic' | 'Vivid' | 'Portrait' | 'B&W';

export interface FilterPreset {
  id: string;
  name: string;
  category: 'Trending' | 'Cinematic' | 'Film' | 'Vintage' | 'Aesthetic' | 'Vivid' | 'Portrait' | 'B&W';
  tagline: string;
  swatchColors: [string, string];
  nativeParams: {
    filterEffect?: 'none' | 'mono' | 'sepia' | 'aqua' | 'negative' | 'solarize';
    colorGains?: [number, number, number]; // [red, green, blue]
    exposureComp?: number;
    whiteBalanceKelvin?: number;
  };
  previewOverlay?: {
    tintColor: string;
    opacity: number;
  };
}

export const FILTER_CATEGORIES: FilterCategory[] = [
  'All',
  'Trending',
  'Cinematic',
  'Film',
  'Vintage',
  'Aesthetic',
  'Vivid',
  'Portrait',
  'B&W',
];

export const CAPCUT_FILTER_PRESETS: FilterPreset[] = [
  // Neutral / Clean
  {
    id: 'original',
    name: 'Original',
    category: 'Trending',
    tagline: 'True to life natural camera feed',
    swatchColors: ['#555555', '#222222'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.0, 1.0, 1.0],
      exposureComp: 0,
      whiteBalanceKelvin: 5500,
    },
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    category: 'Trending',
    tagline: 'Classic cinema tone with balanced contrast',
    swatchColors: ['#2B4C7E', '#D97724'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.7, 1.05, 1.4],
      exposureComp: 0,
      whiteBalanceKelvin: 5400,
    },
    previewOverlay: {
      tintColor: 'rgba(217, 119, 36, 0.08)',
      opacity: 0.8,
    },
  },
  {
    id: 'warm_sunset',
    name: 'Warm',
    category: 'Trending',
    tagline: 'Golden hour warmth and rich sunset tones',
    swatchColors: ['#E65C00', '#F9D423'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [2.2, 1.2, 0.7],
      exposureComp: 1,
      whiteBalanceKelvin: 6800,
    },
    previewOverlay: {
      tintColor: 'rgba(249, 212, 35, 0.12)',
      opacity: 0.85,
    },
  },
  {
    id: 'cool_breeze',
    name: 'Cool',
    category: 'Trending',
    tagline: 'Clean Nordic cyan and soft blue shadow tint',
    swatchColors: ['#2193b0', '#6dd5ed'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [0.85, 1.05, 1.9],
      exposureComp: 0,
      whiteBalanceKelvin: 4200,
    },
    previewOverlay: {
      tintColor: 'rgba(109, 213, 237, 0.10)',
      opacity: 0.8,
    },
  },
  {
    id: 'kodak_film',
    name: 'Film',
    category: 'Trending',
    tagline: 'Timeless 35mm analog film aesthetic',
    swatchColors: ['#B8860B', '#3E2723'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.5, 1.15, 0.9],
      exposureComp: 0,
      whiteBalanceKelvin: 5800,
    },
    previewOverlay: {
      tintColor: 'rgba(184, 134, 11, 0.10)',
      opacity: 0.85,
    },
  },

  // Cinematic Category
  {
    id: 'cine_teal_orange',
    name: 'Teal & Orange',
    category: 'Cinematic',
    tagline: 'Blockbuster movie palette with golden highlights',
    swatchColors: ['#008080', '#FF7F50'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.9, 0.95, 1.6],
      exposureComp: 0,
      whiteBalanceKelvin: 5200,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 140, 60, 0.08)',
      opacity: 0.8,
    },
  },
  {
    id: 'hollywood_gold',
    name: 'Hollywood Gold',
    category: 'Cinematic',
    tagline: 'Warm rich golden cinema hues',
    swatchColors: ['#D4AF37', '#8B6508'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [2.1, 1.15, 0.75],
      exposureComp: 1,
      whiteBalanceKelvin: 6500,
    },
    previewOverlay: {
      tintColor: 'rgba(235, 175, 45, 0.12)',
      opacity: 0.9,
    },
  },
  {
    id: 'indie_film',
    name: 'Indie Mood',
    category: 'Cinematic',
    tagline: 'Muted shadows with atmospheric cinematic tone',
    swatchColors: ['#3A506B', '#1C2541'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.15, 1.1, 1.35],
      exposureComp: -1,
      whiteBalanceKelvin: 4800,
    },
    previewOverlay: {
      tintColor: 'rgba(58, 80, 107, 0.10)',
      opacity: 0.8,
    },
  },
  {
    id: 'anamorphic_blue',
    name: 'Cyber Blue',
    category: 'Cinematic',
    tagline: 'Cool sci-fi anamorphic flare balance',
    swatchColors: ['#00B4D8', '#0077B6'],
    nativeParams: {
      filterEffect: 'aqua',
      colorGains: [0.85, 1.1, 2.2],
      exposureComp: 0,
      whiteBalanceKelvin: 4000,
    },
    previewOverlay: {
      tintColor: 'rgba(0, 180, 216, 0.10)',
      opacity: 0.85,
    },
  },

  // Vintage & Retro Category
  {
    id: 'super_8',
    name: 'Super 8mm',
    category: 'Vintage',
    tagline: '1970s nostalgic home movie warmth',
    swatchColors: ['#E76F51', '#F4A261'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [2.2, 1.25, 0.7],
      exposureComp: 1,
      whiteBalanceKelvin: 6800,
    },
    previewOverlay: {
      tintColor: 'rgba(244, 162, 97, 0.14)',
      opacity: 0.9,
    },
  },
  {
    id: 'kodak_35mm',
    name: 'Kodak 35mm',
    category: 'Vintage',
    tagline: 'Iconic analog film color and gentle roll-off',
    swatchColors: ['#FFB703', '#FB8500'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.85, 1.2, 0.85],
      exposureComp: 0,
      whiteBalanceKelvin: 6000,
    },
    previewOverlay: {
      tintColor: 'rgba(251, 133, 0, 0.10)',
      opacity: 0.85,
    },
  },
  {
    id: 'polaroid_84',
    name: 'Polaroid 84',
    category: 'Vintage',
    tagline: 'Faded vintage pastel with lifted shadows',
    swatchColors: ['#E9C46A', '#2A9D8F'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.6, 1.25, 1.1],
      exposureComp: 1,
      whiteBalanceKelvin: 5800,
    },
    previewOverlay: {
      tintColor: 'rgba(233, 196, 106, 0.12)',
      opacity: 0.8,
    },
  },
  {
    id: 'vhs_retro',
    name: 'VHS 1995',
    category: 'Vintage',
    tagline: '90s camcorder analog chromatic balance',
    swatchColors: ['#E63946', '#457B9D'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.7, 1.0, 1.45],
      exposureComp: 0,
      whiteBalanceKelvin: 5400,
    },
    previewOverlay: {
      tintColor: 'rgba(230, 57, 70, 0.08)',
      opacity: 0.75,
    },
  },
  {
    id: 'sepia_classic',
    name: 'Antique Sepia',
    category: 'Vintage',
    tagline: 'True sepia tone antique monochrome',
    swatchColors: ['#704214', '#D2B48C'],
    nativeParams: {
      filterEffect: 'sepia',
      colorGains: [2.0, 1.4, 0.8],
      exposureComp: 0,
      whiteBalanceKelvin: 6500,
    },
    previewOverlay: {
      tintColor: 'rgba(112, 66, 20, 0.18)',
      opacity: 0.95,
    },
  },

  // Aesthetic Category
  {
    id: 'golden_hour',
    name: 'Golden Hour',
    category: 'Aesthetic',
    tagline: 'Dreamy late afternoon golden sun flare',
    swatchColors: ['#F39C12', '#E67E22'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [2.3, 1.15, 0.65],
      exposureComp: 1,
      whiteBalanceKelvin: 7000,
    },
    previewOverlay: {
      tintColor: 'rgba(243, 156, 18, 0.14)',
      opacity: 0.9,
    },
  },
  {
    id: 'sunset_bliss',
    name: 'Sunset Bliss',
    category: 'Aesthetic',
    tagline: 'Romantic pink-gold sunset gradient',
    swatchColors: ['#FF4E50', '#F9D423'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [2.2, 0.9, 1.2],
      exposureComp: 0,
      whiteBalanceKelvin: 6200,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 78, 80, 0.10)',
      opacity: 0.85,
    },
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk',
    category: 'Aesthetic',
    tagline: 'Electric neon violet and vivid cyan',
    swatchColors: ['#FF007F', '#00F0FF'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.9, 0.8, 2.3],
      exposureComp: 0,
      whiteBalanceKelvin: 4600,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 0, 127, 0.10)',
      opacity: 0.85,
    },
  },
  {
    id: 'matcha_vibe',
    name: 'Matcha Earth',
    category: 'Aesthetic',
    tagline: 'Clean aesthetic green and tranquil tones',
    swatchColors: ['#588157', '#A3B18A'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [0.95, 1.5, 1.05],
      exposureComp: 0,
      whiteBalanceKelvin: 5200,
    },
    previewOverlay: {
      tintColor: 'rgba(88, 129, 87, 0.10)',
      opacity: 0.8,
    },
  },
  {
    id: 'pastel_dream',
    name: 'Pastel Dream',
    category: 'Aesthetic',
    tagline: 'Soft low-contrast ethereal glow',
    swatchColors: ['#D8B4F8', '#C4F1F9'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.4, 1.25, 1.45],
      exposureComp: 1,
      whiteBalanceKelvin: 5600,
    },
    previewOverlay: {
      tintColor: 'rgba(216, 180, 248, 0.12)',
      opacity: 0.8,
    },
  },

  // Vivid Category
  {
    id: 'ultra_vivid',
    name: 'Ultra Vivid',
    category: 'Vivid',
    tagline: 'High saturation punchy primary colors',
    swatchColors: ['#FF0055', '#FFCC00'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.45, 1.35, 1.4],
      exposureComp: 0,
      whiteBalanceKelvin: 5500,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 204, 0, 0.08)',
      opacity: 0.7,
    },
  },
  {
    id: 'summer_pop',
    name: 'Summer Pop',
    category: 'Vivid',
    tagline: 'Vibrant tropical warmth and crisp skies',
    swatchColors: ['#06D6A0', '#FFD166'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.6, 1.3, 1.15],
      exposureComp: 1,
      whiteBalanceKelvin: 5900,
    },
    previewOverlay: {
      tintColor: 'rgba(6, 214, 160, 0.08)',
      opacity: 0.75,
    },
  },
  {
    id: 'clean_crisp',
    name: 'Clean Crisp',
    category: 'Vivid',
    tagline: 'Modern high-clarity commercial look',
    swatchColors: ['#E0FBFC', '#3D5A80'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.1, 1.15, 1.3],
      exposureComp: 0,
      whiteBalanceKelvin: 5100,
    },
    previewOverlay: {
      tintColor: 'rgba(224, 251, 252, 0.06)',
      opacity: 0.6,
    },
  },

  // Portrait Category
  {
    id: 'soft_portrait',
    name: 'Soft Glow',
    category: 'Portrait',
    tagline: 'Warm skin radiance with smooth highlights',
    swatchColors: ['#F7A072', '#EDDCD2'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.65, 1.25, 1.05],
      exposureComp: 1,
      whiteBalanceKelvin: 5800,
    },
    previewOverlay: {
      tintColor: 'rgba(247, 160, 114, 0.10)',
      opacity: 0.8,
    },
  },
  {
    id: 'creamy_latte',
    name: 'Creamy Latte',
    category: 'Portrait',
    tagline: 'Neutral creamy skin tones with organic warmth',
    swatchColors: ['#CDB4DB', '#FFC8DD'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.5, 1.2, 1.1],
      exposureComp: 0,
      whiteBalanceKelvin: 5600,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 200, 221, 0.09)',
      opacity: 0.75,
    },
  },
  {
    id: 'porcelain',
    name: 'Porcelain Cool',
    category: 'Portrait',
    tagline: 'Clean luminous cool-toned portrait',
    swatchColors: ['#BEE1E6', '#FDE2E4'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.1, 1.15, 1.4],
      exposureComp: 1,
      whiteBalanceKelvin: 4900,
    },
    previewOverlay: {
      tintColor: 'rgba(190, 225, 230, 0.08)',
      opacity: 0.7,
    },
  },

  // B&W Category
  {
    id: 'film_noir',
    name: 'Film Noir',
    category: 'B&W',
    tagline: 'High contrast dramatic deep monochrome',
    swatchColors: ['#000000', '#666666'],
    nativeParams: {
      filterEffect: 'mono',
      exposureComp: -1,
    },
    previewOverlay: {
      tintColor: 'rgba(0, 0, 0, 0.15)',
      opacity: 0.9,
    },
  },
  {
    id: 'silverscreen',
    name: 'Silverscreen',
    category: 'B&W',
    tagline: 'Vintage silver halide film grain style',
    swatchColors: ['#333333', '#CCCCCC'],
    nativeParams: {
      filterEffect: 'mono',
      exposureComp: 0,
    },
    previewOverlay: {
      tintColor: 'rgba(50, 50, 50, 0.10)',
      opacity: 0.85,
    },
  },
  {
    id: 'classic_mono',
    name: 'Mono Pure',
    category: 'B&W',
    tagline: 'Neutral balanced black & white balance',
    swatchColors: ['#222222', '#888888'],
    nativeParams: {
      filterEffect: 'mono',
      exposureComp: 0,
    },
  },

  // Expanded CapCut Viral Filters
  {
    id: 'oppenheimer',
    name: 'Oppenheimer',
    category: 'Cinematic',
    tagline: 'High-contrast IMAX 70mm silver cinema palette',
    swatchColors: ['#1A1A1A', '#E0A96D'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.6, 1.1, 1.2],
      exposureComp: -1,
      whiteBalanceKelvin: 5000,
    },
    previewOverlay: {
      tintColor: 'rgba(224, 169, 109, 0.08)',
      opacity: 0.85,
    },
  },
  {
    id: 'dune_amber',
    name: 'Dune Sand',
    category: 'Cinematic',
    tagline: 'Epic desert amber and deep golden shadows',
    swatchColors: ['#C68642', '#8B5A2B'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [2.3, 1.25, 0.65],
      exposureComp: 0,
      whiteBalanceKelvin: 7000,
    },
    previewOverlay: {
      tintColor: 'rgba(198, 134, 66, 0.14)',
      opacity: 0.9,
    },
  },
  {
    id: 'cyberpunk_tokyo',
    name: 'Tokyo Neon',
    category: 'Aesthetic',
    tagline: 'Cyberpunk electric cyan and magenta night glow',
    swatchColors: ['#00F0FF', '#FF007F'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.4, 0.95, 2.1],
      exposureComp: 0,
      whiteBalanceKelvin: 4000,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 0, 127, 0.10)',
      opacity: 0.85,
    },
  },
  {
    id: 'kodak_portra',
    name: 'Portra 400',
    category: 'Film',
    tagline: 'Legendary Kodak color negative film with creamy skin',
    swatchColors: ['#E8B298', '#ED765E'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.7, 1.2, 0.95],
      exposureComp: 0,
      whiteBalanceKelvin: 5700,
    },
    previewOverlay: {
      tintColor: 'rgba(232, 178, 152, 0.10)',
      opacity: 0.85,
    },
  },
  {
    id: 'fuji_pro400h',
    name: 'Fuji Pro 400H',
    category: 'Film',
    tagline: 'Pastel cyan shadows with airy bright highlights',
    swatchColors: ['#99D5C9', '#F4ACB7'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.1, 1.25, 1.5],
      exposureComp: 1,
      whiteBalanceKelvin: 5000,
    },
    previewOverlay: {
      tintColor: 'rgba(153, 213, 201, 0.09)',
      opacity: 0.8,
    },
  },
  {
    id: 'cam_1998',
    name: '1998 Cam',
    category: 'Vintage',
    tagline: 'Disposable film camera nostalgia with warm flash glow',
    swatchColors: ['#FF9A00', '#D11149'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.9, 1.15, 0.85],
      exposureComp: 1,
      whiteBalanceKelvin: 6200,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 154, 0, 0.11)',
      opacity: 0.85,
    },
  },
  {
    id: 'vhs_retro',
    name: 'VHS 1985',
    category: 'Vintage',
    tagline: 'Analog tape color shift and nostalgic home video warmth',
    swatchColors: ['#00A896', '#028090'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.2, 1.3, 1.35],
      exposureComp: 0,
      whiteBalanceKelvin: 5300,
    },
    previewOverlay: {
      tintColor: 'rgba(0, 168, 150, 0.10)',
      opacity: 0.8,
    },
  },
  {
    id: 'cinestill_800t',
    name: 'CineStill 800T',
    category: 'Film',
    tagline: 'Tungsten-balanced cinema emulsion with neon red halation',
    swatchColors: ['#0077B6', '#E63946'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.35, 1.05, 1.85],
      exposureComp: 0,
      whiteBalanceKelvin: 4400,
    },
    previewOverlay: {
      tintColor: 'rgba(230, 57, 70, 0.08)',
      opacity: 0.85,
    },
  },
  {
    id: 'golden_hour',
    name: 'Golden Hour',
    category: 'Aesthetic',
    tagline: 'Dreamy low-angle sunlight radiance across the scene',
    swatchColors: ['#F7B801', '#F18701'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [2.3, 1.2, 0.65],
      exposureComp: 1,
      whiteBalanceKelvin: 6900,
    },
    previewOverlay: {
      tintColor: 'rgba(247, 184, 1, 0.14)',
      opacity: 0.9,
    },
  },
  {
    id: 'cotton_candy',
    name: 'Cotton Candy',
    category: 'Aesthetic',
    tagline: 'Dreamy pastel pinks and sky blue dreamy ambiance',
    swatchColors: ['#FFC6FF', '#BDB2FF'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.4, 1.15, 1.6],
      exposureComp: 1,
      whiteBalanceKelvin: 5200,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 198, 255, 0.11)',
      opacity: 0.8,
    },
  },
  {
    id: 'velvet_peach',
    name: 'Velvet Peach',
    category: 'Portrait',
    tagline: 'Velvety peachy cheek tones and soft luminous complexion',
    swatchColors: ['#F4A261', '#E76F51'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.8, 1.25, 0.95],
      exposureComp: 1,
      whiteBalanceKelvin: 6000,
    },
    previewOverlay: {
      tintColor: 'rgba(244, 162, 97, 0.10)',
      opacity: 0.85,
    },
  },
  {
    id: 'studio_glam',
    name: 'Studio Glam',
    category: 'Portrait',
    tagline: 'High-end beauty editorial brightness and crisp focus',
    swatchColors: ['#F8F9FA', '#E9ECEF'],
    nativeParams: {
      filterEffect: 'none',
      colorGains: [1.2, 1.2, 1.25],
      exposureComp: 1,
      whiteBalanceKelvin: 5500,
    },
    previewOverlay: {
      tintColor: 'rgba(255, 255, 255, 0.08)',
      opacity: 0.7,
    },
  },
  {
    id: 'tri_x_400',
    name: 'Tri-X 400',
    category: 'B&W',
    tagline: 'Punchy street photography monochrome with gritty soul',
    swatchColors: ['#111111', '#888888'],
    nativeParams: {
      filterEffect: 'mono',
      exposureComp: 0,
    },
    previewOverlay: {
      tintColor: 'rgba(20, 20, 20, 0.12)',
      opacity: 0.9,
    },
  },
  {
    id: 'matte_charcoal',
    name: 'Charcoal Matte',
    category: 'B&W',
    tagline: 'Lifted velvety blacks and subdued matte silver highlights',
    swatchColors: ['#2B2D42', '#8D99AE'],
    nativeParams: {
      filterEffect: 'mono',
      exposureComp: 1,
    },
    previewOverlay: {
      tintColor: 'rgba(43, 45, 66, 0.10)',
      opacity: 0.85,
    },
  },
];
