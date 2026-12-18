// Paper fit and adaptive tiles. Rectangles are half-open, in final image pixels.
export const paperSizes = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
};
const edges = [1024, 1536, 2048, 2560, 3072];
export function check(value, message) {
  if (!value) throw new Error(message);
}
export function cuts(length, count) {
  return Array.from({ length: count + 1 }, (_, i) => Math.round((length * i) / count));
}
function split(n, limit, pad) {
  if (n <= limit) return 1;
  if (n <= 2 * (limit - pad)) return 2;
  return Math.ceil(n / (limit - 2 * pad));
}
export function grid(w, h, edge) {
  check(edges.includes(edge), "타일 처리 한도를 확인해 주세요.");
  const pad = Math.max(32, Math.floor(edge / 40));
  const cols = split(w, edge, pad),
    rows = split(h, edge, pad);
  const xs = cuts(w, cols),
    ys = cuts(h, rows);
  const px = cols > 1 ? pad : 0,
    py = rows > 1 ? pad : 0;
  const tiles = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const l = xs[i],
        t = ys[j],
        r = xs[i + 1],
        b = ys[j + 1];
      const region = [
        Math.max(0, l - px),
        Math.max(0, t - py),
        Math.min(w, r + px),
        Math.min(h, b + py),
      ];
      tiles.push({ core: [l, t, r, b], region });
    }
  return { cols, rows, xs, ys, edge, pad: [px, py], tiles, count: tiles.length };
}

export function layout(size, opt = {}) {
  const {
    paper = "A2",
    orientation = "auto",
    ppi = 300,
    edge = 0,
    mode = "detail",
    pdf = true,
    tiff = false,
  } = opt;
  const [sw, sh] = size;
  check(
    size.length === 2 &&
      size.every((n) => Number.isInteger(n) && n > 0 && n <= 32768) &&
      sw * sh <= 75000000,
    "입력은 한 변 32,768 px, 총 7,500만 픽셀 이내로 준비하세요.",
  );
  check([...Object.keys(paperSizes), "custom", "pixels"].includes(paper), "용지 규격을 확인하세요.");
  check(["auto", "vertical", "horizontal"].includes(orientation), "용지 방향을 확인하세요.");
  check(["clean", "detail", "learn"].includes(mode), "디테일 방식을 선택하세요.");
  check(Number.isInteger(ppi) && ppi >= 72 && ppi <= 600, "해상도는 72~600 ppi 정수로 입력하세요.");
  check([0, ...edges].includes(edge), "타일 처리 한도를 확인하세요.");
  check(typeof pdf === "boolean" && typeof tiff === "boolean", "파일 형식을 확인하세요.");
  let pw, ph, scale;
  if (paper === "pixels") {
    check(
      Number.isInteger(opt.long) && opt.long >= 256 && opt.long <= 32768,
      "긴 변은 256~32,768 px로 입력하세요.",
    );
    scale = opt.long / Math.max(sw, sh);
  } else {
    if (paper === "custom") {
      pw = opt.width;
      ph = opt.height;
      check(
        [pw, ph].every((v) => Number.isFinite(v) && v >= 10 && v <= 3000),
        "용지 한 변은 10~3,000 mm입니다.",
      );
    } else {
      [pw, ph] = paperSizes[paper];
      if (orientation === "horizontal" || (orientation === "auto" && sw > sh)) [pw, ph] = [ph, pw];
    }
    scale = (Math.min(pw / sw, ph / sh) * ppi) / 25.4;
  }
  const w = Math.round(sw * scale),
    h = Math.round(sh * scale);
  check(
    Math.min(w, h) >= 16 && Math.max(w, h) <= 32768 && w * h <= 250000000,
    "짧은 변 16 px 이상, 긴 변 32,768 px 이하, 총 2억 5천만 픽셀 이내로 설정하세요.",
  );
  let iw = (sw * scale * 25.4) / ppi,
    ih = (sh * scale * 25.4) / ppi;
  if (paper === "pixels") {
    pw = iw = (w * 25.4) / ppi;
    ph = ih = (h * 25.4) / ppi;
  }
  const warnings = [];
  if (scale > 4)
    warnings.push("4배 넘게 확대합니다. 원본에서 구분되지 않는 글자와 창살은 정확히 복원할 수 없어요.");
  if (scale < 1) warnings.push("이 규격에서는 원본보다 픽셀 수가 줄어듭니다.");
  if (mode === "learn" && (Math.min(sw, sh) < 96 || scale < 1.3))
    warnings.push("원본의 짧은 변 96 px 이상, 확대율 1.3배 이상일 때만 반복 무늬를 학습합니다.");
  return {
    source: [sw, sh],
    pixels: [w, h],
    page: [pw, ph],
    image: [iw, ih],
    margin: [Math.max(0, (pw - iw) / 2), Math.max(0, (ph - ih) / 2)],
    paper,
    ppi,
    scale,
    originalPpi: ppi / scale,
    mode,
    pdf,
    tiff,
    warnings,
    ...grid(w, h, edge || 2048),
  };
}
export function proofBox(plan, point) {
  const [w, h] = plan.pixels;
  const [x, y] = point
    ? [point[0] * w, point[1] * h]
    : [
        plan.cols > 1 ? plan.xs[Math.floor(plan.cols / 2)] : w / 2,
        plan.rows > 1 ? plan.ys[Math.floor(plan.rows / 2)] : h / 2,
      ];
  const width = Math.min(840, w),
    height = Math.min(460, h);
  const left = Math.max(0, Math.min(Math.round(x - width / 2), w - width)),
    top = Math.max(0, Math.min(Math.round(y - height / 2), h - height));
  return [left, top, left + width, top + height];
}
export function contactGrid(count, ratio) {
  check(
    Number.isInteger(count) && count >= 2 && count <= 12 && Number.isFinite(ratio) && ratio > 0,
    "시안의 장수 또는 비율을 확인하세요.",
  );
  let best;
  for (let c = 1; c <= count; c++) {
    if (count % c) continue;
    const r = count / c;
    const cost = Math.abs(Math.log((ratio * c) / r)) + 0.14 * Math.abs(Math.log(c / r));
    if (!best || cost < best.cost) best = { cols: c, rows: r, cost };
  }
  return { cols: best.cols, rows: best.rows };
}

// Prefer a join with actual detail. A blank sky at the image centre is a poor proof.
export function interestingPoint(source, plan) {
  const { w, h, rgba } = source,
    [W, H] = plan.pixels;
  const candidates = [];
  const regular = [0.2, 0.35, 0.5, 0.65, 0.8];
  const vertical = plan.xs.slice(1, -1).map((x) => x / W);
  const horizontal = plan.ys.slice(1, -1).map((y) => y / H);
  const add = (x, y, bonus = 1) => candidates.push({ x, y, bonus });
  for (const x of vertical) for (const y of horizontal) add(x, y, 1.12);
  for (const x of vertical) for (const y of regular) add(x, y);
  for (const y of horizontal) for (const x of regular) add(x, y);
  if (!candidates.length) for (const x of regular) for (const y of regular) add(x, y);
  const luma = (i) => (rgba[i] * 54 + rgba[i + 1] * 183 + rgba[i + 2] * 19) / 256;
  let best = [0.5, 0.5],
    max = 0;
  for (const { x, y, bonus } of candidates) {
    let sum = 0;
    for (let j = -9; j <= 9; j++)
      for (let i = -13; i <= 13; i++) {
        const u = Math.floor((x + (25 * i) / W) * w),
          v = Math.floor((y + (21 * j) / H) * h);
        if (u < 1 || v < 1 || u >= w || v >= h) continue;
        const k = (v * w + u) * 4,
          value = luma(k);
        sum += Math.min(70, Math.abs(value - luma(k - 4)) + Math.abs(value - luma(k - 4 * w)));
      }
    const score = sum * bonus * (1 - 0.08 * (Math.abs(0.5 - x) + Math.abs(0.5 - y)));
    if (score > max) {
      max = score;
      best = [x, y];
    }
  }
  return best;
}
