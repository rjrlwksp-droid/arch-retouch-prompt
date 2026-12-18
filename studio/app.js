"use strict";
const $ = (id) => document.getElementById(id);
const all = (css) => Array.from(document.querySelectorAll(css));
const show = (id, value) => ($(id).hidden = !value);
const say = (id, value) => ($(id).textContent = value);
const action = (id, handler) => $(id).addEventListener("click", handler);
const detailInput = new URLSearchParams(location.search).get("detail") === "1" && window.opener;
let token = location.hash.slice(1) || sessionStorage.getItem("arch-key") || "";
history.replaceState(null, "", "/");
sessionStorage.setItem("arch-key", token);
const EXAMPLES = [
  "블루 아워의 도서관 로비. 목재 계단을 따라 올라가면 중정이 보이고, 높은 석재 벽 아래에는 낮은 독서 공간이 이어진다.",
  "강을 가로질러 바라본 수변 공동주택 조감도. 중층 주거동 사이로 산책로와 열린 마당이 강까지 이어진다. 흐린 날의 차분한 공기감.",
  "도심 미술관의 백색 모형. 낮은 전시동 세 개가 중정을 두르고 지붕 위로 얇은 채광창이 솟는다.",
];
const LOCKS = all("#locks input");
let cat,
  mode = "new",
  seq = 0,
  preview = null,
  timer,
  toastTimer,
  busy = false,
  mark = "scope";
let resultSet = null,
  resultUrl = "",
  drag = null,
  currentDialog;
const textFields = [
  "name",
  "brief",
  "request",
  "scope",
  "protect",
  "anchor",
  "scene",
  "look",
  "scale",
  "cue",
];
const blank = (n) => ({
  name: "컷 " + String(n).padStart(2, "0"),
  scene: "auto",
  look: "auto",
  ratio: "",
  palette: "",
  brief: "",
  request: "",
  scope: "",
  anchor: "",
  protect: "",
  scale: "",
  cue: "",
  locks: [],
  refs: [],
  base: null,
  rects: {},
});
const init = () => ({ shots: [blank(1)], index: 0 });
const book = { new: init(), edit: init() };
const state = () => book[mode];
const shot = () => state().shots[state().index];
function toast(msg) {
  clearTimeout(toastTimer);
  say("toast", msg);
  show("toast", true);
  toastTimer = setTimeout(() => show("toast", false), 4200);
}

async function api(method, payload = {}, binary = false) {
  const r = await fetch("/api/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Arch-Token": token },
    body: JSON.stringify(payload),
  });
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw Error(data.error || "연결을 확인하세요. 작업이 중단됐어요.");
  }
  return binary ? r.blob() : r.json();
}
function dialog(title, copy, confirm) {
  if ($("modal").open) $("modal").close();
  say("title", title);
  say("message", copy);
  show("approve", Boolean(confirm));
  if (confirm) say("approve", confirm);
  say("cancel", confirm ? "취소" : "닫기");
  return new Promise((resolve) => {
    currentDialog = resolve;
    $("modal").showModal();
    $("cancel").focus();
  });
}
function finish(confirmed) {
  $("modal").close();
  if (currentDialog) currentDialog(confirmed);
  currentDialog = null;
}
action("approve", () => finish(true));
action("cancel", () => finish(false));
$("modal").oncancel = (e) => {
  e.preventDefault();
  finish(false);
};
function button(title, handler, cls) {
  const b = document.createElement("button");
  b.textContent = title;
  b.type = "button";
  b.className = cls || "";
  b.onclick = handler;
  return b;
}
function choices(select, entries) {
  select.replaceChildren();
  for (let [key, title] of Object.entries(entries)) select.add(new Option(title, key));
}
function chips() {
  all("[data-ratio]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.ratio === shot().ratio));
  all("#colors button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.key === shot().palette));
  say("paletteLabel", cat.palettes.find((row) => row.code === shot().palette)?.name || "설계색 우선");
}
function renderTabs() {
  const s = state(),
    area = $("views");
  area.replaceChildren();
  s.shots.forEach((row, index) => {
    const b = button(row.name || "이름 미입력", () => {
      s.index = index;
      draw();
    });
    b.setAttribute("aria-pressed", index === s.index);
    area.append(b);
  });
  const tab = area.children[s.index];
  area.scrollLeft =
    tab.offsetLeft - area.offsetLeft - Math.max(0, area.clientWidth - tab.clientWidth - 10);
  show("viewTools", s.shots.length > 1);
  show("identityBox", mode === "new" && s.shots.length > 1);
  show("compareBox", mode === "new" && s.shots.length === 1);
  show("duplicate", s.shots.length === 1);
}
function addView(copy) {
  const s = state();
  if (mode === "new" && $("variants").value)
    return toast("시안 비교를 끄면 개별 컷을 추가할 수 있어요.");
  if (s.shots.length >= 32) return toast("한 묶음에 최대 32컷까지 넣을 수 있어요.");
  let n = s.shots.length + 1;
  while (s.shots.some((row) => row.name === blank(n).name)) n++;
  const fresh = blank(n);
  if (copy) {
    const old = shot();
    Object.assign(fresh, {
      ...old,
      name: fresh.name,
      rects: { ...old.rects },
      refs: old.refs.map((r) => ({ ...r })),
      locks: [],
    });
  }
  s.shots.push(fresh);
  s.index = s.shots.length - 1;
  draw();
  (mode === "new" ? $("brief") : $("request")).focus();
}
function draw() {
  const r = shot(),
    edit = mode === "edit";
  show("results", resultSet?.mode === mode);
  for (const id of textFields) $(id).value = r[id] || "";
  LOCKS.forEach((box) => (box.checked = r.locks.includes(box.value)));
  for (const id of ["newForm", "newOptions", "lookField"]) show(id, !edit);
  for (const id of ["editForm", "scaleField"]) show(id, edit);
  all("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode));
  renderTabs();
  chips();
  paintBase();
  paintRefs();
  changed();
}
function notice(text) {
  say("notice", text || "");
  show("notice", Boolean(text));
}
function plate(scene, look, ratio) {
  const r = shot();
  say(
    "rightName",
    "VIEW " +
      String(state().index + 1).padStart(2, "0") +
      " / " +
      String(state().shots.length).padStart(2, "0"),
  );
  say("direction", cat.shots[scene] || (mode === "edit" ? "원본 리터치" : "새 장면"));
  const label = mode === "edit" ? "원본 시점 유지" : cat.looks[look] || "장면 · 빛 · 재료";
  say(
    "plateMeta",
    label +
      (ratio && ratio !== "original" ? "   /   " + ratio : "") +
      (mode === "edit" && r.cue ? "   /   " + cat.cues[r.cue] : ""),
  );
}
function list(id, lines) {
  const el = $(id);
  el.replaceChildren();
  lines.forEach((s) => {
    const li = document.createElement("li");
    li.textContent = s;
    el.append(li);
  });
}
function clearPlan() {
  show("versions", false);
  preview = null;
  show("proof", false);
  show("body", false);
  show("manifest", false);
  say("body", "");
  list("checks", []);
  ["copy", "saveText", "save", "create"].forEach((id) => ($(id).disabled = true));
  say("create", "이미지 생성 검토");
}
function changed() {
  clearTimeout(timer);
  const simple = state().shots.length === 1 && !(mode === "new" && $("variants").value);
  if (!simple) $("drafts").value = "1";
  show("proofOptions", simple);
  show("sheetNote", false);
  const epoch = ++seq,
    r = shot();
  clearPlan();
  notice("");
  plate(r.scene, r.look, r.ratio);
  show("suggest", false);
  say("count", r.brief.length + " / 1600");
  const empty =
    state().shots.length === 1 && (mode === "new" ? !r.brief.trim() : !r.base && !r.request.trim());
  show("empty", empty);
  if (empty) {
    $("empty").firstElementChild.textContent =
      mode === "new" ? "공간을 한두 문장으로 적어 보세요." : "원본 한 장과 바꿀 부분을 지정하세요.";
    $("empty").lastElementChild.textContent =
      mode === "new"
        ? "구도와 빛의 방향, 마감의 성질을 반영한 문안이 여기에 나타나요. 예시로 먼저 살펴봐도 좋아요."
        : "표시한 상자는 위치를 설명하는 좌표예요. 실제 픽셀 마스크가 아니므로 결과에서 경계를 대조하세요.";
    return;
  }
  timer = setTimeout(() => refresh(epoch), 285);
}
function describe(rect) {
  if (!rect) return "";
  return (
    " (왼쪽 위 기준 가로 " +
    rect.x +
    "~" +
    (rect.x + rect.w) +
    "%, 세로 " +
    rect.y +
    "~" +
    (rect.y + rect.h) +
    "%)"
  );
}
function toBrief() {
  const unique = new Map(),
    edit = mode === "edit";
  function collect(image) {
    if (!image) return "";
    const prev = unique.get(image.name);
    if (prev && prev.hash !== image.hash)
      throw Error("같은 파일명에 내용이 다른 첨부가 있어요. 이름을 구분하세요.");
    unique.set(image.name, image);
    return image.name;
  }
  const views = state().shots.map((r) => {
    const row = { name: r.name, scene: r.scene };
    if (edit) {
      row.base = collect(r.base);
      if (r.base) row.base_size = r.base.size;
      row.locks = r.locks;
      row.protect = r.protect
        .split(/[,，\n]/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (r.rects.protect) row.protect.push("지정 보호 구역" + describe(r.rects.protect));
      if (row.protect.includes(r.scope.trim()) && r.scope.trim())
        throw Error("수정 부위와 보호 구역이 같습니다.");
      if (r.rects.scope && r.rects.protect && intersects(r.rects.scope, r.rects.protect))
        throw Error("수정과 보호 상자가 겹칩니다. 두 영역을 분리하세요.");
      const e = {
        scope: r.scope.trim() + (r.scope.trim() ? describe(r.rects.scope) : ""),
        reference: r.anchor,
        request: r.request,
      };
      if (r.cue) e.cue = r.cue;
      if (r.scale) e.scale = r.scale;
      if (r.refs.length) e.use = r.refs.map((f) => f.image.name);
      row.edits = [e];
    } else {
      Object.assign(row, { brief: r.brief, look: r.look });
      if (r.ratio) row.ratio = r.ratio;
      if (r.palette) row.palette = r.palette;
    }
    if (r.refs.length)
      row.references = r.refs.map((f) => ({ file: collect(f.image), role: f.role, note: f.note }));
    return row;
  });
  const brief = views.length === 1 ? { mode, ...views[0] } : { mode, views };
  if (!edit && views.length === 1 && $("variants").value) {
    const axis = $("variants").value;
    brief.compare = { axis, values: axis === "look" ? ["sun", "overcast", "blue"] : ["L1", "L2", "L7"] };
  }
  if (!edit && views.length > 1 && $("identity").value.trim())
    brief.identity = $("identity").value.trim();
  const hashes = Object.fromEntries(Array.from(unique, ([name, f]) => [name, f.hash]));
  if (unique.size) brief.source_sha256 = hashes;
  if ([...unique.values()].reduce((n, x) => n + x.file.size, 0) > 50 * 1024 * 1024)
    throw Error("전체 첨부 크기를 50 MiB 이내로 줄여 주세요.");
  return { brief, hashes, files: unique, drafts: Number($("drafts").value) };
}
async function refresh(epoch) {
  try {
    if (mode === "edit" && shot().request.trim() && !shot().cue) {
      const guess = await api("infer", { text: shot().request });
      if (epoch !== seq) return;
      if (guess.cue !== "local") {
        say("suggest", "제안 적용 · " + cat.cues[guess.cue]);
        show("suggest", true);
        $("suggest").onclick = () => {
          shot().cue = guess.cue;
          $("cue").value = guess.cue;
          changed();
        };
      }
    }
    const input = toBrief();
    const data = await api("preview", {
      brief: input.brief,
      hashes: input.hashes,
      drafts: input.drafts,
    });
    if (epoch !== seq) return;
    preview = { ...input, ...data };
    present(state().index);
    for (const id of ["copy", "save", "saveText"]) $(id).disabled = false;
    show("manifest", Boolean(data.manifest));
    $("create").disabled = !data.ticket;
    say(
      "create",
      data.sheet ? "시안표 한 장 생성 검토" : data.plan.shots.length + "컷 이미지 생성 검토",
    );
    show("sheetNote", Boolean(data.sheet));
    if (data.sheet)
      say(
        "sheetNote",
        data.sheet.cols +
          "열 × " +
          data.sheet.rows +
          "행 · 한 이미지에 여러 안을 담아 한 칸의 해상도는 작아집니다. 결과의 경계를 확인한 뒤 시안표 분리로 나누세요.",
      );
    if (data.missing.length) notice("파일 확인 필요 · " + data.missing.join(", "));
  } catch (e) {
    if (epoch === seq) {
      clearPlan();
      notice(e.message);
    }
  }
}
function present(index) {
  preview.index = index;
  const entry = preview.plan.shots[index],
    compared = Boolean(preview.brief.compare);
  plate(entry.scene, entry.look, entry.ratio);
  show("versions", compared);
  if (compared) {
    say("rightName", "OPTION 0" + (index + 1) + " / 03");
    $("versions").replaceChildren(
      ...preview.plan.shots.map((s, i) => {
        const b = button(s.name, () => present(i), "mark");
        b.setAttribute("aria-pressed", i === index);
        return b;
      }),
    );
  }
  show("empty", false);
  show("body", true);
  say("body", entry.body);
  $("body").scrollTop = 0;
  show("proof", true);
  list("checks", entry.checks);
}
function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
function paintBase() {
  const r = shot();
  show("imageArea", Boolean(r.base));
  show("drop", !r.base);
  if (r.base) {
    $("basePreview").src = r.base.url;
    say("baseName", r.base.name + " · " + r.base.size.join(" × "));
  } else $("basePreview").removeAttribute("src");
  paintRects();
}
function paintRects(temp) {
  const area = $("boxes");
  area.replaceChildren();
  const boxes = { ...shot().rects };
  if (temp) boxes[mark] = temp;
  for (const [key, r] of Object.entries(boxes)) {
    const div = document.createElement("div");
    div.className = "rect " + key;
    Object.assign(div.style, { left: r.x + "%", top: r.y + "%", width: r.w + "%", height: r.h + "%" });
    area.append(div);
  }
}
function coord(e) {
  const b = $("map").getBoundingClientRect(),
    bound = (x) => Math.max(0, Math.min(100, Math.round(x * 100)));
  return [bound((e.clientX - b.left) / b.width), bound((e.clientY - b.top) / b.height)];
}
function box(e) {
  const [x, y] = coord(e);
  return {
    x: Math.min(x, drag[0]),
    y: Math.min(y, drag[1]),
    w: Math.abs(drag[0] - x),
    h: Math.abs(drag[1] - y),
  };
}
$("map").onpointerdown = (e) => {
  if (e.button === 0 && !busy) {
    drag = coord(e);
    $("map").setPointerCapture(e.pointerId);
  }
};
$("map").onpointermove = (e) => {
  if (drag) paintRects(box(e));
};
$("map").onpointerup = (e) => {
  if (!drag) return;
  const r = box(e);
  drag = null;
  if (r.w >= 1 && r.h >= 1) shot().rects[mark] = r;
  paintRects();
  changed();
};
$("map").onpointercancel = () => {
  drag = null;
  paintRects();
};
function paintRefs() {
  const el = $("refs"),
    r = shot();
  el.replaceChildren();
  $("refBox").open = r.refs.length > 0;
  say("refCount", r.refs.length ? r.refs.length + "개" : "선택 사항");
  r.refs.forEach((ref, index) => {
    const line = document.createElement("div");
    line.className = "refItem";
    const img = new Image();
    img.src = ref.image.url;
    img.alt = "참고 " + (index + 1);
    const caption = document.createElement("div"),
      desc = document.createElement("small");
    desc.textContent = ref.image.name;
    const select = document.createElement("select");
    select.ariaLabel = "참고 역할";
    choices(select, { material: "재료", lighting: "빛과 명암", marking: "표시 위치" });
    select.value = ref.role;
    select.onchange = () => {
      ref.role = select.value;
      changed();
    };
    caption.append(desc, select);
    const input = document.createElement("input");
    input.placeholder = "참고에서 가져올 단서만 입력하세요.";
    input.maxLength = 350;
    input.value = ref.note;
    input.oninput = () => {
      ref.note = input.value;
      changed();
    };
    line.append(
      img,
      caption,
      button(
        "삭제",
        () => {
          r.refs.splice(index, 1);
          paintRefs();
          releaseImages();
          changed();
        },
        "quiet",
      ),
      input,
    );
    el.append(line);
  });
}

const urls = new Set();
function releaseImages() {
  const used = new Set();
  for (const shots of [book.new.shots, book.edit.shots]) {
    shots.forEach((s) =>
      [s.base, ...s.refs.map((r) => r.image)].forEach((file) => {
        if (file) used.add(file.url);
      }),
    );
  }
  if (resultSet) resultSet.originals.forEach((url) => used.add(url));
  for (const url of urls)
    if (!used.has(url)) {
      URL.revokeObjectURL(url);
      urls.delete(url);
    }
}
async function decodeFile(file) {
  if (file.size > 25 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw Error("25 MiB 이하의 PNG·JPEG·WebP 파일을 사용하세요.");
  const url = URL.createObjectURL(file);
  urls.add(url);
  const img = new Image();
  img.src = url;
  await img.decode();
  if (img.naturalWidth * img.naturalHeight > 75000000) throw Error("이미지의 픽셀 수가 너무 많습니다.");
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
  return { file, url, hash, name: file.name, size: [img.naturalWidth, img.naturalHeight] };
}
async function readFile(file, asBase) {
  if (busy || !file) return;
  const target = shot();
  try {
    if (!asBase && target.refs.length >= 4) throw Error("참고 이미지는 네 장까지 추가할 수 있어요.");
    const item = await decodeFile(file),
      hash = item.hash;
    if (!asBase && [target.base, ...target.refs.map((r) => r.image)].some((x) => x?.hash === hash))
      throw Error("이미 등록한 이미지예요. 같은 파일을 두 번 추가할 수 없어요.");
    if (asBase) {
      if (target.refs.some((r) => r.image.hash === hash))
        throw Error("선택한 원본을 참고에서 먼저 빼세요.");
      target.base = item;
      target.locks = [];
      target.rects = {};
    } else target.refs.push({ image: item, role: "material", note: "" });
    if (target === shot()) draw();
    else changed();
  } catch (e) {
    toast(e.name === "EncodingError" ? "열 수 없는 이미지예요." : e.message);
  } finally {
    releaseImages();
  }
}
function restoreBox(value, view, key) {
  const match = value.match(/ \(왼쪽 위 기준 가로 (\d+)~(\d+)%, 세로 (\d+)~(\d+)%\)$/);
  if (!match) return value;
  const [x, x2, y, y2] = match.slice(1).map(Number);
  if (x2 > 100 || y2 > 100 || x2 <= x || y2 <= y) throw Error("저장된 좌표를 확인하세요.");
  view.rects[key] = { x, y, w: x2 - x, h: y2 - y };
  return value.slice(0, match.index);
}
async function loadProject(selection) {
  if (!selection.length || busy) return;
  const docs = selection.filter((f) => f.name.toLowerCase().endsWith(".json"));
  if (docs.length !== 1 || docs[0].size > 950000)
    return toast("작업 JSON 한 개와 해당 이미지를 함께 선택하세요.");
  const unsupported = "고급 설정이 포함된 파일이에요. 원본 작업 JSON으로 명령행 생성기를 사용하세요.";
  try {
    const { brief } = await api("import", { content: await docs[0].text() });
    const data = brief.views || [brief],
      edit = brief.mode === "edit";
    const files = new Map(),
      required = new Set(),
      views = [];
    if ((brief.targets && brief.targets.join() !== "chatgpt-image") || brief.shared_condition_ids)
      throw Error(unsupported);
    const compare = brief.compare?.axis || "";
    if (
      compare &&
      brief.compare.values.join() !== (compare === "look" ? "sun,overcast,blue" : "L1,L2,L7")
    )
      throw Error(unsupported);
    for (const row of data) {
      if (edit) required.add(row.base);
      (row.references || []).forEach((f) => required.add(f.file));
    }
    const imageFiles = selection.filter((f) => f !== docs[0]);
    if (imageFiles.reduce((n, f) => n + f.size, 0) > 50 * 1024 * 1024)
      throw Error("전체 이미지가 50 MiB를 넘습니다.");
    const missing = [...required].filter((name) => !imageFiles.some((file) => file.name === name));
    if (missing.length)
      throw Error("작업 JSON과 다음 원본을 함께 선택해 주세요.\n" + missing.join(", "));
    if (required.size !== imageFiles.length)
      throw Error("저장한 작업에 필요한 원본과 참고만 선택하세요.");
    for (const file of imageFiles) {
      const item = await decodeFile(file);
      if (brief.source_sha256 && brief.source_sha256[file.name] !== item.hash)
        throw Error(file.name + "의 내용이 승인 당시와 다릅니다. 기존 작업을 유지합니다.");
      files.set(file.name, item);
    }
    for (const row of data) {
      const x = blank(views.length + 1);
      x.name = row.name || x.name;
      x.scene = row.scene || "auto";
      if (edit) {
        if (row.edits.length !== 1 || row.output) throw Error(unsupported);
        x.base = files.get(row.base);
        if (row.base_size && row.base_size.join() !== x.base.size.join())
          throw Error("저장된 원본 크기가 달라요.");
        const change = row.edits[0];
        x.scope = restoreBox(change.scope, x, "scope");
        x.anchor = change.reference;
        x.cue = change.cue;
        x.request = change.request;
        x.scale = change.scale || "";
        x.locks = brief.source_sha256 ? row.locks || brief.locks : [];
        x.protect = (row.protect || brief.protect)
          .filter((s) => {
            if (!s.startsWith("지정 보호 구역 (왼쪽 위 기준")) return true;
            restoreBox(s, x, "protect");
            return !x.rects.protect;
          })
          .join(", ");
      } else {
        if (
          row.photo_terms ||
          brief.photo_terms ||
          (row.identity && row !== brief) ||
          (row.identity && !brief.views)
        )
          throw Error(unsupported);
        x.brief = row.brief;
        x.ratio = row.ratio || brief.ratio || "";
        x.look = row.look || brief.look || "auto";
        x.palette = row.palette || brief.palette || "";
      }
      x.refs = (row.references || []).map((r) => {
        if (!["material", "lighting", "marking"].includes(r.role) || r.roles?.length)
          throw Error(unsupported);
        return { image: files.get(r.file), role: r.role, note: r.note };
      });
      views.push(x);
    }
    const prior = book[brief.mode].shots;
    if (
      prior.some((x) => x.brief || x.base || x.refs.length || x.request || x.protect) &&
      !(await dialog(
        "저장한 작업 열기",
        "현재 모드의 입력을 저장한 " + views.length + "컷으로 바꿉니다. 원본 파일은 유지됩니다.",
        "작업 열기",
      ))
    )
      return;
    mode = brief.mode;
    book[mode] = { shots: views, index: 0 };
    if (!edit) {
      $("identity").value = brief.identity || "";
      $("variants").value = compare;
      say("compareLabel", compare ? "3가지 안" : "한 가지 조건만 변경");
    }
    draw();
    toast("작업을 불러왔어요. 이미지 요청은 실행하지 않았어요.");
  } catch (e) {
    await dialog("작업을 열지 못했어요", e.message);
  } finally {
    releaseImages();
  }
}
function base64(file) {
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(reader.result.split(",")[1]);
    reader.onerror = () => fail(Error("선택한 파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
}
function save(filename, value, kind = "application/json") {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const url = URL.createObjectURL(new Blob([text + "\n"], { type: kind + ";charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function setBusy(enabled) {
  busy = enabled;
  document.querySelector(".left").inert = enabled;
  $("drafts").disabled = enabled;
  $("modes").inert = enabled;
  $("create").disabled = enabled || !preview?.ticket;
  $("close").disabled = enabled;
  $("probe").disabled = enabled;
}
async function create() {
  const snapshot = preview;
  if (!snapshot?.ticket || busy) return;
  const list = snapshot.plan.shots
    .map((s) => s.name + " · " + (s.images.map((f) => f.file).join(", ") || "문안만"))
    .join("\n");
  const confirm = await dialog(
    snapshot.sheet
      ? "시안표 한 장 · " + snapshot.sheet.count + "안 생성"
      : "이미지 " + snapshot.plan.shots.length + "컷 생성",
    list +
      "\n\n검토한 문안과 위 첨부를 현재 Codex의 ChatGPT 계정으로 전송합니다. 사용량이 소모될 수 있어요. 한 컷씩 실행하며 오류가 나면 다음 컷도 멈춥니다.\n\n저장 위치는 사용자 폴더의 ArchRetouch입니다.",
    "생성 시작",
  );
  if (!confirm || snapshot !== preview || busy) return;
  const ticket = snapshot.ticket;
  snapshot.ticket = null;
  setBusy(true);
  say("create", "이미지를 생성하고 있어요…");
  notice("이 창을 열어 두세요. 오류가 나면 자동으로 다시 시도하지 않습니다.");
  try {
    const files = Object.create(null);
    for (const [name, item] of snapshot.files) files[name] = await base64(item.file);
    const data = await api("create", {
      brief: snapshot.brief,
      files,
      ticket,
      drafts: snapshot.drafts,
      confirm: true,
    });
    resultSet = {
      ...data,
      mode: snapshot.plan.mode,
      originals: snapshot.plan.shots.map((s) => {
        if (snapshot.sheet) return null;
        const base = s.images.find((x) => x.role === "original");
        return base ? snapshot.files.get(base.file).url : null;
      }),
    };
    releaseImages();
    show("results", true);
    choices($("resultPick"), Object.fromEntries(data.records.map((r, i) => [String(i), r.name])));
    say("savedTo", data.records.length + "컷 저장 · " + data.folder);
    notice("저장했습니다. 아래에서 원본과 대조하세요.");
    await showResult();
    $("results").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    notice(e.message || "생성을 중단했습니다.");
  } finally {
    setBusy(false);
    say("create", "새로 검토한 뒤 생성할 수 있어요");
  }
}
async function showResult() {
  const index = Number($("resultPick").value);
  const meta = resultSet.records[index],
    source = resultSet.originals[index];
  const matching = source && !meta.flags.includes("aspect_ratio");
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  $("after").removeAttribute("src");
  $("before").removeAttribute("src");
  show("slider", false);
  show("before", false);
  const file = await api("result", { handle: meta.handle }, true);
  if (String(index) !== $("resultPick").value) return;
  resultUrl = URL.createObjectURL(file);
  $("after").src = resultUrl;
  if (matching) {
    $("before").src = source;
    show("before", true);
    show("slider", true);
    $("split").value = 50;
    $("before").style.clipPath = "inset(0 50% 0 0)";
  }
  say(
    "reviewNote",
    meta.size.join(" × ") +
      " px · " +
      (meta.flags.length
        ? "요청한 비율 또는 크기와 다릅니다. 자동으로 자르거나 늘리지 않았어요."
        : matching
          ? "경계를 좌우로 움직여 원본과 결과의 위치를 대조하세요."
          : "결과의 형상과 재료를 직접 확인하세요."),
  );
  list("resultChecks", meta.checks);
  say("toLab", resultSet.sheet ? "시안표 분리 및 인쇄" : "선택한 결과로 시안·인쇄 열기");
  if (resultSet.sheet)
    say(
      "reviewNote",
      meta.size.join(" × ") +
        " px · " +
        resultSet.sheet.cols +
        "열 × " +
        resultSet.sheet.rows +
        "행이 맞는지 먼저 확인하세요.",
    );
}
function openLab() {
  const meta = resultSet?.records[Number($("resultPick").value)];
  if (!meta || busy) return;
  const sheet = resultSet.sheet;
  const win = window.open("/lab/?selected#retouch", "_blank");
  if (!win) {
    toast("새 창을 허용하거나 저장 폴더에서 이미지를 다시 여세요.");
    return;
  }
  const receive = async (e) => {
    if (e.origin !== location.origin || e.source !== win || e.data?.type !== "arch-ready") return;
    removeEventListener("message", receive);
    try {
      const file = await api("result", { handle: meta.handle }, true);
      win.postMessage({ type: "arch-image", file, sheet }, location.origin);
    } catch (e) {
      toast(e.message);
    }
  };
  addEventListener("message", receive);
  setTimeout(() => removeEventListener("message", receive), 30000);
}
function acceptMaster() {
  if (!detailInput) return;
  const receive = async (e) => {
    if (
      e.source !== detailInput ||
      e.origin !== location.origin ||
      e.data?.type !== "detail-source" ||
      !(e.data.file instanceof File)
    )
      return;
    removeEventListener("message", receive);
    mode = "edit";
    const v = shot();
    Object.assign(v, {
      scope: "화면에서 식별되는 건축물의 마감면 내부",
      anchor: "같은 재료의 결 방향과 부재 크기",
      request:
        "현 구도와 빛을 유지하고 마감 재질의 결을 인쇄에서 자연스럽게 읽히는 정도로만 보강한다. 보이지 않는 글자와 부재를 만들지 않는다.",
      protect: "문자, 간판, 외곽선, 기존 창틀, 마감면 이외의 영역",
      cue: "finish",
      scale: "surface",
    });
    draw();
    await readFile(e.data.file, true);
    if (v.base) toast("선택 컷을 열었어요. 수정 범위와 네 가지 보존 조건을 직접 확인하세요.");
  };
  addEventListener("message", receive);
  detailInput.postMessage({ type: "detail-ready" }, location.origin);
  setTimeout(() => removeEventListener("message", receive), 45000);
}
function start() {
  acceptMaster();
  action("toLab", openLab);
  $("drafts").onchange = changed;
  choices($("scene"), { auto: "자동 판단", ...cat.shots });
  choices($("look"), { auto: "자동 판단", ...cat.looks });
  choices($("cue"), { "": "수정 속성 선택", ...cat.cues });
  for (const row of [{ code: "", name: "사용 안 함", colors: [] }, ...cat.palettes]) {
    const b = button(row.name, () => {
      shot().palette = row.code;
      chips();
      changed();
    });
    const span = document.createElement("span");
    row.colors.forEach((color) => {
      const dot = document.createElement("i");
      dot.style.background = color;
      span.append(dot);
    });
    b.append(span);
    b.dataset.key = row.code;
    $("colors").append(b);
  }
  for (const id of textFields) {
    $(id).oninput = () => {
      shot()[id] = $(id).value;
      if (id === "name") renderTabs();
      changed();
    };
  }
  $("identity").oninput = changed;
  $("variants").onchange = () => {
    say("compareLabel", $("variants").value ? "3가지 안" : "한 가지 조건만 변경");
    changed();
  };
  all("[data-mode]").forEach(
    (b) =>
      (b.onclick = () => {
        mode = b.dataset.mode;
        draw();
      }),
  );
  all("[data-example]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (
          shot().brief &&
          !EXAMPLES.includes(shot().brief) &&
          !(await dialog("예시 불러오기", "이 컷의 설명을 예시로 바꿀까요?", "불러오기"))
        )
          return;
        shot().brief = EXAMPLES[Number(b.dataset.example)];
        shot().scene = "auto";
        shot().look = "auto";
        draw();
      }),
  );
  all("[data-ratio]").forEach(
    (b) =>
      (b.onclick = () => {
        shot().ratio = b.dataset.ratio;
        chips();
        changed();
      }),
  );
  all("[data-mark]").forEach(
    (b) =>
      (b.onclick = () => {
        mark = b.dataset.mark;
        all("[data-mark]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      }),
  );
  LOCKS.forEach(
    (box) =>
      (box.onchange = () => {
        shot().locks = LOCKS.filter((x) => x.checked).map((x) => x.value);
        changed();
      }),
  );
  action("lockAll", () => {
    LOCKS.forEach((box) => (box.checked = true));
    shot().locks = LOCKS.map((b) => b.value);
    changed();
  });
  action("resetRects", () => {
    shot().rects = {};
    paintRects();
    changed();
  });
  action("add", () => addView(false));
  action("dup", () => addView(true));
  action("duplicate", () => addView(true));
  action("remove", async () => {
    if (
      !(await dialog(
        "컷 삭제",
        shot().name + " 작업을 이 묶음에서 뺄까요? 원본 파일은 그대로 남아요.",
        "컷 삭제",
      ))
    )
      return;
    const s = state();
    s.shots.splice(s.index, 1);
    s.index = Math.max(0, s.index - 1);
    releaseImages();
    draw();
  });
  action("pickBase", () => $("base").click());
  action("drop", () => $("base").click());
  action("load", () => $("project").click());
  $("project").onchange = () => {
    const files = [...$("project").files];
    $("project").value = "";
    loadProject(files);
  };
  action("addRef", () => $("ref").click());
  for (const id of ["base", "ref"])
    $(id).onchange = () => {
      const file = $(id).files[0];
      $(id).value = "";
      readFile(file, id === "base");
    };
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    if (mode !== "edit" || !e.target.closest("#drop,#imageArea"))
      return toast("편집 원본 영역에 한 장을 놓으세요.");
    if (e.dataTransfer.files.length !== 1) return toast("편집 원본은 한 장만 선택하세요.");
    readFile(e.dataTransfer.files[0], true);
  });
  action("refresh", () => {
    changed();
    if (innerWidth <= 850) document.querySelector(".right").scrollIntoView({ behavior: "smooth" });
  });
  action("copy", async () => {
    try {
      await navigator.clipboard.writeText(preview.plan.shots[preview.index].body);
      toast("현재 컷의 본문을 복사했어요.");
    } catch {
      toast("본문을 선택해 직접 복사해 주세요.");
    }
  });
  action("save", () => save("brief.json", preview.brief));
  action("saveText", () =>
    save(
      "prompts.txt",
      preview.plan.shots
        .map((s) => (preview.plan.shots.length === 1 ? s.body : s.name + "\n\n" + s.body))
        .join("\n\n"),
      "text/plain",
    ),
  );
  action("manifest", () => save("review.json", preview.manifest));
  action("create", create);
  $("resultPick").onchange = () => showResult().catch((e) => toast(e.message));
  $("split").oninput = () =>
    ($("before").style.clipPath = "inset(0 " + (100 - Number($("split").value)) + "% 0 0)");
  action("probe", async () => {
    $("probe").disabled = true;
    say("probe", "확인 중…");
    try {
      const info = await api("probe");
      toast("Codex " + info.version + " · ChatGPT 로그인 확인. 이미지 호출은 하지 않았어요.");
    } catch (e) {
      toast(e.message);
    } finally {
      say("probe", "연결 확인");
      $("probe").disabled = busy;
    }
  });
  action("help", () =>
    dialog(
      "아키리터치 사용법",
      "1. 새 장면은 시점과 공간을 적으세요. 원본 리터치는 사진을 선택하고 수정 범위, 비교 단서, 보호 구역을 지정하세요.\n\n" +
        "2. 컷을 추가해 설계 조건을 공유할 수 있어요. 작업 JSON에는 문안 조건과 이미지 파일명·해시가 담겨요. 열기에서 JSON과 등록한 사진을 함께 선택하세요.\n\n" +
        "3. 이미지 생성 검토에서 전송할 컷을 확인하세요. 생성에는 ChatGPT로 로그인한 Codex CLI와 이미지 도구가 필요해요.\n\n" +
        "입력은 이 탭에서만 유지됩니다. 새로 고침 또는 종료 전에 저장하세요. 사용하지 않으면 30분 뒤 로컬 연결이 닫힙니다.",
    ),
  );
  action("close", async () => {
    if (!(await dialog("작업실 종료", "저장하지 않은 입력은 사라져요. 로컬 연결을 종료할까요?", "종료")))
      return;
    await api("close");
    sessionStorage.removeItem("arch-key");
    token = "";
    document.body.replaceChildren();
    const end = document.createElement("p");
    end.textContent = "작업실을 종료했습니다. 탭을 닫아 주세요.";
    end.style.padding = "32px";
    document.body.append(end);
  });
  draw();
}
api("catalog")
  .then((data) => {
    cat = data;
    start();
  })
  .catch((err) => notice(err.message));
