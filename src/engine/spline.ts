import { CurvePoint, ToneCurves } from '../types/editor';

/**
 * Fritsch-Carlson Monotone Cubic Hermite Spline evaluator.
 * Produces smooth, overshoot-free tone curve LUTs identical to Lightroom/VSCO.
 */
export function evaluateMonotoneSpline(
  rawPoints: CurvePoint[],
  samples = 256
): Float32Array {
  const lut = new Float32Array(samples);
  if (!rawPoints || rawPoints.length < 2) {
    for (let i = 0; i < samples; i++) lut[i] = i / (samples - 1);
    return lut;
  }

  // Sort by x and deduplicate near-identical x coordinates
  const sorted = [...rawPoints]
    .map((p) => ({
      x: Math.max(0, Math.min(1, p.x)),
      y: Math.max(0, Math.min(1, p.y)),
    }))
    .sort((a, b) => a.x - b.x);

  const pts: CurvePoint[] = [];
  for (const p of sorted) {
    if (pts.length === 0 || p.x - pts[pts.length - 1].x > 1e-4) {
      pts.push(p);
    } else {
      pts[pts.length - 1] = p;
    }
  }

  const n = pts.length;
  if (n === 1) {
    lut.fill(pts[0].y);
    return lut;
  }

  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const d = new Float64Array(n - 1);
  const m = new Float64Array(n);

  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    d[i] = dx > 1e-6 ? (ys[i + 1] - ys[i]) / dx : 0;
  }

  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (d[i - 1] + d[i]) * 0.5;
    }
  }

  // Enforce monotonicity (Fritsch-Carlson)
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-6) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const tau = 3 / Math.sqrt(s);
        m[i] = tau * a * d[i];
        m[i + 1] = tau * b * d[i];
      }
    }
  }

  for (let idx = 0; idx < samples; idx++) {
    const x = idx / (samples - 1);
    if (x <= xs[0]) {
      lut[idx] = ys[0];
      continue;
    }
    if (x >= xs[n - 1]) {
      lut[idx] = ys[n - 1];
      continue;
    }

    // Find segment
    let seg = 0;
    for (let i = 0; i < n - 1; i++) {
      if (x >= xs[i] && x <= xs[i + 1]) {
        seg = i;
        break;
      }
    }

    const h = xs[seg + 1] - xs[seg];
    const t = h > 1e-6 ? (x - xs[seg]) / h : 0;
    const t2 = t * t;
    const t3 = t2 * t;

    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    const y =
      h00 * ys[seg] +
      h10 * h * m[seg] +
      h01 * ys[seg + 1] +
      h11 * h * m[seg + 1];

    lut[idx] = Math.max(0, Math.min(1, y));
  }

  return lut;
}

/**
 * Packs RGB, R, G, B 256-entry LUTs into a single 256x1 RGBA Uint8Array texture.
 * Channel mapping:
 *  R = r curve(rgb curve(x))
 *  G = g curve(rgb curve(x))
 *  B = b curve(rgb curve(x))
 *  A = rgb master curve(x)
 */
export function buildCurveLUTTexture(curves: Partial<ToneCurves>): Uint8Array {
  const rgbLut = evaluateMonotoneSpline(
    curves.rgb ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    256
  );
  const rLut = evaluateMonotoneSpline(
    curves.r ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    256
  );
  const gLut = evaluateMonotoneSpline(
    curves.g ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    256
  );
  const bLut = evaluateMonotoneSpline(
    curves.b ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    256
  );

  const data = new Uint8Array(256 * 4);
  const sampleFloat = (arr: Float32Array, x: number) => {
    const f = Math.max(0, Math.min(1, x)) * 255;
    const i0 = Math.floor(f);
    const i1 = Math.min(255, i0 + 1);
    const frac = f - i0;
    return arr[i0] * (1 - frac) + arr[i1] * frac;
  };

  for (let i = 0; i < 256; i++) {
    const master = rgbLut[i];
    const r = sampleFloat(rLut, master);
    const g = sampleFloat(gLut, master);
    const b = sampleFloat(bLut, master);

    data[i * 4 + 0] = Math.round(r * 255);
    data[i * 4 + 1] = Math.round(g * 255);
    data[i * 4 + 2] = Math.round(b * 255);
    data[i * 4 + 3] = Math.round(master * 255);
  }

  return data;
}
