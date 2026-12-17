export interface CubeLUT {
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  data: Float32Array;
}

export interface LUTParseResult {
  lut?: CubeLUT;
  error?: string;
}

function triple(line: string): [number, number, number] | null {
  const parts = line.trim().split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some(v => !Number.isFinite(v))) return null;
  return [parts[0], parts[1], parts[2]];
}

/** Parse the common .cube 3D LUT text format. Unsupported directives fail explicitly. */
export function parseCubeLUT(source: string): LUTParseResult {
  let title = 'Untitled LUT';
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^TITLE\s+/i.test(line)) {
      title = line.replace(/^TITLE\s+/i, '').replace(/^["']|["']$/g, '');
      continue;
    }
    if (/^LUT_3D_SIZE\s+/i.test(line)) {
      size = Number(line.split(/\s+/)[1]);
      if (!Number.isInteger(size) || size < 2 || size > 64) return {error: 'LUT_3D_SIZE must be an integer from 2 to 64.'};
      continue;
    }
    if (/^DOMAIN_MIN\s+/i.test(line)) {
      const v = triple(line.replace(/^DOMAIN_MIN\s+/i, ''));
      if (!v) return {error: 'Invalid DOMAIN_MIN triplet.'};
      domainMin = v;
      continue;
    }
    if (/^DOMAIN_MAX\s+/i.test(line)) {
      const v = triple(line.replace(/^DOMAIN_MAX\s+/i, ''));
      if (!v) return {error: 'Invalid DOMAIN_MAX triplet.'};
      domainMax = v;
      continue;
    }
    if (/^(LUT_1D_SIZE|3DLUTレンジ)\s+/i.test(line)) {
      return {error: 'This importer accepts 3D .cube LUTs only; 1D LUTs are not supported.'};
    }
    if (/^[A-Z_]+\b/i.test(line) && !/^[-+.\d]/.test(line)) {
      return {error: `Unsupported .cube directive: ${line.split(/\s+/)[0]}`};
    }
    const v = triple(line);
    if (!v) return {error: `Invalid LUT data row: ${line.slice(0, 48)}`};
    values.push(...v);
  }
  if (size < 2) return {error: 'Missing LUT_3D_SIZE directive.'};
  if (domainMax.some((v, i) => v <= domainMin[i])) return {error: 'DOMAIN_MAX must be greater than DOMAIN_MIN for every channel.'};
  const expected = size * size * size * 3;
  if (values.length !== expected) return {error: `Expected ${expected / 3} RGB entries for a ${size}³ LUT; found ${values.length / 3}.`};
  return {lut: {title, size, domainMin, domainMax, data: new Float32Array(values)}};
}

function sample(lut: CubeLUT, r: number, g: number, b: number): [number, number, number] {
  const s = lut.size;
  const coords = [r, g, b].map((v, i) => {
    const normalized = (v - lut.domainMin[i]) / (lut.domainMax[i] - lut.domainMin[i]);
    return Math.max(0, Math.min(s - 1, normalized * (s - 1)));
  });
  const lo = coords.map(Math.floor);
  const hi = coords.map((v, i) => Math.min(s - 1, lo[i] + 1));
  const t = coords.map((v, i) => v - lo[i]);
  const at = (ri: number, gi: number, bi: number, c: number) =>
    lut.data[((bi * s + gi) * s + ri) * 3 + c];
  const out: number[] = [];
  for (let c = 0; c < 3; c++) {
    const c000 = at(lo[0], lo[1], lo[2], c), c100 = at(hi[0], lo[1], lo[2], c);
    const c010 = at(lo[0], hi[1], lo[2], c), c110 = at(hi[0], hi[1], lo[2], c);
    const c001 = at(lo[0], lo[1], hi[2], c), c101 = at(hi[0], lo[1], hi[2], c);
    const c011 = at(lo[0], hi[1], hi[2], c), c111 = at(hi[0], hi[1], hi[2], c);
    const x00 = c000 + (c100 - c000) * t[0], x10 = c010 + (c110 - c010) * t[0];
    const x01 = c001 + (c101 - c001) * t[0], x11 = c011 + (c111 - c011) * t[0];
    const y0 = x00 + (x10 - x00) * t[1], y1 = x01 + (x11 - x01) * t[1];
    out.push(y0 + (y1 - y0) * t[2]);
  }
  return [out[0], out[1], out[2]];
}

/** Apply a parsed LUT to normalized RGB triples; returns a new array. */
export function applyCubeLUT(lut: CubeLUT, rgb: readonly number[]): number[] {
  if (rgb.length % 3 !== 0) throw new Error('RGB input length must be divisible by three.');
  const result: number[] = [];
  for (let i = 0; i < rgb.length; i += 3) result.push(...sample(lut, rgb[i], rgb[i + 1], rgb[i + 2]));
  return result;
}
