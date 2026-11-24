import {gradeColor, THUMBNAIL_SCENE} from './filterGrade';
import type {FilterEffect, FilterGrade} from './filterGrade';

export type FilterCategory = 'All' | 'Trending' | 'Cinematic' | 'Film' | 'Vintage' | 'Aesthetic' | 'Vivid' | 'Portrait' | 'B&W';

export interface FilterPreset {
  id: string;
  name: string;
  category: Exclude<FilterCategory, 'All'>;
  tagline: string;
  /** Colour grade rendered in-camera via native tone curves. */
  grade: FilterGrade;
  /** THUMBNAIL_SCENE colours with this filter applied (for the picker swatch). */
  swatchColors: string[];
  nativeParams: {
    filterEffect: FilterEffect;
  };
}

interface FilterDefinition {
  id: string;
  name: string;
  category: Exclude<FilterCategory, 'All'>;
  tagline: string;
  effect?: Exclude<FilterEffect, 'none'>;
  grade: FilterGrade;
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

const FILTER_DEFINITIONS: FilterDefinition[] = [
  // Trending
  {id: 'original', name: 'Original', category: 'Trending', tagline: 'Untouched camera colour', grade: {}},
  {
    id: 'cinematic',
    name: 'Cinematic',
    category: 'Trending',
    tagline: 'Balanced cinema contrast, cool shadows, warm skin',
    grade: {contrast: 0.12, shadows: [-0.03, 0, 0.04], highlights: [0.03, 0.01, -0.02], rolloff: 0.03},
  },
  {
    id: 'warm',
    name: 'Warm',
    category: 'Trending',
    tagline: 'Soft golden warmth',
    grade: {temperature: 0.55, highlights: [0.02, 0.01, -0.02]},
  },
  {
    id: 'cool',
    name: 'Cool',
    category: 'Trending',
    tagline: 'Clean Nordic blue',
    grade: {temperature: -0.5, tint: -0.05, shadows: [-0.01, 0, 0.03]},
  },
  {
    id: 'film',
    name: 'Film',
    category: 'Trending',
    tagline: 'Gentle 35mm print look',
    grade: {
      contrast: 0.05,
      fade: 0.05,
      rolloff: 0.05,
      temperature: 0.15,
      shadows: [0, 0.01, 0.03],
      highlights: [0.03, 0.02, -0.02],
    },
  },

  // Cinematic
  {
    id: 'teal_orange',
    name: 'Teal & Orange',
    category: 'Cinematic',
    tagline: 'Blockbuster complementary palette',
    grade: {contrast: 0.18, temperature: 0.1, shadows: [-0.06, 0.01, 0.06], highlights: [0.06, 0.02, -0.05]},
  },
  {
    id: 'hollywood_gold',
    name: 'Hollywood Gold',
    category: 'Cinematic',
    tagline: 'Rich amber prestige drama',
    grade: {contrast: 0.15, temperature: 0.45, highlights: [0.04, 0.02, -0.04], rolloff: 0.04},
  },
  {
    id: 'indie_mood',
    name: 'Indie Mood',
    category: 'Cinematic',
    tagline: 'Muted, low-contrast, a little green',
    grade: {contrast: -0.15, fade: 0.06, tint: -0.2, shadows: [0, 0.02, 0.02]},
  },
  {
    id: 'night_blue',
    name: 'Night Blue',
    category: 'Cinematic',
    tagline: 'Moonlit cyan blockbuster night',
    grade: {exposure: -0.2, contrast: 0.2, temperature: -0.6, shadows: [-0.03, 0.01, 0.06]},
  },
  {
    id: 'atomic',
    name: 'Atomic',
    category: 'Cinematic',
    tagline: 'High-contrast warm period epic',
    grade: {contrast: 0.35, temperature: 0.3, highlights: [0.03, 0.01, -0.03], fade: 0.02},
  },
  {
    id: 'desert',
    name: 'Desert',
    category: 'Cinematic',
    tagline: 'Sun-bleached sand and spice',
    grade: {contrast: 0.1, temperature: 0.7, tint: 0.05, highlights: [0.03, 0, -0.05], rolloff: 0.05},
  },
  {
    id: 'thriller',
    name: 'Thriller',
    category: 'Cinematic',
    tagline: 'Sickly green-cyan tension',
    grade: {exposure: -0.1, contrast: 0.25, tint: -0.35, shadows: [-0.03, 0.02, 0.02]},
  },

  // Film
  {
    id: 'portra',
    name: 'Portra 400',
    category: 'Film',
    tagline: 'Warm pastel skin, gentle contrast',
    grade: {
      contrast: -0.05,
      fade: 0.03,
      temperature: 0.25,
      tint: 0.05,
      highlights: [0.02, 0.01, -0.01],
      rolloff: 0.04,
    },
  },
  {
    id: 'fuji_400h',
    name: 'Fuji 400H',
    category: 'Film',
    tagline: 'Airy minty greens, cool highlights',
    grade: {contrast: -0.05, fade: 0.04, tint: -0.12, highlights: [-0.01, 0.01, 0.02], exposure: 0.1},
  },
  {
    id: 'cinestill',
    name: 'CineStill 800T',
    category: 'Film',
    tagline: 'Tungsten night stock, cyan shadows',
    grade: {contrast: 0.12, temperature: -0.45, shadows: [-0.02, 0.02, 0.05], highlights: [0.04, 0, -0.01]},
  },
  {
    id: 'ektar',
    name: 'Ektar 100',
    category: 'Film',
    tagline: 'Saturated, punchy landscape stock',
    grade: {contrast: 0.28, temperature: 0.1, highlights: [0.02, 0, -0.02]},
  },
  {
    id: 'gold_200',
    name: 'Gold 200',
    category: 'Film',
    tagline: 'Sunny consumer film warmth',
    grade: {contrast: 0.08, fade: 0.03, temperature: 0.5, highlights: [0.03, 0.02, -0.03]},
  },

  // Vintage
  {
    id: 'super8',
    name: 'Super 8',
    category: 'Vintage',
    tagline: 'Faded home-movie warmth',
    grade: {contrast: 0.1, fade: 0.1, rolloff: 0.08, temperature: 0.45, shadows: [0.03, 0.01, -0.02]},
  },
  {
    id: 'polaroid',
    name: 'Polaroid',
    category: 'Vintage',
    tagline: 'Instant-film creamy fade',
    grade: {
      contrast: -0.1,
      fade: 0.12,
      rolloff: 0.06,
      tint: 0.1,
      highlights: [0.02, 0.02, -0.03],
      shadows: [0, 0.01, 0.04],
    },
  },
  {
    id: 'vhs',
    name: 'VHS 1985',
    category: 'Vintage',
    tagline: 'Washed magenta tape bleed',
    grade: {contrast: -0.1, fade: 0.1, rolloff: 0.08, tint: 0.3, shadows: [0.03, -0.01, 0.04]},
  },
  {
    id: 'cam_1998',
    name: '1998 Cam',
    category: 'Vintage',
    tagline: 'Early digital camcorder',
    grade: {contrast: 0.2, temperature: -0.15, tint: -0.1, rolloff: 0.06},
  },
  {
    id: 'sepia',
    name: 'Sepia',
    category: 'Vintage',
    tagline: 'Antique toned print',
    effect: 'sepia',
    grade: {contrast: 0.05, fade: 0.06, rolloff: 0.05},
  },

  // Aesthetic
  {
    id: 'golden_hour',
    name: 'Golden Hour',
    category: 'Aesthetic',
    tagline: 'Late-sun glow',
    grade: {exposure: 0.1, temperature: 0.75, tint: 0.08, highlights: [0.04, 0.02, -0.03], rolloff: 0.04},
  },
  {
    id: 'tokyo_neon',
    name: 'Tokyo Neon',
    category: 'Aesthetic',
    tagline: 'Magenta-cyan city lights',
    grade: {contrast: 0.22, tint: 0.35, shadows: [-0.02, -0.01, 0.07], highlights: [0.05, -0.01, 0.03]},
  },
  {
    id: 'matcha',
    name: 'Matcha',
    category: 'Aesthetic',
    tagline: 'Earthy soft greens',
    grade: {contrast: -0.08, fade: 0.05, tint: -0.3, temperature: 0.15},
  },
  {
    id: 'pastel',
    name: 'Pastel',
    category: 'Aesthetic',
    tagline: 'Light, dreamy and soft',
    grade: {exposure: 0.25, contrast: -0.2, fade: 0.08, tint: 0.1, shadows: [0.01, 0, 0.03]},
  },
  {
    id: 'cotton_candy',
    name: 'Cotton Candy',
    category: 'Aesthetic',
    tagline: 'Pink highlights, blue shadows',
    grade: {exposure: 0.1, contrast: -0.05, fade: 0.05, shadows: [-0.01, 0, 0.05], highlights: [0.05, 0, 0.03]},
  },

  // Vivid
  {id: 'vivid', name: 'Vivid', category: 'Vivid', tagline: 'Deep blacks, bright pop', grade: {contrast: 0.35, exposure: 0.05}},
  {
    id: 'summer',
    name: 'Summer',
    category: 'Vivid',
    tagline: 'Bright warm holiday colour',
    grade: {exposure: 0.15, contrast: 0.2, temperature: 0.3},
  },
  {
    id: 'crisp',
    name: 'Crisp',
    category: 'Vivid',
    tagline: 'Clean neutral clarity',
    grade: {contrast: 0.25, temperature: -0.1, rolloff: 0},
  },

  // Portrait
  {
    id: 'soft_glow',
    name: 'Soft Glow',
    category: 'Portrait',
    tagline: 'Lifted shadows, flattering skin',
    grade: {exposure: 0.15, contrast: -0.15, fade: 0.04, temperature: 0.15, rolloff: 0.05},
  },
  {
    id: 'latte',
    name: 'Latte',
    category: 'Portrait',
    tagline: 'Creamy warm-brown tones',
    grade: {contrast: -0.05, fade: 0.06, temperature: 0.35, shadows: [0.03, 0.01, -0.02]},
  },
  {
    id: 'porcelain',
    name: 'Porcelain',
    category: 'Portrait',
    tagline: 'Cool bright clean skin',
    grade: {exposure: 0.2, contrast: -0.05, temperature: -0.25, tint: 0.08},
  },
  {
    id: 'studio',
    name: 'Studio',
    category: 'Portrait',
    tagline: 'Polished commercial contrast',
    grade: {contrast: 0.15, temperature: 0.1, rolloff: 0.04},
  },

  // B&W
  {id: 'mono', name: 'Mono', category: 'B&W', tagline: 'Neutral black & white', effect: 'mono', grade: {mono: true}},
  {
    id: 'noir',
    name: 'Noir',
    category: 'B&W',
    tagline: 'Hard, inky film noir',
    effect: 'mono',
    grade: {mono: true, contrast: 0.45, exposure: -0.15},
  },
  {
    id: 'silver',
    name: 'Silver',
    category: 'B&W',
    tagline: 'Bright silver-screen glow',
    effect: 'mono',
    grade: {mono: true, exposure: 0.15, contrast: 0.1, rolloff: 0.04},
  },
  {
    id: 'tri_x',
    name: 'Tri-X 400',
    category: 'B&W',
    tagline: 'Gritty reportage contrast',
    effect: 'mono',
    grade: {mono: true, contrast: 0.3, fade: 0.03},
  },
  {
    id: 'charcoal',
    name: 'Charcoal',
    category: 'B&W',
    tagline: 'Matte faded monochrome',
    effect: 'mono',
    grade: {mono: true, contrast: -0.1, fade: 0.12, rolloff: 0.06},
  },
];

export const FILTER_PRESETS: FilterPreset[] = FILTER_DEFINITIONS.map(({effect, ...rest}) => ({
  ...rest,
  nativeParams: {filterEffect: effect ?? 'none'},
  swatchColors: THUMBNAIL_SCENE.map(color => gradeColor(color, rest.grade, effect)),
}));

/** @deprecated legacy alias — use FILTER_PRESETS. */
export const CAPCUT_FILTER_PRESETS = FILTER_PRESETS;

export const isNeutralFilter = (preset: FilterPreset): boolean =>
  preset.nativeParams.filterEffect === 'none' && Object.keys(preset.grade).length === 0;
