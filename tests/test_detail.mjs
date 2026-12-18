import { test } from "node:test";
import assert from "node:assert/strict";
import { extract, compress, applyDetails, describe, patchTag } from "../studio/lab/detail.mjs";
import { compare, reading } from "../studio/lab/reference.mjs";
import { pair, freshId, work } from "../studio/lab/channel.mjs";

function pairImages(w, h) {
  const source = new Uint8Array(w * h * 3),
    out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = (x < w / 2 ? 45 : 152) + Math.round(18 * Math.cos(y * 0.15) + 14 * Math.sin(x * 0.19));
      source.fill(v, i * 3, i * 3 + 3);
      out.fill(v, i * 4, i * 4 + 3);
      out[i * 4 + 3] = 255;
    }
  return { source, out };
}
const size = 112,
  tile = { core: [9, 9, 103, 103], region: [0, 0, size, size] };
const core = tile.core;
test("Identical and misregistered returns cannot count as new texture", () => {
  const { source, out } = pairImages(size, size);
  const same = extract(source, out, tile, [size, size]);
  assert.equal(same.report.accepted, false);
  assert.equal(same.report.changed, 0);
  const wrong = extract(
    source,
    out.map((x) => 255 - x),
    tile,
    [size, size],
  );
  assert.equal(wrong.report.accepted, false);
  assert.ok(wrong.delta.every((x) => !x));
  assert.throws(() => extract(source, out.subarray(4), tile, [size, size]));
});
test("Selected high-frequency detail respects seams, strong edges, partial strips and omission", async () => {
  const { source, out } = pairImages(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = (Math.floor(i / size) + i) % 2 ? 6 : -6;
    for (let k = 0; k < 3; k++) out[4 * i + k] += v;
  }
  const { delta, report } = extract(source, out, tile, [size, size]);
  assert.ok(report.accepted);
  assert.ok(report.maxStep > 0 && report.maxStep <= 12);
  const item = { index: 4, core, delta: await compress(delta), report, hash: "sample" };
  const full = await applyDetails(source.slice(), tile.region, [item]);
  const counts = new Map();
  const sliced = source.slice();
  for (let y = 0; y < size; y += 7) {
    const b = Math.min(y + 7, size);
    await applyDetails(sliced.subarray(y * size * 3, b * size * 3), [0, y, size, b], [item], counts);
  }
  assert.deepEqual(full, sliced);
  assert.equal(describe([item], counts)[0].changed_in_output, report.changed);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 3 * (y * size + x),
        d = full[i] - source[i];
      assert.ok(Math.abs(d) <= 12);
      assert.equal(d, full[i + 1] - source[i + 1]);
      assert.equal(d, full[i + 2] - source[i + 2]);
      if (x <= 9 || x >= 102 || y <= 9 || y >= 102 || x === 55 || x === 56) assert.equal(d, 0);
    }
  assert.deepEqual(await applyDetails(source.slice(), tile.region, [{ ...item, omit: true }]), source);
});
test("Pixel changes that clip to black or white do not inflate the output report", async () => {
  const input = new Uint8Array([0, 0, 0, 255, 255, 255, 7, 0, 0, 0, 0, 0]);
  const patch = {
    core: [0, 0, 4, 1],
    index: 0,
    report: { accepted: true, changed: 4 },
    delta: await compress(Int8Array.of(-4, 1, -9, 2)),
  };
  const counts = new Map();
  await applyDetails(input, patch.core, [patch], counts);
  const stat = describe([patch], counts)[0];
  assert.equal(stat.changed_in_output, 2);
  assert.equal(stat.report.changed, 4);
  assert.deepEqual([...input], [0, 0, 0, 255, 255, 255, 0, 0, 0, 2, 2, 2]);
});
test("Editing the source rectangle, tone or output geometry invalidates old patches", () => {
  const shot = { rect: [0, 0, 4, 4], values: [0, 0, 0] },
    plan = { pixels: [1024, 1024], edge: 2048, mode: "clean" };
  const tag = patchTag(shot, plan);
  for (const delta of [{ pixels: [1000, 1000] }, { edge: 1024 }, { mode: "detail" }])
    assert.notEqual(tag, patchTag(shot, { ...plan, ...delta }));
  assert.notEqual(tag, patchTag({ ...shot, values: [1, 0, 0] }, plan));
  assert.notEqual(tag, patchTag({ ...shot, rect: [1, 0, 4, 4] }, plan));
});
test("Reference observations are direction-dependent and flatten alpha onto white", () => {
  const bright = reading(new Uint8Array([58, 14, 12, 0, 250, 160, 100, 255]), 2, 1);
  const blue = reading(new Uint8Array([40, 80, 140, 255, 5, 40, 128, 255]), 2, 1);
  assert.equal(bright.palette.length, 5);
  assert.equal(bright.palette.at(-1), "#ffffff");
  assert.match(compare(bright, blue).note, /푸른/);
  assert.match(compare(blue, bright).note, /따뜻한/);
  assert.throws(() => reading(new Uint8Array(1), 2, 1));
});
test("Encrypted jobs are scoped to the session, kind, job and request direction", async () => {
  const a = await pair(),
    b = await pair(),
    id = freshId(),
    session = freshId();
  const x = await a.bind(b.publicKey, id, session, "mood");
  const y = await b.bind(a.publicKey, id, session, "mood");
  const job = { kind: "mood", prompt: "one view" },
    wire = await x.seal(job, "request");
  assert.deepEqual(await y.open(wire, "request"), job);
  await assert.rejects(y.open(wire, "response"));
  for (const args of [
    [freshId(), session, "mood"],
    [id, freshId(), "mood"],
    [id, session, "tile"],
  ]) {
    const other = await b.bind(a.publicKey, ...args);
    await assert.rejects(other.open(wire, "request"));
  }
  wire[wire.length - 1] ^= 128;
  await assert.rejects(y.open(wire, "request"));
});
test("Invalid approvals, revoked requests and execution failures never get retried", async () => {
  for (const testCase of ["blocked", "revoked", "failed"]) {
    const a = await pair(),
      b = await pair(),
      id = freshId(),
      session = freshId(),
      kind = "edit";
    const k = await a.bind(b.publicKey, id, session, kind);
    const wire = await k.seal({ kind, approved: testCase !== "blocked" }, "request");
    let calls = 0,
      result;
    const call = async (method, _, body) => {
      if (method === "next") return { id, kind, lease: freshId(), public: a.publicKey };
      if (method === "fetch") return wire;
      if (method === "ping") return { active: testCase !== "revoked" };
      if (method === "finish") {
        result = await k.open(body, "response");
        return {};
      }
      assert.fail(method);
    };
    await work(call, { keys: b, session, total: 0 }, async () => {
      calls++;
      throw Error("intentional");
    });
    assert.equal(calls, testCase === "failed" ? 1 : 0);
    if (testCase !== "revoked") assert.ok(result.error);
  }
});
