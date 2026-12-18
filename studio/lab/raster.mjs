// Pure raster core shared by proofs and export. All sample locations use full-image indices.
import { check } from "./layout.mjs";

const sinc = (v) => (Math.abs(v) < 1e-10 ? 1 : Math.sin(Math.PI * v) / (Math.PI * v));
const byte = (v) => (v > 255 ? 255 : v < 0 ? 0 : Math.round(v));

export function axis(input, output) {
  const unit = Math.max(1, input / output);
  const taps = input === output ? 1 : Math.min(input, Math.ceil(6 * unit));
  const left = new Int32Array(output),
    right = new Int32Array(output);
  const table = new Float32Array(taps * output);
  for (let i = 0; i < output; i++) {
    if (input === output) {
      left[i] = i;
      right[i] = i + 1;
      table[i] = 1;
      continue;
    }
    const pos = ((i + 0.5) * input) / output - 0.5;
    const begin = Math.max(0, Math.floor(pos - 3 * unit) + 1),
      end = Math.min(input, begin + taps, Math.ceil(pos + 3 * unit));
    left[i] = begin;
    right[i] = end;
    let sum = 0;
    const base = i * taps - begin;
    for (let k = begin; k < end; k++) {
      const d = (pos - k) / unit,
        wt = sinc(d) * sinc(d / 3);
      table[base + k] = wt;
      sum += wt;
    }
    for (let k = begin; k < end; k++) table[base + k] /= sum;
  }
  return { taps, left, right, table };
}

export function sampling(source, width, height) {
  const { w, h, rgba } = source;
  check(rgba.length === w * h * 4 && width >= 1 && height >= 1, "이미지 픽셀 정보가 일치하지 않습니다.");
  const ax = axis(w, width),
    ay = axis(h, height);
  return function render(region) {
    const [x, y, r, b] = region;
    const cols = r - x,
      rows = b - y;
    check(
      x >= 0 && y >= 0 && r <= width && b <= height && cols > 0 && rows > 0,
      "이미지 범위를 확인하세요.",
    );
    const pixels = new Uint8Array(cols * rows * 3);
    if (w === width && h === height) {
      let q = 0;
      for (let yy = y; yy < b; yy++) {
        for (let xx = x, s = (yy * w + x) * 4; xx < r; xx++, s += 4) {
          pixels[q++] = rgba[s];
          pixels[q++] = rgba[s + 1];
          pixels[q++] = rgba[s + 2];
        }
      }
      return pixels;
    }
    const lineSize = cols * 3;
    // Only the rows supporting this output row are retained, even for heavy downsampling.
    const ring = new Array(ay.taps);
    const line = new Float32Array(lineSize);
    let write = 0;
    for (let yy = y; yy < b; yy++) {
      line.fill(0);
      const base = yy * ay.taps - ay.left[yy];
      for (let sy = ay.left[yy]; sy < ay.right[yy]; sy++) {
        const slot = sy % ay.taps;
        const row = ring[slot] ?? (ring[slot] = { index: -1, data: new Float32Array(lineSize) });
        const color = row.data;
        if (row.index !== sy) {
          const start = sy * w;
          let z = 0;
          for (let xx = x; xx < r; xx++) {
            const first = ax.left[xx],
              end = ax.right[xx],
              u = xx * ax.taps - first;
            let a = 0,
              b = 0,
              c = 0;
            for (let sx = first, s = (start + first) * 4; sx < end; sx++, s += 4) {
              const k = ax.table[u + sx];
              a += rgba[s] * k;
              b += rgba[s + 1] * k;
              c += rgba[s + 2] * k;
            }
            color[z++] = a;
            color[z++] = b;
            color[z++] = c;
          }
          row.index = sy;
        }
        const factor = ay.table[base + sy];
        for (let j = 0; j < lineSize; j++) line[j] += color[j] * factor;
      }
      for (let j = 0; j < lineSize; j++) pixels[write++] = byte(line[j]);
    }
    return pixels;
  };
}

const kernel = [1, 4, 6, 4, 1];
function soften(data, w, h, step) {
  const tmp = new Uint16Array(w * h),
    luma = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < luma.length; i++, p += 3)
    luma[i] = (data[p] * 54 + data[p + 1] * 183 + data[p + 2] * 19 + 128) >> 8;
  for (let y = 0; y < h; y++)
    for (let x = 0, i = y * w; x < w; x++, i++) {
      if (x >= step * 2 && x + step * 2 < w)
        tmp[i] =
          luma[i - 2 * step] + luma[i + 2 * step] + 4 * (luma[i - step] + luma[i + step]) + 6 * luma[i];
      else {
        let s = 0;
        for (let j = -2; j <= 2; j++)
          s += kernel[j + 2] * luma[y * w + Math.max(0, Math.min(w - 1, x + j * step))];
        tmp[i] = s;
      }
    }
  return { tmp, luma };
}

export function raster(source, plan, learned = null) {
  const [w, h] = plan.pixels;
  const read = sampling(source, w, h);
  const step = Math.min(5, Math.max(1, Math.round(plan.scale * 0.43)));
  return function tile(core, region, clean = false) {
    const [x, y, r, b] = core;
    const [x0, y0, x1, y1] = region ?? [
      Math.max(0, x - 24),
      Math.max(0, y - 24),
      Math.min(w, r + 24),
      Math.min(h, b + 24),
    ];
    if (clean || plan.mode === "clean") return read(core);
    const data = read([x0, y0, x1, y1]);
    const tw = x1 - x0,
      th = y1 - y0;
    const { tmp, luma } = soften(data, tw, th, step);
    const dst = new Uint8Array((r - x) * (b - y) * 3);
    const gain = plan.mode === "learn" ? 1.04 : 0.72;
    const row = (k) => Math.max(0, Math.min(th - 1, k)) * tw;
    let z = 0;
    for (let yy = y; yy < b; yy++) {
      const dy = yy - y0,
        top = row(dy - 2 * step),
        up = row(dy - step),
        mid = row(dy),
        down = row(dy + step),
        bottom = row(dy + 2 * step);
      for (let xx = x; xx < r; xx++) {
        const dx = xx - x0,
          i = mid + dx,
          p = i * 3;
        const low =
          (tmp[top + dx] + tmp[bottom + dx] + 4 * (tmp[up + dx] + tmp[down + dx]) + 6 * tmp[i]) / 256;
        const d = luma[i] - low;
        // Suppress quantisation noise and cap enhancement at architectural silhouettes.
        let delta = (Math.sign(d) * Math.max(0, Math.abs(d) - 0.8) * gain) / (1 + Math.abs(d) / 12);
        if (learned) delta += learned(xx, yy);
        delta = Math.round(Math.max(-11, Math.min(11, delta)));
        dst[z++] = byte(data[p] + delta);
        dst[z++] = byte(data[p + 1] + delta);
        dst[z++] = byte(data[p + 2] + delta);
      }
    }
    return dst;
  };
}
export function asRGBA(rgb) {
  const data = new Uint8ClampedArray((rgb.length / 3) * 4);
  for (let i = 0, p = 0; i < rgb.length; i += 3, p += 4) {
    data[p] = rgb[i];
    data[p + 1] = rgb[i + 1];
    data[p + 2] = rgb[i + 2];
    data[p + 3] = 255;
  }
  return data;
}
