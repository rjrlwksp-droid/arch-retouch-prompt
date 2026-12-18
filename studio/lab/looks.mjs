import { check } from "./layout.mjs";
// All recipes are non-destructive. Library and print use the same sRGB transfer function.
export const controls = [
  ["노출", -100, 100],
  ["대비", -60, 60],
  ["색온도", -70, 70],
  ["채도", -100, 75],
  ["그늘", -70, 70],
  ["밝은 면", -70, 70],
];
export const recipes = [
  ["원본", [0, 0, 0, 0, 0, 0]],
  ["균형 잡힌 낮", [12, 14, 1, 6, 18, -20]],
  ["부드러운 확산광", [16, -12, 3, -13, 22, -24]],
  ["따뜻한 오후", [10, 12, 34, 9, 10, -18]],
  ["차분한 청회색", [-7, 14, -18, -23, 16, -20]],
  ["깊은 명암", [-4, 30, 8, -4, -8, -12]],
  ["밝은 중성톤", [32, -5, -3, -21, 30, -29]],
  ["푸른 저녁", [-30, 18, -41, 5, 3, -7]],
  ["선명한 외관", [5, 21, 1, 21, 5, -14]],
  ["모노크롬", [6, 24, 0, -100, 10, -15]],
];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export function grade(rgba, p) {
  check(
    p.length === controls.length &&
      p.every((v, i) => Number.isFinite(v) && v >= controls[i][1] && v <= controls[i][2]),
    "보정 범위를 확인하세요.",
  );
  const [ev, c, temp, s, shadow, light] = p,
    color = 1 + s / 100;
  const luma = new Float32Array(256),
    heat = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255,
      mid = 4 * t * (1 - t),
      lift = shadow * 0.011 * (1 - t) + light * 0.011 * t;
    luma[i] = mid * (ev * 0.51 + c * 0.93 * (t - 0.48) + lift * 75);
    heat[i] = temp * 0.56 * mid;
  }
  const clean = p.every((v) => v === 0);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255,
      white = 255 * (1 - a);
    const r = rgba[i] * a + white,
      g = rgba[i + 1] * a + white,
      b = rgba[i + 2] * a + white;
    if (clean) {
      if (a !== 1) {
        rgba[i] = r;
        rgba[i + 1] = g;
        rgba[i + 2] = b;
        rgba[i + 3] = 255;
      }
      continue;
    }
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b,
      k = Math.round(y),
      m = y + luma[k],
      t = heat[k];
    const sat = color === 0 ? 0 : color * (1 + clamp(luma[k] / (k + 40), -0.2, 0.22));
    rgba[i] = clamp(m + sat * (r - y) + t, 0, 255);
    rgba[i + 1] = clamp(m + sat * (g - y) - t * 0.16, 0, 255);
    rgba[i + 2] = clamp(m + sat * (b - y) - t * 1.35, 0, 255);
    rgba[i + 3] = 255;
  }
  return rgba;
}
export function variants(amount) {
  check(Number.isInteger(amount) && amount >= 1 && amount <= recipes.length, "시안 수를 확인하세요.");
  return recipes.slice(0, amount).map(([name, values], i) => ({ name, values: [...values], id: i }));
}
