// A small sRGB reading complements the model's visual comparison of both full images.
// Statistics contain no scene or material labels. They are observations, not edits.
export const locks = ["massing", "openings", "facade", "camera"];
export const regions = {
  light: "빛과 그림자",
  air: "시간대와 공기감",
  palette: "색조와 대비",
  finish: "재료 질감",
  interior: "실내 조명",
  landscape: "식재와 계절",
};
export function reading(rgba, w, h) {
  if (rgba.length !== w * h * 4 || !w || !h) throw Error("이미지 분석 범위를 확인하세요.");
  const samples = [],
    lumas = new Uint8Array(w * h),
    hist = new Uint32Array(256);
  let light = 0,
    warm = 0,
    sat = 0,
    upper = 0,
    upperN = 0,
    local = 0,
    n = 0;
  for (let i = 0; i < w * h; i++) {
    const a = rgba[4 * i + 3] / 255;
    const [r, g, b] = [0, 1, 2].map((k) => Math.round(255 * (1 - a) + a * rgba[4 * i + k]));
    const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    samples.push([r, g, b, y]);
    lumas[i] = y;
    hist[y]++;
    light += y;
    warm += r - b;
    sat += Math.max(r, g, b) - Math.min(r, g, b);
    if (i < w * Math.ceil(h / 3)) {
      upper += y;
      upperN++;
    }
    if (i >= w && i % w) {
      local += Math.abs(y - lumas[i - 1]) + Math.abs(y - lumas[i - w]);
      n += 2;
    }
  }
  const pct = (p) => {
    let k = 0;
    for (let i = 0; i < 256; i++) if ((k += hist[i]) >= p * samples.length) return i;
    return 255;
  };
  const centers = [0.07, 0.28, 0.52, 0.74, 0.94].map((p) => {
    const v = pct(p);
    return samples.find((x) => x[3] === v).slice(0, 3);
  });
  for (let j = 0; j < 6; j++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const [r, g, b] of samples) {
      let best = Infinity,
        label = 0;
      for (let k = 0; k < centers.length; k++) {
        const [x, y, z] = centers[k],
          d = 2 * (r - x) ** 2 + 3 * (g - y) ** 2 + (b - z) ** 2;
        if (d < best) {
          best = d;
          label = k;
        }
      }
      const s = sums[label];
      s[0] += r;
      s[1] += g;
      s[2] += b;
      s[3]++;
    }
    sums.forEach((s, i) => {
      if (s[3]) centers[i] = s.slice(0, 3).map((x) => Math.round(x / s[3]));
    });
  }
  const avg = (x) => Math.round(x / samples.length);
  return {
    light: avg(light),
    range: pct(0.9) - pct(0.1),
    chroma: avg(sat),
    warm: avg(warm),
    upper: Math.round(upper / upperN),
    edge: Math.round(local / Math.max(1, n)),
    palette: centers.map((c) => "#" + c.map((k) => k.toString(16).padStart(2, "0")).join("")),
  };
}
export async function sample(file) {
  if (!file || file.size > 25 * 1024 * 1024) throw Error("레퍼런스는 25 MiB 이내의 사진으로 준비하세요.");
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    if (bmp.width * bmp.height > 75000000 || Math.max(bmp.width, bmp.height) > 32768)
      throw Error("레퍼런스는 7,500만 픽셀까지 사용할 수 있습니다.");
    const scale = Math.min(1, 184 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)),
      h = Math.max(1, Math.round(bmp.height * scale));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, w, h);
    return { ...reading(ctx.getImageData(0, 0, w, h).data, w, h), size: [bmp.width, bmp.height] };
  } finally {
    bmp.close();
  }
}
export function compare(source, ref) {
  const stats = (x) => [x.light, x.range, x.chroma, x.warm, x.upper, x.edge].join("/");
  const delta = (key, t, above, below, same) =>
    ref[key] - source[key] > t ? above : source[key] - ref[key] > t ? below : same;
  const note = [
    delta("light", 10, "밝은 중간톤", "낮은 전체 밝기", "유사한 밝기"),
    delta("range", 13, "깊은 명암", "부드러운 명암", "유사한 대비"),
    delta("warm", 9, "따뜻한 색조", "푸른 색조", "유사한 색온도"),
    delta("chroma", 8, "선명한 색", "절제된 채도", "유사한 채도"),
  ].join(" · ");
  return {
    note,
    description:
      "Relative sRGB mean luminance / P90-P10 / channel spread / red-blue / upper third luminance / local gradients. Source " +
      stats(source) +
      ", sample " +
      stats(ref) +
      ". Representative sample palette " +
      ref.palette.join(", ") +
      ". Do not recolor unrelated objects or count material differences as lighting.",
  };
}
