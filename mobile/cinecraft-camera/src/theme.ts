/** CineCraft Pro design tokens — one palette for every screen. */
export const theme = {
  bg: '#000000',
  surface: '#0E0E10',
  surface2: '#17171A',
  surface3: '#222226',
  line: 'rgba(255, 255, 255, 0.08)',
  lineStrong: 'rgba(255, 255, 255, 0.16)',
  text: '#FFFFFF',
  textDim: 'rgba(255, 255, 255, 0.62)',
  textFaint: 'rgba(255, 255, 255, 0.38)',
  accent: '#FFB534',
  accentSoft: 'rgba(255, 181, 52, 0.14)',
  /** Text/icons placed ON an accent fill. */
  onAccent: '#121212',
  rec: '#E5252A',
  ok: '#3DDC84',
  radius: 14,
  /** Primary action (buttons like Export, Save, Record take). */
  primary: '#FFB534',
  primarySoft: 'rgba(255, 181, 52, 0.14)',
  /** Selected segment: neutral white, like pro desktop apps. */
  selected: '#3A3A40',
  /** Function colours: each tool family has its own colour so the UI reads at a glance. */
  c: {
    blue: '#4C8DFF', sky: '#38BDF8', teal: '#2DD4BF', cyan: '#22D3EE', green: '#34D399', lime: '#A3E635',
    yellow: '#FBBF24', amber: '#F59E0B', orange: '#FB923C', red: '#F87171', rose: '#FB7185', pink: '#F472B6',
    violet: '#A78BFA', purple: '#C084FC', slate: '#94A3B8', stone: '#D6D3D1',
  },
} as const;
