// The image model contributes bounded high frequencies. Low frequencies, major
// edges, aspect, silhouettes and the absolute output coordinates follow the accepted frame.
import { check } from "./layout.mjs";
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fade = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
function luma(rgb, w, h, channels) {
  const a = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < a.length; i++, j += channels)
    a[i] = (54 * rgb[j] + 183 * rgb[j + 1] + 19 * rgb[j + 2] + 128) >> 8;
  return a;
}
function match(a, b, w, h) {
  const lim = Math.min(32, Math.floor(Math.min(w, h) * 0.022));
  const sample = Math.max(1, Math.floor(Math.min(w, h) / 95));
  const cost = (x, y) => {
    let n = 0,
      d = 0,
      avg = 0,
      va = 0,
      vb = 0,
      cov = 0,
      ax = 0,
      bx = 0;
    for (let j = lim; j < h - lim; j += sample)
      for (let i = lim; i < w - lim; i += sample) {
        const v = a[j * w + i],
          u = b[(j + y) * w + i + x];
        n++;
        avg += v - u;
        d += Math.abs(v - u);
        va += v * v;
        vb += u * u;
        cov += v * u;
        ax += v;
        bx += u;
      }
    const corr =
      (cov - (ax * bx) / n) / Math.sqrt(Math.max(1, (va - (ax * ax) / n) * (vb - (bx * bx) / n)));
    return {
      x,
      y,
      corr,
      err: d / n,
      mean: avg / n,
      score: d / n + (1 - corr) * 18 + 0.035 * (Math.abs(x) + Math.abs(y)),
    };
  };
  let best = cost(0, 0);
  for (let step = Math.max(1, 2 ** Math.floor(Math.log2(Math.max(1, lim / 3)))); step >= 1; step /= 2) {
    const near = step === 1 && lim === 0 ? 0 : step * 3,
      x0 = best.x,
      y0 = best.y;
    for (let y = y0 - near; y <= y0 + near; y += step)
      for (let x = x0 - near; x <= x0 + near; x += step) {
        if (Math.abs(x) > lim || Math.abs(y) > lim) continue;
        const candidate = cost(x, y);
        if (candidate.score < best.score) best = candidate;
      }
  }
  return best;
}
const gradient = (a, k, w, d) => Math.abs(a[k + d] - a[k - d]) + Math.abs(a[k + d * w] - a[k - d * w]);
const high = (a, k, w, d) =>
  a[k] -
  (a[k - d] +
    a[k + d] +
    a[k - d * w] +
    a[k + d * w] +
    0.5 * (a[k - d * w - d] + a[k + d * w - d] + a[k - d * w + d] + a[k + d * w + d])) /
    6;
export function extract(rgb, generated, tile, pixels) {
  const [x0, y0, x1, y1] = tile.region,
    [l, t, r, b] = tile.core;
  const w = x1 - x0,
    h = y1 - y0,
    base = luma(rgb, w, h, 3),
    alt = luma(generated, w, h, 4);
  check(rgb.length === 3 * w * h && generated.length === 4 * w * h, "타일 픽셀 수가 일치하지 않습니다.");
  const shift = match(base, alt, w, h);
  const delta = new Int8Array((r - l) * (b - t));
  const report = {
    shift: [shift.x, shift.y],
    correlation: +shift.corr.toFixed(3),
    meanError: +shift.err.toFixed(2),
    accepted: false,
    changed: 0,
    maxStep: 0,
    coverage: 0,
    reason: "",
  };
  if (shift.corr < 0.58 || shift.err > 45) {
    report.reason = "원본과 윤곽이 달라 제외";
    return { delta, report };
  }
  const dx = shift.x,
    dy = shift.y,
    offset = dx + dy * w;
  let visited = 0;
  for (let y = t; y < b; y++)
    for (let x = l; x < r; x++) {
      const i = x - x0,
        j = y - y0;
      if (
        i < 4 ||
        i >= w - 4 ||
        j < 4 ||
        j >= h - 4 ||
        i + dx < 4 ||
        i + dx >= w - 4 ||
        j + dy < 4 ||
        j + dy >= h - 4
      )
        continue;
      const u = j * w + i,
        v = u + offset;
      const seam = Math.min(
        l ? x - l : 64,
        t ? y - t : 64,
        r < pixels[0] ? r - 1 - x : 64,
        b < pixels[1] ? b - 1 - y : 64,
      );
      const edge = gradient(base, u, w, 2),
        edge2 = gradient(alt, v, w, 2);
      if (seam === 0 || edge > 74 || edge2 > 82 || Math.abs(edge - edge2) > 46) continue;
      const err = Math.abs(base[u] - alt[v] - clamp(shift.mean, -12, 12));
      if (err > 31) continue;
      const range = gradient(base, u, w, 3) + Math.abs(high(base, u, w, 1));
      // Avoid introducing detail in empty sky, preserving strong edges and text.
      const trust =
        fade(seam / 22) *
        fade((32 - err) / 20) *
        fade((77 - edge) / 48) *
        fade((82 - edge2) / 55) *
        fade((range - 1) / 7);
      if (trust <= 0.03) continue;
      const newDetail = 0.65 * high(alt, v, w, 1) + 0.35 * high(alt, v, w, 3);
      const oldDetail = 0.65 * high(base, u, w, 1) + 0.35 * high(base, u, w, 3);
      const d = Math.round(clamp((newDetail - oldDetail) * 0.92, -12, 12) * trust);
      visited++;
      delta[(y - t) * (r - l) + x - l] = d;
      if (d) {
        report.changed++;
        report.maxStep = Math.max(report.maxStep, Math.abs(d));
      }
    }
  report.coverage = +(visited / delta.length).toFixed(4);
  report.accepted = report.changed >= Math.max(10, Math.round(0.001 * delta.length));
  if (!report.accepted) report.reason = "정합하는 세부 묘사가 적어 제외";
  return { delta, report };
}
export async function compress(delta) {
  return new Response(new Blob([delta]).stream().pipeThrough(new CompressionStream("deflate"))).blob();
}
export async function applyDetails(bytes, box, patches = [], measured = null) {
  const [l, t, r, b] = box;
  for (const patch of patches) {
    const [x, y, x2, y2] = patch.core;
    const x0 = Math.max(l, x),
      y0 = Math.max(t, y),
      right = Math.min(r, x2),
      bottom = Math.min(b, y2);
    if (x0 >= right || y0 >= bottom || !patch.report.accepted || patch.omit) continue;
    const d = new Int8Array(
      await new Response(
        patch.delta.stream().pipeThrough(new DecompressionStream("deflate")),
      ).arrayBuffer(),
    );
    check(d.length === (x2 - x) * (y2 - y), "타일 보강 범위가 다릅니다.");
    let changed = 0;
    for (let row = y0; row < bottom; row++) {
      let dst = ((row - t) * (r - l) + x0 - l) * 3,
        src = (row - y) * (x2 - x) + x0 - x;
      for (let col = x0; col < right; col++, src++, dst += 3) {
        const v = d[src];
        if (!v) continue;
        const clipped = v > 0 ? 255 : 0;
        if (bytes[dst] !== clipped || bytes[dst + 1] !== clipped || bytes[dst + 2] !== clipped) changed++;
        for (let k = 0; k < 3; k++) bytes[dst + k] = clamp(bytes[dst + k] + v, 0, 255);
      }
    }
    if (measured) measured.set(patch.index, (measured.get(patch.index) ?? 0) + changed);
  }
  return bytes;
}
export function patchTag(entry, plan) {
  return JSON.stringify([entry.rect, entry.values, plan.pixels, plan.edge, plan.mode]);
}
export function describe(patches, measured = new Map()) {
  return patches.map(({ index, report, core, hash, evidence, omit, usage }) => ({
    index,
    core,
    report,
    hash,
    evidence,
    usage,
    applied: report.accepted && !omit,
    changed_in_output: measured.get(index) ?? 0,
  }));
}
