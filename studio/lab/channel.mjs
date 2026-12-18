// Per-request authenticated encryption. The online service receives ciphertext and routing data only.
const encoder = new TextEncoder();
const hex = (b) => Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, "0")).join("");
const fromHex = (s) => {
  if (!/^04[0-9a-f]{128}$/.test(s)) throw Error("연결 PC의 공개키를 확인하지 못했습니다.");
  return Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
};
export const freshId = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export const digest = async (b) => hex(await crypto.subtle.digest("SHA-256", b));
export async function pair() {
  const privatePair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, [
    "deriveBits",
  ]);
  const publicKey = hex(await crypto.subtle.exportKey("raw", privatePair.publicKey));
  return {
    publicKey,
    async bind(remote, id, session, kind) {
      const peer = await crypto.subtle.importKey(
        "raw",
        fromHex(remote),
        { name: "ECDH", namedCurve: "P-256" },
        false,
        [],
      );
      const shared = await crypto.subtle.deriveBits(
        { name: "ECDH", public: peer },
        privatePair.privateKey,
        256,
      );
      const secret = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
      const context = ["architecture", 3, session, id, kind].join("/");
      const key = await crypto.subtle.deriveKey(
        { name: "HKDF", hash: "SHA-256", salt: encoder.encode(id), info: encoder.encode(context) },
        secret,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
      const args = (iv, direction) => ({
        name: "AES-GCM",
        iv,
        additionalData: encoder.encode(context + "/" + direction),
      });
      return {
        async seal(data, dir) {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const bytes = await crypto.subtle.encrypt(
            args(iv, dir),
            key,
            encoder.encode(JSON.stringify(data)),
          );
          const out = new Uint8Array(bytes.byteLength + 12);
          out.set(iv);
          out.set(new Uint8Array(bytes), 12);
          return out;
        },
        async open(raw, dir) {
          const bytes = new Uint8Array(raw);
          const plain = await crypto.subtle.decrypt(
            args(bytes.subarray(0, 12), dir),
            key,
            bytes.subarray(12),
          );
          return JSON.parse(new TextDecoder().decode(plain));
        },
      };
    },
  };
}
export function channel(base = "", extra = {}, send = fetch) {
  return async function call(action, fields = {}, body, signal) {
    const headers = { "X-Arch-Protocol": "3", ...extra };
    for (const [k, v] of Object.entries(fields)) headers["X-Arch-" + k] = v;
    if (body) headers["Content-Type"] = "application/octet-stream";
    const res = await send(base + "/api/arch/" + action, {
      method: "POST",
      headers,
      body,
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal,
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/octet-stream"))
      return res.arrayBuffer();
    const info = await res.json().catch(() => ({ error: "http_" + res.status }));
    if (!res.ok || info.error)
      throw Object.assign(Error(info.error || "http_error"), { status: res.status, reason: info.error });
    return info;
  };
}
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export async function work(call, state, execute) {
  const host = { session: state.session, public: state.keys.publicKey };
  const next = await call("next", { ...host, clean: state.total++ % 24 === 0 ? "1" : "0" });
  if (!next.id) return false;
  const { id, kind, lease } = next,
    route = { ...host, id, lease };
  const bound = await state.keys.bind(next.public, id, host.session, kind);
  let active = true,
    started = false;
  const heartbeat = setInterval(async () => {
    try {
      const ck = await call("ping", route);
      if (!ck.active) active = false;
    } catch {
      /* A missed heartbeat never restarts an image call. */
    }
  }, 12000);
  try {
    let result;
    try {
      const raw = await call("fetch", route);
      const job = await bound.open(raw, "request");
      if (!active || job.kind !== kind || job.approved !== true) throw Error("invalid");
      if (!(await call("ping", route)).active) return false;
      started = true;
      result = await execute(job);
      if (!result || (!result.error && !(result.data && result.kind === kind))) throw Error("empty");
    } catch {
      result = {
        error: started
          ? "이미지 결과를 확인할 수 없어 중단했습니다. 사용량을 확인해 주세요."
          : "작업 입력을 확인할 수 없습니다.",
      };
    }
    if (active) await call("finish", route, await bound.seal(result, "response"));
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}
