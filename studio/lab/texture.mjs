// Image-specific linear predictors for recurring architectural edges. No downloaded weights.
// Learn from a reduced copy and its known parent. Never blend a predictor that fails holdout.
import { sampling } from "./raster.mjs";
const N = 15;
const clip = (v, m) => (v > m ? m : v < -m ? -m : v);
const grey = (p, i) => (54 * p[i] + 183 * p[i + 1] + 19 * p[i + 2] + 128) >> 8;
function solve(A, b, reg) {
  const v = new Float64Array(b),
    m = new Float64Array(A);
  for (let i = 0; i < N; i++) {
    m[i * N + i] += reg;
    for (let k = i + 1; k < N; k++) m[k * N + i] = m[i * N + k];
  }
  for (let i = 0; i < N; i++) {
    const d = m[i * N + i];
    if (!(d > 0)) return null;
    for (let j = i + 1; j < N; j++) {
      const f = m[j * N + i] / d;
      v[j] -= f * v[i];
      for (let k = i; k < N; k++) m[j * N + k] -= f * m[i * N + k];
    }
  }
  for (let i = N - 1; i >= 0; i--) {
    for (let j = i + 1; j < N; j++) v[i] -= m[i * N + j] * v[j];
    v[i] /= m[i * N + i];
  }
  return v;
}
function features(Y, i, dx, dy, out) {
  const center = Y[i];
  let k = 0;
  for (let j = -1; j <= 2; j++) {
    const b = i + dy * j;
    for (let u = -1; u <= 2; u++) if (j !== 0 || u !== 0) out[k++] = Y[b + dx * u] - center;
  }
  const gx = Y[i + dx] - Y[i - dx],
    gy = Y[i + dy] - Y[i - dy];
  const energy = Math.abs(gx) + Math.abs(gy);
  if (energy < 7) return 0;
  const direction =
    Math.abs(gx) > Math.abs(gy) * 2 ? 1 : Math.abs(gy) > Math.abs(gx) * 2 ? 2 : gx * gy > 0 ? 3 : 4;
  return direction + (energy > 60 ? 4 : 0);
}
function forward(coef, f) {
  let a = 0;
  for (let j = 0; j < N; j++) a += coef[j] * f[j];
  return clip(a, 9);
}
function fit(source) {
  // Use the same paired pixels for all tiles, never a per-tile contrast estimate.
  const sw = source.w,
    sh = source.h;
  const a = Math.min(sw & ~1, 1536),
    b = Math.min(sh & ~1, 1536);
  const crop = new Uint8ClampedArray(a * b * 4);
  // Sample several intact regions on large prints. Exclude all joins from calibration.
  const mx = Math.min(3, Math.ceil(sw / a)),
    my = Math.min(3, Math.ceil(sh / b));
  const dx = 2 * Math.floor(a / mx / 2),
    dy = 2 * Math.floor(b / my / 2);
  for (let v = 0; v < my; v++)
    for (let u = 0; u < mx; u++) {
      const x = Math.floor(((u + 0.5) * sw) / mx - dx / 2),
        y = Math.floor(((v + 0.5) * sh) / my - dy / 2);
      for (let row = 0; row < dy; row++) {
        const begin = ((y + row) * sw + x) * 4;
        crop.set(source.rgba.subarray(begin, begin + dx * 4), ((v * dy + row) * a + u * dx) * 4);
      }
    }
  const W = a / 2,
    H = b / 2;
  const small = sampling({ w: a, h: b, rgba: crop }, W, H)([0, 0, W, H]);
  const low = new Uint8Array(W * H),
    lo4 = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < low.length; i++) {
    low[i] = grey(small, i * 3);
    lo4[4 * i] = lo4[4 * i + 1] = lo4[4 * i + 2] = low[i];
    lo4[4 * i + 3] = 255;
  }
  const base = sampling({ w: W, h: H, rgba: lo4 }, a, b)([0, 0, a, b]);
  const groups = Array.from({ length: 9 }, () => ({
    n: 0,
    A: new Float64Array(N * N),
    b: new Float64Array(N),
    valid: [],
  }));
  const f = new Float64Array(N);
  const hop = Math.max(1, Math.floor(Math.sqrt((W * H) / 32000)));
  for (let y = 3; y < H - 3; y += hop)
    for (let x = 3; x < W - 3; x += hop) {
      if (
        x % (dx / 2) < 4 ||
        x % (dx / 2) >= dx / 2 - 4 ||
        y % (dy / 2) < 4 ||
        y % (dy / 2) >= dy / 2 - 4
      )
        continue;
      // Disjoint spatial blocks for fitting and validation.
      const held = ((x >> 4) + 3 * (y >> 4)) % 5 === 2;
      for (let py = 0; py < 2; py++)
        for (let px = 0; px < 2; px++) {
          const index = (2 * y + py) * a + 2 * x + px;
          const group = groups[features(low, y * W + x, px ? 1 : -1, py ? W : -W, f)];
          const target = grey(crop, index * 4) - base[index * 3];
          if (held) {
            group.valid.push(index);
            continue;
          }
          group.n++;
          const t = clip(target, 20);
          for (let j = 0; j < N; j++) {
            group.b[j] += t * f[j];
            for (let k = j; k < N; k++) group.A[j * N + k] += f[j] * f[k];
          }
        }
    }
  let accepted = 0,
    validation = 0,
    sse = 0,
    fitted = 0;
  const weights = groups.map((g) => {
    if (g.n < 160 || g.valid.length < 48) return null;
    const coef = solve(g.A, g.b, g.n * 2);
    if (!coef) return null;
    let baseline = 0,
      adjusted = 0;
    for (const i of g.valid) {
      const x = i % a,
        y = Math.floor(i / a),
        target = grey(crop, i * 4) - base[i * 3];
      features(low, (y >> 1) * W + (x >> 1), x % 2 ? 1 : -1, y % 2 ? W : -W, f);
      const effect = 0.82 * forward(coef, f);
      baseline += target * target;
      adjusted += (target - effect) ** 2;
    }
    validation += g.valid.length;
    sse += baseline;
    if (adjusted >= baseline * 0.995) {
      fitted += baseline;
      return null;
    }
    fitted += adjusted;
    accepted++;
    return coef;
  });
  return { weights, report: { accepted, validation, gain: sse ? 1 - fitted / sse : 0 } };
}
export function texture(source, plan) {
  const { w, h, rgba } = source;
  if (plan.mode !== "learn" || Math.min(w, h) < 96 || plan.scale < 1.3)
    return { lookup: null, report: null };
  const { weights, report } = fit(source);
  if (!report.accepted) return { lookup: null, report };
  const luma = new Uint8Array(w * h);
  for (let i = 0; i < luma.length; i++) luma[i] = grey(rgba, i * 4);
  const f = new Float64Array(N);
  const [W, H] = plan.pixels;
  const sx = (2 * w) / W,
    sy = (2 * h) / H;
  // A small row cache keeps working memory bounded even on large originals.
  const rows = new Map();
  function predict(y) {
    if (rows.has(y)) return rows.get(y);
    const vals = new Int8Array(w * 2);
    if (y >> 1 >= 2 && y >> 1 < h - 2) {
      const line = (y >> 1) * w,
        dy = y % 2 ? w : -w;
      for (let x = 4; x < 2 * w - 4; x++) {
        const g = features(luma, line + (x >> 1), x % 2 ? 1 : -1, dy, f);
        if (weights[g]) vals[x] = Math.round(forward(weights[g], f) * 8);
      }
    }
    if (rows.size >= Math.min(4096, Math.max(8, Math.floor(24e6 / w / 2))))
      rows.delete(rows.keys().next().value);
    rows.set(y, vals);
    return vals;
  }
  let line = -1,
    a,
    b,
    fy;
  function lookup(x, y) {
    if (line !== y) {
      line = y;
      const py = (y + 0.5) * sy - 0.5,
        v = Math.floor(py);
      a = predict(v);
      b = predict(v + 1);
      fy = py - v;
    }
    const px = (x + 0.5) * sx - 0.5,
      k = Math.floor(px),
      fx = px - k;
    if (k < 0 || k + 1 >= w * 2) return 0;
    const val = a[k] + (a[k + 1] - a[k]) * fx;
    return (0.82 / 8) * (val + (b[k] + (b[k + 1] - b[k]) * fx - val) * fy);
  }
  return { lookup, report };
}
