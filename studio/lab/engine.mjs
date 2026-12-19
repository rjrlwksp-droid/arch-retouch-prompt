// Only the temporary loopback server started by this copy of Studio may receive a job.
async function digest(bytes) {
  const hashed = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hashed, (v) => v.toString(16).padStart(2, "0")).join("");
}
async function local(endpoint, payload, signal) {
  const key = sessionStorage.getItem("arch-key");
  if (
    location.protocol !== "http:" ||
    location.hostname !== "127.0.0.1" ||
    !location.port ||
    !/^[a-f0-9]{64}$/.test(key || "")
  )
    throw Error("실행기로 연 이 PC의 작업실에서 다시 시도하세요.");
  const res = await fetch("/api/" + endpoint, {
    method: "POST",
    cache: "no-store",
    mode: "same-origin",
    credentials: "omit",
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
  const { version } = await local("probe", {});
  if (!version) throw Error("이 PC의 Codex 로그인을 확인해 주세요.");
  return { version };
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
export async function requestImage(job, notify = () => {}, signal) {
  if (job.approved !== true) throw Error("실행 전 작업을 확인하세요.");
  let data;
  try {
    notify("이 PC의 Codex로 이미지 생성 중");
    data = await local("scene", job, signal);
  } catch (e) {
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
