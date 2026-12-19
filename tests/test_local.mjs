import assert from "node:assert/strict";
import test from "node:test";
import { attach, connection, requestImage } from "../studio/lab/engine.mjs";

function fixture(t, respond) {
  const token = "1".repeat(64);
  const calls = [];
  const descriptor = Object.getOwnPropertyDescriptors(globalThis);
  for (const [name, value] of Object.entries({
    location: new URL("http://127.0.0.1:36119/lab/"),
    sessionStorage: { getItem: (k) => k === "arch-key" ? token : null },
    fetch: async (route, options) => {
      assert.ok(["/api/probe", "/api/scene"].includes(route));
      assert.equal(options.mode, "same-origin");
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers["X-Arch-Token"], token);
      const body = JSON.parse(options.body);
      calls.push({ route, body });
      return Response.json(await respond(route, body));
    },
  })) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (descriptor[name]) Object.defineProperty(globalThis, name, descriptor[name]);
      else delete globalThis[name];
    });
  }
  return calls;
}

test("probing only checks the local Codex login", async (t) => {
  const calls = fixture(t, () => ({ version: "local" }));
  assert.equal((await connection()).version, "local");
  assert.deepEqual(calls, [{ route: "/api/probe", body: {} }]);
  location.href = "https://example.invalid:4080/lab/";
  await assert.rejects(connection);
  location.href = "http://127.0.0.1:36119/";
  sessionStorage.getItem = () => null;
  await assert.rejects(connection);
  assert.equal(calls.length, 1);
});

test("mood, tile and single-image jobs use the same PC and preserve attachment order", async (t) => {
  const calls = fixture(t, (_, job) => ({
    ...job.images[0], kind: job.kind, mime: "image/png", inputs: job.images.map(i => i.sha256),
  }));
  for (const [kind, roles] of [["mood", ["original", "mood"]], ["tile", ["tile", "context"]], ["edit", ["original"]]]) {
    const images = await Promise.all(roles.map(role => attach(new Blob([role]), role)));
    const result = await requestImage({ kind, approved: true, images });
    assert.equal(await result.file.text(), roles[0]);
    assert.deepEqual(calls.at(-1).body.images.map(i => i.role), roles);
  }
  assert.equal(calls.length, 3);
});

test("rejected approvals, corrupt output and lost connections never trigger a fallback", async (t) => {
  const calls = fixture(t, () => {
    if (calls.length > 1) throw new TypeError("offline");
    return { kind: "new", mime: "image/png", inputs: [], data: "YWJj", sha256: "changed" };
  });
  const job = { kind: "new", images: [] };
  await assert.rejects(requestImage(job));
  assert.equal(calls.length, 0);
  await assert.rejects(requestImage({ ...job, approved: true }), /손상/);
  await assert.rejects(requestImage({ ...job, approved: true }), /중단/);
  assert.equal(calls.length, 2);
});
