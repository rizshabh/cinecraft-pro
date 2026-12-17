#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Generates the CineCraft Pro film looks as Concat filter packages:
// src/crates/concat-effects/packages/concat.cc-<look>/{effect.toml,effect.wgsl,fixtures.toml}
//
// The grades are CineCraft Pro's colourist presets (src/camera/filterPresets.ts in the
// CineCraft camera app), re-expressed for Concat's scene-linear contract: drawn in the
// display encoding and extended rather than clipped, so light past white stays past white.
// The fixtures are computed here with the same maths the shader runs.
//
//   node scripts/cinecraft/gen-looks.mjs
//
// Re-running overwrites every concat.cc-* package; nothing else is touched.

import {mkdirSync, rmSync, readdirSync, writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const packages = join(root, 'src', 'crates', 'concat-effects', 'packages');

// id, name, tagline, grade, effect ('mono' | 'sepia' | undefined)
const LOOKS = [
  // Everyday
  ['cinematic', 'Cine Balanced', 'Balanced cinema contrast, cool shadows, warm skin', {contrast: 0.12, shadows: [-0.03, 0.0, 0.04], highlights: [0.03, 0.01, -0.02], rolloff: 0.03}],
  ['warm', 'Soft Warm', 'Soft golden warmth', {temperature: 0.55, highlights: [0.02, 0.01, -0.02]}],
  ['cool', 'Nordic', 'Clean Nordic blue', {temperature: -0.5, tint: -0.05, shadows: [-0.01, 0.0, 0.03]}],
  ['film', '35mm Print', 'Gentle 35mm print look', {contrast: 0.05, fade: 0.05, rolloff: 0.05, temperature: 0.15, shadows: [0.0, 0.01, 0.03], highlights: [0.03, 0.02, -0.02]}],
  // Cinematic
  ['teal-orange', 'Blockbuster', 'Blockbuster complementary palette', {contrast: 0.18, temperature: 0.1, shadows: [-0.06, 0.01, 0.06], highlights: [0.06, 0.02, -0.05]}],
  ['hollywood-gold', 'Hollywood Gold', 'Rich amber prestige drama', {contrast: 0.15, temperature: 0.45, highlights: [0.04, 0.02, -0.04], rolloff: 0.04}],
  ['indie-mood', 'Indie Mood', 'Muted, low-contrast, a little green', {contrast: -0.15, fade: 0.06, tint: -0.2, shadows: [0.0, 0.02, 0.02]}],
  ['night-blue', 'Night Blue', 'Moonlit cyan blockbuster night', {exposure: -0.2, contrast: 0.2, temperature: -0.6, shadows: [-0.03, 0.01, 0.06]}],
  ['atomic', 'Atomic', 'High-contrast warm period epic', {contrast: 0.35, temperature: 0.3, highlights: [0.03, 0.01, -0.03], fade: 0.02}],
  ['desert', 'Desert', 'Sun-bleached sand and spice', {contrast: 0.1, temperature: 0.7, tint: 0.05, highlights: [0.03, 0.0, -0.05], rolloff: 0.05}],
  ['thriller', 'Thriller', 'Sickly green-cyan tension', {exposure: -0.1, contrast: 0.25, tint: -0.35, shadows: [-0.03, 0.02, 0.02]}],
  // Film stocks (inspired by, not affiliated with, the stocks named)
  ['portra', 'Portrait 400', 'Warm pastel skin, gentle contrast', {contrast: -0.05, fade: 0.03, temperature: 0.25, tint: 0.05, highlights: [0.02, 0.01, -0.01], rolloff: 0.04}],
  ['fuji-400h', 'Mint 400', 'Airy minty greens, cool highlights', {contrast: -0.05, fade: 0.04, tint: -0.12, highlights: [-0.01, 0.01, 0.02], exposure: 0.1}],
  ['cinestill', 'Tungsten 800', 'Tungsten night stock, cyan shadows', {contrast: 0.12, temperature: -0.45, shadows: [-0.02, 0.02, 0.05], highlights: [0.04, 0.0, -0.01]}],
  ['ektar', 'Landscape 100', 'Saturated, punchy landscape stock', {contrast: 0.28, temperature: 0.1, highlights: [0.02, 0.0, -0.02]}],
  ['gold-200', 'Sunny 200', 'Sunny consumer film warmth', {contrast: 0.08, fade: 0.03, temperature: 0.5, highlights: [0.03, 0.02, -0.03]}],
  // Vintage
  ['super8', 'Home Movie', 'Faded home-movie warmth', {contrast: 0.1, fade: 0.1, rolloff: 0.08, temperature: 0.45, shadows: [0.03, 0.01, -0.02]}],
  ['instant', 'Instant Cream', 'Instant-film creamy fade', {contrast: -0.1, fade: 0.12, rolloff: 0.06, tint: 0.1, highlights: [0.02, 0.02, -0.03], shadows: [0.0, 0.01, 0.04]}],
  ['tape-1985', 'Tape 1985', 'Washed magenta tape bleed', {contrast: -0.1, fade: 0.1, rolloff: 0.08, tint: 0.3, shadows: [0.03, -0.01, 0.04]}],
  ['cam-1998', '1998 Cam', 'Early digital camcorder', {contrast: 0.2, temperature: -0.15, tint: -0.1, rolloff: 0.06}],
  ['sepia', 'Sepia Print', 'Antique toned print', {contrast: 0.05, fade: 0.06, rolloff: 0.05}, 'sepia'],
  // Aesthetic
  ['golden-hour', 'Late Sun', 'Late-sun glow', {exposure: 0.1, temperature: 0.75, tint: 0.08, highlights: [0.04, 0.02, -0.03], rolloff: 0.04}],
  ['tokyo-neon', 'Tokyo Neon', 'Magenta-cyan city lights', {contrast: 0.22, tint: 0.35, shadows: [-0.02, -0.01, 0.07], highlights: [0.05, -0.01, 0.03]}],
  ['matcha', 'Matcha', 'Earthy soft greens', {contrast: -0.08, fade: 0.05, tint: -0.3, temperature: 0.15}],
  ['pastel', 'Pastel', 'Light, dreamy and soft', {exposure: 0.25, contrast: -0.2, fade: 0.08, tint: 0.1, shadows: [0.01, 0.0, 0.03]}],
  ['cotton-candy', 'Cotton Candy', 'Pink highlights, blue shadows', {exposure: 0.1, contrast: -0.05, fade: 0.05, shadows: [-0.01, 0.0, 0.05], highlights: [0.05, 0.0, 0.03]}],
  // Vivid
  ['vivid', 'Deep Pop', 'Deep blacks, bright pop', {contrast: 0.35, exposure: 0.05}],
  ['summer', 'Summer', 'Bright warm holiday colour', {exposure: 0.15, contrast: 0.2, temperature: 0.3}],
  ['crisp', 'Crisp', 'Clean neutral clarity', {contrast: 0.25, temperature: -0.1}],
  // Portrait
  ['soft-glow', 'Soft Skin', 'Lifted shadows, flattering skin', {exposure: 0.15, contrast: -0.15, fade: 0.04, temperature: 0.15, rolloff: 0.05}],
  ['latte', 'Latte', 'Creamy warm-brown tones', {contrast: -0.05, fade: 0.06, temperature: 0.35, shadows: [0.03, 0.01, -0.02]}],
  ['porcelain', 'Porcelain', 'Cool bright clean skin', {exposure: 0.2, contrast: -0.05, temperature: -0.25, tint: 0.08}],
  ['studio', 'Studio', 'Polished commercial contrast', {contrast: 0.15, temperature: 0.1, rolloff: 0.04}],
  // Black & white
  ['mono', 'Neutral Mono', 'Neutral black & white', {}, 'mono'],
  ['noir', 'Inky Noir', 'Hard, inky film noir', {contrast: 0.45, exposure: -0.15}, 'mono'],
  ['silver', 'Silver Screen', 'Bright silver-screen glow', {exposure: 0.15, contrast: 0.1, rolloff: 0.04}, 'mono'],
  ['tri-x', 'Reportage 400', 'Gritty reportage contrast', {contrast: 0.3, fade: 0.03}, 'mono'],
  ['charcoal', 'Charcoal', 'Matte faded monochrome', {contrast: -0.1, fade: 0.12, rolloff: 0.06}, 'mono'],
];

const CATEGORY = 'CineCraft';

// ── The maths, shared by the shader text and the fixtures ──────────────────

const gains = g => {
  const t = g.temperature ?? 0;
  const tint = g.tint ?? 0;
  return [1 + 0.11 * t + 0.03 * tint, 1 - 0.07 * tint, 1 - 0.11 * t + 0.03 * tint];
};
const contrastOf = g => Math.max(-0.8, Math.min(1, g.contrast ?? 0));
const vec = a => a ?? [0, 0, 0];
const sign = v => (v > 0 ? 1 : v < 0 ? -1 : 0);
const toDisplay = v => sign(v) * Math.pow(Math.abs(v), 1 / 2.4);
const fromDisplay = v => sign(v) * Math.pow(Math.abs(v), 2.4);
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

// IEEE half precision, which the working textures hold.
function f16(x) {
  const buf = new DataView(new ArrayBuffer(4));
  buf.setFloat32(0, x);
  const bits = buf.getUint32(0);
  const s = bits >>> 31;
  let e = ((bits >>> 23) & 0xff) - 127 + 15;
  let m = bits & 0x7fffff;
  if (e <= 0 || e >= 31) return x; // our probe values never leave the normal range
  m = Math.round(m / 8192);
  if (m === 1024) { m = 0; e += 1; }
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + m / 1024);
}

/** One linear RGB colour through a look at `amount` (0 … 1), as the shader draws it. */
function grade([r, g, b], look, amount) {
  const [, , , gr, effect] = look;
  const src = [r, g, b].map(f16);
  let lin = src.slice();
  if (effect) {
    const y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    lin = effect === 'sepia' ? [y * 1.12, y * 0.98, y * 0.78] : [y, y, y];
  }
  const gn = gains(gr);
  const exp = Math.pow(2, gr.exposure ?? 0);
  const k = contrastOf(gr);
  const sh = vec(gr.shadows);
  const hl = vec(gr.highlights);
  const fade = gr.fade ?? 0;
  const roll = gr.rolloff ?? 0;
  return src.map((orig, c) => {
    let v = toDisplay(lin[c] * gn[c] * exp);
    const x = clamp01(v);
    v += k * (x * x * (3 - 2 * x) - x);
    const w = clamp01(v);
    v += sh[c] * (1 - w) * (1 - w) + hl[c] * w * w;
    v = fade + v * (1 - fade - roll);
    const base = toDisplay(orig);
    return fromDisplay(base + (v - base) * amount);
  });
}

// ── Package text ───────────────────────────────────────────────────────────

const f = n => {
  const s = Number(n).toFixed(6).replace(/0+$/, '').replace(/\.$/, '.0');
  return s.includes('.') ? s : `${s}.0`;
};
const v3 = a => `vec3<f32>(${a.map(f).join(', ')})`;

function wgsl(look) {
  const [, name, , gr, effect] = look;
  const gn = gains(gr);
  const lines = [
    'struct Params { amount: f32 }',
    '',
    `// CineCraft Pro "${name}": a colourist grade in the display encoding, extended`,
    '// past white rather than clipped. White balance and exposure in light, then a',
    '// bounded S-curve, a split-tone push, and a matte black and soft white.',
    'fn effect(uv: vec2<f32>) -> vec4<f32> {',
    '    let c = sample(uv);',
    '    var lin = from_display(c.rgb);',
  ];
  if (effect === 'mono') lines.push('    lin = vec3<f32>(dot(lin, vec3<f32>(0.2126, 0.7152, 0.0722)));');
  if (effect === 'sepia') lines.push('    lin = dot(lin, vec3<f32>(0.2126, 0.7152, 0.0722)) * vec3<f32>(1.12, 0.98, 0.78);');
  lines.push(
    `    var v = to_display(lin * ${v3(gn)} * ${f(Math.pow(2, gr.exposure ?? 0))});`,
    '    let x = clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));',
    `    v = v + ${f(contrastOf(gr))} * (x * x * (3.0 - 2.0 * x) - x);`,
    '    let w = clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));',
    `    v = v + ${v3(vec(gr.shadows))} * (1.0 - w) * (1.0 - w) + ${v3(vec(gr.highlights))} * w * w;`,
    `    v = ${f(gr.fade ?? 0)} + v * ${f(1 - (gr.fade ?? 0) - (gr.rolloff ?? 0))};`,
    '    return vec4<f32>(mix(c.rgb, v, params.amount / 100.0), c.a);',
    '}',
    '',
  );
  return lines.join('\n');
}

const tomlStr = s => JSON.stringify(s);

function manifest(look, order) {
  const [id, name, tagline] = look;
  return `format = 2

[effect]
id = "concat.cc-${id}"
name = ${tomlStr(name)}
kind = "filter"
category = "${CATEGORY}"
order = ${order}
intensity = "amount"
description = ${tomlStr(`${tagline}. A CineCraft Pro camera look, the same grade the camera bakes in, here for footage from anywhere.`)}

[[param]]
key = "amount"
label = "Amount"
min = 0
max = 100
default = 100
step = 1
unit = "%"

[wgsl]
entry = "effect.wgsl"
space = "display"
`;
}

const round = n => Number(n.toFixed(5));
function fixtures(look) {
  const probes = [
    ['default', null, [0.3, 0.2, 0.12, 1], 1],
    ['minimum', 'min', [0.45, 0.4, 0.35, 1], 0],
    ['maximum', 'max', [0.18, 0.16, 0.14, 1], 1],
  ];
  let out = '# Colours in the working space: linear light, 1.0 the white of an SDR\n' +
    '# picture. Generated by scripts/cinecraft/gen-looks.mjs from the same maths.\n';
  for (const [name, at, input, amount] of probes) {
    const [r, g, b] = grade(input, look, amount);
    out += `\n[[probe]]\nname = "${name}"\n`;
    if (at) out += `at = "${at}"\n`;
    out += `input = [${input.join(', ')}]\nexpect = [${[r, g, b].map(round).join(', ')}, 1]\n`;
  }
  return out;
}

// ── Write ──────────────────────────────────────────────────────────────────

for (const dir of readdirSync(packages)) {
  if (dir.startsWith('concat.cc-')) rmSync(join(packages, dir), {recursive: true, force: true});
}
LOOKS.forEach((look, i) => {
  // Sanity: light past white must stay past white (Concat's no-clip rule).
  const luma = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const white = luma(grade([1, 1, 1], look, 1));
  const bright = luma(grade([4, 4, 4], look, 1));
  if (!(bright > white * 1.5)) throw new Error(`${look[0]} clips: ${white} vs ${bright}`);
  const dir = join(packages, `concat.cc-${look[0]}`);
  mkdirSync(dir, {recursive: true});
  writeFileSync(join(dir, 'effect.toml'), manifest(look, (i + 1) * 10));
  writeFileSync(join(dir, 'effect.wgsl'), wgsl(look));
  writeFileSync(join(dir, 'fixtures.toml'), fixtures(look));
});
console.log(`wrote ${LOOKS.length} CineCraft looks into ${packages}`);
