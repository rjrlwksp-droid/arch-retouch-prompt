/** Run with node --test tests/test_print.mjs. All pixels are synthetic. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { layout, grid, proofBox, interestingPoint } from "../studio/lab/layout.mjs";
import { grade, variants } from "../studio/lab/looks.mjs";
import { prepare, printImage } from "../studio/lab/process.mjs";
const profile = readFileSync(new URL("../studio/lab/srgb.icc", import.meta.url));
function fixture(w = 429, h = 257) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      const glazing = x % 28 > 3 && y % 22 > 5;
      rgba[k] = glazing ? 49 + (x % 50) : 192;
      rgba[k + 1] = glazing ? 77 + (y % 65) : 198;
      rgba[k + 2] = glazing ? 90 + ((x * y) % 91) : 194;
      if (x === Math.round(y * 1.55)) rgba[k] = rgba[k + 1] = rgba[k + 2] = 255;
      rgba[k + 3] = 255;
    }
  return { w, h, rgba };
}
function fromPng(data) {
  const w = data.readUInt32BE(16),
    h = data.readUInt32BE(20);
  const chunks = [];
  let ppm;
  for (let i = 8; i < data.length;) {
    const length = data.readUInt32BE(i),
      type = data.toString("ascii", i + 4, i + 8);
    if (type === "pHYs") ppm = data.readUInt32BE(i + 8);
    if (type === "IDAT") chunks.push(data.subarray(i + 8, i + 8 + length));
    i += length + 12;
  }
  const src = inflateSync(Buffer.concat(chunks)),
    dst = new Uint8Array(w * h * 3);
  let q = 0,
    k = 0;
  for (let y = 0; y < h; y++) {
    assert.equal(src[q++], 1);
    for (let i = 0; i < w * 3; i++, k++) dst[k] = src[q++] + (i >= 3 ? dst[k - 3] : 0);
  }
  assert.equal(q, src.length);
  return { w, h, ppm, dst };
}
test("independent axes follow the aspect of the fitted image, including panoramic prints", () => {
  for (const [size, expected] of [
    [
      [1920, 1080],
      [6, 3],
    ],
    [
      [1080, 1920],
      [3, 6],
    ],
    [
      [1600, 1600],
      [4, 4],
    ],
    [
      [3200, 800],
      [6, 2],
    ],
  ]) {
    const p = layout(size, { paper: "A1" });
    assert.deepEqual([p.cols, p.rows], expected);
    assert.ok(Math.abs(p.image[0] / p.image[1] - size[0] / size[1]) < 1e-10);
    for (let i = 0; i < 2; i++) assert.ok(Math.abs(p.page[i] - p.image[i] - 2 * p.margin[i]) < 1e-9);
  }
  assert.equal(layout([200, 140], { paper: "pixels", long: 1017 }).count, 1);
});
test("odd edges cover every pixel exactly once without exceeding the processing limit", () => {
  for (const edge of [1024, 1536, 2048, 2560, 3072])
    for (const w of [279, edge, edge + 1, 1979, 4035, 8011, 15021, 32767])
      for (const h of [233, 1023, 2048, 3011, 7207]) {
        const p = grid(w, h, edge);
        assert.equal(p.count, p.cols * p.rows);
        let sum = 0;
        for (const {
          core: [l, t, r, b],
          region: [x, y, u, v],
        } of p.tiles) {
          assert.ok(l < r && t < b && x <= l && y <= t && u >= r && v >= b);
          assert.ok(x >= 0 && y >= 0 && u <= w && v <= h && u - x <= edge && v - y <= edge);
          sum += (r - l) * (b - t);
        }
        assert.equal(sum, w * h);
      }
});
test("custom stock, pixel mode and print limits are enforced", () => {
  const p = layout([1632, 1033], { paper: "custom", width: 420, height: 594, ppi: 150 });
  assert.deepEqual(p.page, [420, 594]);
  assert.equal(p.pixels[0], 2480);
  for (const o of [
    { paper: "B7" },
    { paper: "custom", width: 22, height: NaN },
    { ppi: 6 },
    { ppi: Infinity },
    { edge: 100 },
    { paper: "A0", ppi: 600 },
    { paper: "pixels", long: 100 },
    { mode: "undefined" },
    { tiff: 1 },
  ]) {
    assert.throws(() => layout([900, 900], o));
  }
});
test("previews leave source pixels intact and never grade in place twice", () => {
  const { rgba } = fixture();
  assert.deepEqual(grade(rgba.slice(), variants(4)[0].values), rgba);
  assert.notDeepEqual(grade(rgba.slice(), variants(4)[2].values), rgba);
  assert.throws(() => grade(rgba.slice(), [1, 2]));
  assert.deepEqual(
    grade(new Uint8ClampedArray([0, 0, 0, 0]), variants(4)[0].values),
    new Uint8ClampedArray([255, 255, 255, 255]),
  );
});
test("learned proof and whole tiled output match bit for bit on seams", async () => {
  const src = fixture();
  const out = layout([src.w, src.h], {
    paper: "pixels",
    long: 2161,
    edge: 1024,
    mode: "learn",
    ppi: 240,
    pdf: true,
    tiff: true,
  });
  const reference = prepare(src, out),
    [w, h] = out.pixels;
  const full = reference.read([0, 0, w, h]);
  assert.ok(reference.report.validation > 0 && reference.report.gain >= 0);
  const box = proofBox(out, interestingPoint(src, out));
  const patch = reference.read(box),
    [x, y, r, b] = box;
  for (let i = 0; i < b - y; i++)
    assert.ok(
      Buffer.from(patch.subarray(3 * i * (r - x), 3 * (i + 1) * (r - x))).equals(
        full.subarray(3 * ((y + i) * w + x), 3 * ((y + i) * w + r)),
      ),
    );
  const { files } = await printImage(src, out, profile);
  const png = fromPng(Buffer.from(await files.png.arrayBuffer()));
  assert.equal(png.ppm, Math.round(240 / 0.0254));
  assert.ok(Buffer.from(png.dst).equals(full));
  const tiff = Buffer.from(await files.tif.arrayBuffer());
  assert.equal(tiff.toString("ascii", 0, 2), "II");
  assert.ok(tiff.subarray(-full.length).equals(full));
  const pdf = Buffer.from(await files.pdf.arrayBuffer());
  assert.match(pdf.toString("ascii", 0, 510), /\/PrintScaling \/None/);
  const pos = Number(pdf.toString("latin1").match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.toString("ascii", pos, pos + 4), "xref");
});
test("flat fields stay flat when no predictor can improve validation", () => {
  const src = fixture(201, 357);
  src.rgba.fill(157);
  const p = layout([201, 357], { paper: "pixels", long: 820, mode: "learn" });
  const { read, report } = prepare(src, p);
  assert.equal(report.accepted, 0);
  assert.ok(read([0, 0, ...p.pixels]).every((n) => n === 157));
});
