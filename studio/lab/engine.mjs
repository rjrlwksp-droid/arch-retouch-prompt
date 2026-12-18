import { channel, digest, freshId, pair, wait } from "./channel.mjs";
const online = () => document.body.dataset.online === "1";
const call = channel();
const failures = {
  forbidden: "소유자 계정으로 로그인해 주세요.",
  disabled: "생성 연결이 준비되지 않았습니다.",
  offline: "연결 PC가 응답하지 않아 중지했습니다. 새로 생성하기 전에 연결 상태를 확인하세요.",
  in_use: "이미 처리 중인 요청이 있습니다. 완료된 뒤 다시 확인하세요.",
  missing: "작업 보관 시간이 지났거나 취소됐습니다.",
  storage: "서버에서 임시 이미지를 처리하지 못했습니다.",
  size: "이미지 용량을 줄여 주세요.",
  http_401: "로그인 시간이 만료되었습니다.",
  http_403: "접근 권한을 확인하세요.",
};
async function local(endpoint, payload, signal) {
  const key = sessionStorage.getItem("arch-key");
  if (!key) throw Error("처음 연 작업실에서 실행하세요.");
  const res = await fetch("/api/" + endpoint, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json", "X-Arch-Token": key },
    body: JSON.stringify(payload),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "연결에 실패했습니다.");
  return data;
}
export async function connection() {
  if (online()) return call("status");
  return { online: !!(await local("probe", {})).version, busy: false };
}
function base64(bytes) {
  let out = "";
  for (let p = 0; p < bytes.length; p += 24576)
    out += btoa(String.fromCharCode(...bytes.subarray(p, p + 24576)));
  return out;
}
export async function attach(file, role) {
  if (!file || file.size > 25 * 1024 * 1024) throw Error("생성 원본과 참고는 각각 25 MiB 이하여야 합니다.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { role, data: base64(bytes), sha256: await digest(bytes) };
}
async function queued(job, notify, signal) {
  const status = await call("status", {}, null, signal);
  if (!status.online) throw Error("생성 PC가 오프라인입니다. 연결 후 실행하세요.");
  const kp = await pair(),
    id = freshId(),
    fields = { session: status.session, id, public: kp.publicKey, kind: job.kind };
  const key = await kp.bind(status.public, id, status.session, job.kind);
  const body = await key.seal(job, "request");
  if (body.length > 69 * 1024 * 1024) throw Error("첨부 용량을 줄여 주세요.");
  let pending = false;
  try {
    notify("암호화한 작업을 전송하고 있습니다");
    pending = true;
    await call("submit", fields, body, signal);
    const start = Date.now();
    while (Date.now() - start < 900000) {
      if (signal?.aborted) throw new DOMException("cancel", "AbortError");
      const data = await call("inspect", fields, null, signal);
      if (data instanceof ArrayBuffer) return key.open(data, "response");
      if (!["running", "queued", "upload"].includes(data.state)) throw Error("취소한 요청입니다.");
      notify(data.state === "running" ? "GPT 이미지 생성 중" : "연결 PC에서 순서를 기다리는 중");
      await wait(data.state === "running" ? 3100 : 1550);
    }
    throw Error("작업 대기 시간을 초과했습니다.");
  } finally {
    if (pending) await call("forget", fields, null, AbortSignal.timeout(6000)).catch(() => {});
  }
}
export async function requestImage(job, notify = () => {}, signal) {
  if (job.approved !== true) throw Error("실행 전 작업을 확인하세요.");
  let data;
  try {
    data = online() ? await queued(job, notify, signal) : await local("scene", job, signal);
  } catch (e) {
    if (e.reason) throw Error(failures[e.reason] || "연결 PC의 작업을 확인할 수 없습니다.");
    if (e.name === "TypeError") throw Error("연결이 끊어져 중단했습니다. 자동으로 다시 요청하지 않습니다.");
    throw e;
  }
  if (data.error) throw Error(data.error);
  if (
    data.kind !== job.kind ||
    data.inputs?.length !== job.images.length ||
    job.images.some((im, i) => im.sha256 !== data.inputs[i])
  )
    throw Error("결과가 현재 요청과 일치하지 않습니다.");
  const bytes = Uint8Array.from(atob(data.data), (c) => c.charCodeAt(0));
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(data.mime) ||
    (await digest(bytes)) !== data.sha256
  )
    throw Error("전달받은 이미지가 손상되었습니다.");
  const file = new File(
    [bytes],
    "ArchRetouch-" + job.kind + "-" + data.sha256.slice(0, 10) + "." + data.mime.split("/")[1],
    { type: data.mime },
  );
  delete data.data;
  return { ...data, file };
}
