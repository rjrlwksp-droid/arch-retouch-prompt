import { layout, check, proofBox, cuts, interestingPoint } from "./layout.mjs";
import { grade, variants } from "./looks.mjs";
import { prepare, printImage } from "./process.mjs";
import { asRGBA } from "./raster.mjs";

async function open(file) {
  check(
    file instanceof Blob && file.size > 0 && file.size <= 64 * 1024 ** 2,
    "이미지는 장당 최대 64 MiB입니다.",
  );
  const magic = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const head = String.fromCharCode(...magic);
  check(
    head.startsWith("\x89PNG\r\n\x1a\n") ||
      head.startsWith("\xff\xd8\xff") ||
      (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP"),
    "정지 PNG, JPG, WebP만 열 수 있습니다.",
  );
  if (head.startsWith("\x89PNG")) {
    const header = new DataView(magic.buffer);
    check(
      header.getUint32(16) * header.getUint32(20) <= 75000000,
      "원본은 7,500만 픽셀 이하로 준비하세요.",
    );
  }
  if (typeof ImageDecoder !== "undefined") {
    const type = head.startsWith("RIFF")
      ? "image/webp"
      : head.startsWith("\x89PNG")
        ? "image/png"
        : "image/jpeg";
    if (await ImageDecoder.isTypeSupported(type)) {
      const parser = new ImageDecoder({ data: file.stream(), type });
      try {
        await parser.tracks.ready;
        check(!parser.tracks.selectedTrack.animated, "움직이는 파일은 정지 이미지로 바꿔 주세요.");
      } finally {
        parser.close();
      }
    }
  }
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  check(
    img.width * img.height <= 75000000 && Math.max(img.width, img.height) <= 32768,
    "원본 최대 크기는 7,500만 픽셀, 한 변 32,768 px입니다.",
  );
  return img;
}
function read(img, rect, edge = 0) {
  const [x, y, r, b] = rect;
  check(
    rect.length === 4 &&
      rect.every(Number.isInteger) &&
      x >= 0 &&
      y >= 0 &&
      r <= img.width &&
      b <= img.height &&
      r > x &&
      b > y,
    "이미지 범위가 바뀌었습니다.",
  );
  const ratio = edge ? Math.min(1, edge / Math.max(r - x, b - y)) : 1;
  const w = Math.max(1, Math.round((r - x) * ratio)),
    h = Math.max(1, Math.round((b - y) * ratio));
  const canvas = new OffscreenCanvas(w, h),
    ctx = canvas.getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
  check(ctx, "이 브라우저에서 캔버스를 만들 수 없어요.");
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, x, y, r - x, b - y, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  canvas.width = canvas.height = 1;
  return { w, h, rgba };
}
async function encode(w, h, rgba, lossless = false) {
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext("2d", { colorSpace: "srgb" }).putImageData(new ImageData(rgba, w, h), 0, 0);
  const blob = await canvas.convertToBlob(
    lossless ? { type: "image/png" } : { type: "image/jpeg", quality: 0.81 },
  );
  canvas.width = canvas.height = 1;
  return blob;
}
async function digest(file) {
  const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function previews(msg, img) {
  const { cols = 1, rows = 1, inset = 0 } = msg.sheet || {};
  check(
    Number.isInteger(cols) &&
      Number.isInteger(rows) &&
      cols > 0 &&
      rows > 0 &&
      cols * rows <= 36 &&
      Number.isFinite(inset) &&
      inset >= 0 &&
      inset <= 10,
    "분할 범위를 확인하세요.",
  );
  const xs = cuts(img.width, cols),
    ys = cuts(img.height, rows),
    list = [];
  const looks = msg.values
    ? [{ name: "직접 보정", values: msg.values }]
    : variants(cols * rows > 1 ? 1 : msg.amount || 1);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const dx = Math.round(((xs[i + 1] - xs[i]) * inset) / 100),
        dy = Math.round(((ys[j + 1] - ys[j]) * inset) / 100);
      const rect = msg.rect ?? [xs[i] + dx, ys[j] + dy, xs[i + 1] - dx, ys[j + 1] - dy];
      const src = read(img, rect, 1152);
      for (const look of looks) {
        const { w, h } = src;
        const thumb = await encode(w, h, grade(src.rgba.slice(), look.values));
        list.push({
          rect,
          name: look.name,
          values: look.values,
          thumb,
          preview: [w, h],
          size: [rect[2] - rect[0], rect[3] - rect[1]],
        });
      }
    }
  return { list, source: [img.width, img.height] };
}
import { applyDetails, compress, describe, extract } from "./detail.mjs";
import { raster } from "./raster.mjs";
async function run(msg) {
  const img = await open(msg.file);
  try {
    if (msg.op === "draft") return await previews(msg, img);
    const src = read(img, msg.rect);
    img.close();
    grade(src.rgba, msg.values);
    if (msg.op === "master") return { file: await encode(src.w, src.h, src.rgba, true) };
    const plan = layout([src.w, src.h], msg.settings);
    if (msg.op === "tileInput" || msg.op === "tileResult") {
      const tile = plan.tiles[msg.index];
      check(tile, "현재 분할에 포함되지 않은 타일입니다.");
      const [left, top, right, bottom] = tile.region;
      const w = right - left,
        h = bottom - top,
        base = raster(src, plan)(tile.region, null, true);
      if (msg.op === "tileInput") {
        let file = await encode(w, h, asRGBA(base), true);
        if (file.size > 25 * 1024 * 1024) file = await encode(w, h, asRGBA(base));
        const ratio = Math.min(0.82, 680 / Math.max(src.w, src.h));
        const contextPlan = {
          ...plan,
          pixels: [Math.max(1, Math.round(src.w * ratio)), Math.max(1, Math.round(src.h * ratio))],
        };
        const context = raster(src, contextPlan)([0, 0, ...contextPlan.pixels], null, true);
        return {
          file,
          context: await encode(...contextPlan.pixels, asRGBA(context)),
          panel: { region: tile.region, pixels: plan.pixels },
        };
      }
      const candidate = await open(msg.candidate);
      const ratio = candidate.width / candidate.height / (w / h);
      const canvas = new OffscreenCanvas(w, h),
        ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(candidate, 0, 0, w, h);
      candidate.close();
      const { delta, report } = extract(base, ctx.getImageData(0, 0, w, h).data, tile, plan.pixels);
      if (Math.abs(1 - ratio) > 0.065) {
        report.accepted = false;
        report.reason = "타일의 비율이 달라 제외";
      }
      return {
        delta: await compress(delta),
        core: tile.core,
        report,
        index: msg.index,
        hash: msg.hash,
        evidence: msg.evidence,
      };
    }
    if (msg.op === "proof") {
      const { read, report } = prepare(src, plan);
      const box = proofBox(plan, msg.point || interestingPoint(src, plan));
      const patch = (rgb) => encode(box[2] - box[0], box[3] - box[1], asRGBA(rgb), true);
      const normal = read(box);
      const before = await patch(msg.patches?.length ? normal : read(box, null, true));
      return { before, after: await patch(await applyDetails(normal, box, msg.patches)), box, report };
    }
    check(msg.op === "print", "작업 종류가 잘못됐습니다.");
    const profile = new Uint8Array(
      await (await fetch(new URL("./srgb.icc", import.meta.url))).arrayBuffer(),
    );
    check(profile.length === 588, "sRGB 색상 프로필을 읽지 못했습니다.");
    const sha256 = await digest(msg.file);
    const { files, report, measured } = await printImage(
      src,
      plan,
      profile,
      (p) => postMessage({ progress: p }),
      msg.patches,
    );
    const record = {
      version: 3,
      ai_tiles: describe(msg.patches || [], measured),
      generation: msg.generation || null,
      source_sha256: sha256,
      rect: msg.rect,
      adjustments: msg.values,
      plan,
      report,
      output: Object.fromEntries(Object.entries(files).map(([k, b]) => [k, b.size])),
    };
    files.json = new Blob([JSON.stringify(record, null, 2)], { type: "application/json" });
    return { files, report };
  } finally {
    img.close();
  }
}
self.onmessage = async ({ data }) => {
  try {
    postMessage({ result: await run(data) });
  } catch (e) {
    postMessage({
      error:
        e.name === "InvalidStateError"
          ? "이미지를 해석할 수 없습니다. 정지 이미지 파일을 확인하세요."
          : String(e.message || e),
    });
  }
};
