import { mount } from "./workbench.mjs";
if (/^#[a-f0-9]{64}$/.test(location.hash) && !document.body.dataset.online) {
  sessionStorage.setItem("arch-key", location.hash.slice(1));
  history.replaceState(null, "", location.pathname + "#retouch");
}
import { check, layout, cuts } from "./layout.mjs";
import { controls, recipes } from "./looks.mjs";

const $ = (id) => document.getElementById(id);
const show = (id, value) => ($(id).hidden = !value);
const say = (id, text) => ($(id).textContent = text);
const click = (id, fn) => ($(id).onclick = fn);
const sizeText = (size) => size.map((v) => v.toLocaleString("ko-KR")).join(" × ") + " px";
const mm = (v) => Number(v.toFixed(1)).toLocaleString("ko-KR");
const bytes = (n) =>
  n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(1) + " MB";
const save = (url, name) => {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
};
const countLimit = 60;
const formatMap = { png: "PNG", tif: "TIFF", pdf: "PDF", json: "출력 기록" };
const presetInfo = {
  clean: "선과 질감을 추가하지 않고 전체 좌표를 기준으로 크기만 바꿉니다.",
  detail: "선명도를 조절하고 창틀과 지붕선 주변의 과도한 테두리를 억제합니다.",
  learn: "원본의 반복 무늬로 복원 방법을 학습하고, 별도 표본에서 오차가 줄어든 경우에만 적용합니다.",
};
let cards = [],
  current = null,
  printing = false,
  plan = null,
  example = false;
let active = null,
  debounce,
  revision = 0,
  pending = null,
  dropFile = null,
  sheetUrl = "",
  proofURLs = [],
  downloadURLs = [];
const adjust = [];
let bench;
function settings() {
  return Object.fromEntries(
    ["paper", "orientation", "mode", "ppi", "edge", "width", "height", "long", "pdf", "tiff"].map((id) => {
      const e = $(id);
      return [
        id,
        e.type === "checkbox"
          ? e.checked
          : id === "edge" || e.type === "number"
            ? Number(e.value)
            : e.value,
      ];
    }),
  );
}
async function notice(text, confirm = false, title = "안내") {
  const el = $("notice");
  say("noticeLabel", title);
  say("noticeText", text);
  show("accept", confirm);
  say("dismiss", confirm ? "취소" : "닫기");
  el.returnValue = "";
  el.showModal();
  return await new Promise((resolve) =>
    el.addEventListener("close", () => resolve(el.returnValue === "yes"), { once: true }),
  );
}
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
click("accept", () => $("notice").close("yes"));
const handle = (err) => {
  if (err?.name !== "AbortError") notice(err.message || String(err), false, "작업을 확인하세요");
};
function processing(message) {
  say("doing", message);
  say("phase", "이미지는 이 기기에서만 처리합니다.");
  $("bar").removeAttribute("value");
  if (!$("progress").open) $("progress").showModal();
}
function job(task, update = () => {}) {
  const worker = new Worker(new URL("./worker.mjs", import.meta.url), { type: "module" });
  let reject;
  const promise = new Promise((ok, no) => {
    reject = no;
    worker.onerror = (e) => {
      e.preventDefault();
      no(Error("처리 도중 오류가 났습니다. 최신 브라우저에서 타일 크기나 출력 해상도를 낮춰 보세요."));
    };
    worker.onmessage = ({ data }) => {
      if (data.progress) return update(data.progress);
      data.error ? no(Error(data.error)) : ok(data.result);
    };
    worker.postMessage(task);
  }).finally(() => worker.terminate());
  return {
    promise,
    cancel() {
      worker.terminate();
      reject(new DOMException("중단", "AbortError"));
    },
  };
}
function cancelEdits() {
  clearTimeout(debounce);
  revision++;
  pending?.cancel();
  pending = null;
}
async function task(data) {
  const runner = job(data, (info) => {
    const pct = Math.floor(info.fraction * 100);
    $("bar").value = info.fraction;
    say(
      "phase",
      info.phase === "prepare"
        ? "원본 해상도에서 보정값을 계산하고 있습니다."
        : info.phase === "sample"
          ? "타일 " + info.tile + " / " + info.total + " · " + pct + "%"
          : "출력 파일을 조립하고 있습니다. " + pct + "%",
    );
  });
  active = runner;
  try {
    return await runner.promise;
  } finally {
    if (active === runner) active = null;
  }
}
click("stop", () => {
  bench?.cancel();
  active?.cancel();
});
$("progress").oncancel = (e) => {
  e.preventDefault();
  bench?.cancel();
  active?.cancel();
};
function frame(id, wrapper, w, h, pad) {
  const area = $(wrapper);
  const scale = Math.min((area.clientWidth - pad * 2) / w, (area.clientHeight - pad * 2) / h);
  const e = $(id);
  e.style.width = Math.max(1, w * scale) + "px";
  e.style.height = Math.max(1, h * scale) + "px";
}
function divisions(id, xs, ys) {
  const box = $(id);
  box.replaceChildren();
  for (const [points, vertical] of [
    [xs, true],
    [ys, false],
  ])
    for (const point of points.slice(1, -1)) {
      const line = document.createElement("div");
      line.className = "divider";
      const at = (100 * point) / points.at(-1) + "%";
      if (vertical) {
        line.style.left = at;
        line.style.width = "1px";
      } else {
        line.style.top = at;
        line.style.height = "1px";
      }
      box.append(line);
    }
}
function display() {
  if (!current) return;
  const p = printing ? plan : null;
  const [w, h] = p?.page ?? current.size;
  frame("page", "drop", w, h, printing ? 22 : 9);
  const pos = p?.margin ?? [0, 0];
  $("subject").style.inset = (pos[1] / h) * 100 + "% " + (pos[0] / w) * 100 + "%";
  if (p && $("grid").checked) divisions("gridLines", p.xs, p.ys);
  else $("gridLines").replaceChildren();
  const compare = !printing && $("compare").checked;
  show("original", compare);
  show("line", compare);
  show("compareBar", compare);
  say(
    "status",
    printing
      ? plan
        ? "원하는 위치를 눌러 확대 결과를 확인하세요."
        : "출력 규격을 확인하세요."
      : (example ? "예시 이미지 · " : "") +
          sizeText(current.preview) +
          " · " +
          bytes(current.thumb.size) +
          " 미리보기",
  );
}
function changed() {
  for (const id of ["use", "clear", "reset", "jpg", "addLooks", "sliders", "compare", "master"])
    $(id).disabled = !current;
  if (current?.dirty) $("jpg").disabled = true;
  const s = settings();
  show("byPixels", s.paper === "pixels");
  show("custom", s.paper === "custom");
  show("orient", !["custom", "pixels"].includes(s.paper));
  say("method", presetInfo[s.mode]);
  say("weight", "");
  plan = null;
  let warning = "";
  if (current) {
    try {
      plan = layout(current.size, s);
      say("pixels", sizeText(plan.pixels));
      say("tiles", plan.cols + "열 × " + plan.rows + "행 · " + plan.count + "장");
      say("sourcePpi", plan.originalPpi.toFixed(1) + " ppi · " + Number(plan.scale.toFixed(2)) + "배");
      say("imageMm", plan.image.map(mm).join(" × ") + " mm");
      const [a, b] = plan.margin;
      say(
        "margin",
        a > 0.05 ? "좌우 각 " + mm(a) + " mm" : b > 0.05 ? "위아래 각 " + mm(b) + " mm" : "없음",
      );
      say("weight", "(" + bytes(plan.pixels[0] * plan.pixels[1] * 3) + ")");
      warning = plan.warnings.join(" ");
    } catch (e) {
      warning = e.message;
    }
  }
  say("warning", warning);
  show("warning", !!warning);
  show("summary", !!plan);
  $("run").disabled = $("zoom").disabled = $("inspect").disabled = !plan;
  say(
    "formats",
    ["PNG", ...(s.pdf ? ["PDF"] : []), ...(s.tiff ? ["TIFF"] : [])].join(" · ") + "  /  8비트 sRGB",
  );
  display();
  bench?.entry();
}
function tab() {
  printing = location.hash === "#print";
  document.body.classList.toggle("printing", printing);
  const id = printing ? "printTab" : "editTab";
  for (const t of ["printTab", "editTab"]) {
    if (id === t) $(t).setAttribute("aria-current", "page");
    else $(t).removeAttribute("aria-current");
  }
  say("heading", printing ? "아키리터치 · 업스케일" : "아키리터치");
  say(
    "guideLine",
    printing
      ? "선택한 컷에서 원하는 영역만 AI로 보강하고 한 장으로 출력합니다."
      : "건축 원본을 기준으로 레퍼런스의 빛과 분위기를 입힙니다.",
  );
  changed();
  bench?.refresh();
}
function gallery() {
  const row = $("thumbs");
  row.replaceChildren();
  say("count", cards.length);
  if (!cards.length) {
    const text = document.createElement("p");
    text.textContent = "여러 이미지를 한 번에 열어 비교할 수 있어요.";
    row.append(text);
  }
  cards.forEach((item, k) => {
    const button = document.createElement("button"),
      photo = new Image(),
      label = document.createElement("span");
    item.node = button;
    photo.src = item.url;
    photo.alt = "";
    button.title = item.file.name + " · " + item.name + " · " + sizeText(item.size);
    label.textContent = item.name;
    button.dataset.index = k;
    button.setAttribute("aria-pressed", current === item);
    button.append(photo, label);
    row.append(button);
    button.onclick = () => choose(item);
  });
}
function drawAdjust() {
  if (!current) return;
  adjust.forEach(([slider, out], i) => {
    const v = current.values[i];
    slider.value = v;
    out.textContent = (v > 0 ? "+" : "") + v;
  });
}
function choose(entry) {
  cancelEdits();
  current = entry;
  show("empty", !entry);
  show("page", !!entry);
  if (!entry) {
    for (const id of ["original", "selected"]) $(id).removeAttribute("src");
    say("fileName", "원본을 선택하세요");
    say("sourceInfo", "");
    say("status", "파일은 이 기기에서 처리됩니다.");
    show("compareBar", false);
    $("compare").checked = false;
    adjust.forEach(([input, out]) => {
      input.value = 0;
      out.textContent = "0";
    });
  } else {
    $("selected").src = entry.url;
    $("original").src = entry.original;
    say("fileName", entry.name);
    say("sourceInfo", sizeText(entry.size));
    cards.forEach((x) => x.node.setAttribute("aria-pressed", x === entry));
    const gallery = $("thumbs"),
      node = entry.node;
    if (
      node.offsetLeft - gallery.offsetLeft < gallery.scrollLeft ||
      node.offsetLeft - gallery.offsetLeft + node.offsetWidth > gallery.scrollLeft + gallery.clientWidth
    )
      gallery.scrollLeft =
        node.offsetLeft - gallery.offsetLeft - (gallery.clientWidth - node.offsetWidth) / 2;
    drawAdjust();
    if (entry.dirty) applyValues();
  }
  changed();
}
function addEntries(list, file, isSheet, multiple) {
  let original = null;
  return list.map((r, i) => {
    const url = URL.createObjectURL(r.thumb);
    if (!i || isSheet) original = url;
    const title = isSheet ? "시안 " + (i + 1) : multiple ? file.name.replace(/\.[^.]*$/, "") : r.name;
    return {
      ...r,
      whole: !isSheet && r.rect[0] === 0 && r.rect[1] === 0 && !r.part,
      file,
      name: title,
      original,
      url,
      defaultValues: [...r.values],
      initialUrl: url,
      initialThumb: r.thumb,
    };
  });
}
function discard() {
  cancelEdits();
  for (const card of cards) {
    URL.revokeObjectURL(card.url);
    URL.revokeObjectURL(card.initialUrl);
  }
  cards = [];
  current = null;
  example = false;
  gallery();
  choose(null);
}
async function load(
  files,
  { sheet = null, amount = 0, rect = null, demo = false, replaceGallery = false } = {},
) {
  if (!files.length || active) return;
  const isSheet = !!sheet,
    multi = files.length > 1;
  const total = isSheet ? sheet.cols * sheet.rows : multi ? files.length : amount || 1;
  const replace = replaceGallery || (example && !demo);
  if (total + (replace ? 0 : cards.length) > countLimit)
    return notice("시안은 한 번에 최대 60개까지 비교할 수 있어요. 필요한 파일을 저장한 뒤 비우세요.");
  if (files.reduce((n, f) => n + f.size, 0) > 256 * 1024 ** 2)
    return notice("한 번에 넣는 원본의 총 용량을 256 MiB 이하로 줄여 주세요.");
  cancelEdits();
  processing(isSheet ? "시안표를 나누고 있습니다" : "시안을 준비하고 있습니다");
  const collection = [];
  try {
    for (const [i, file] of files.entries()) {
      say(
        "phase",
        multi ? "이미지 " + (i + 1) + " / " + files.length : "원본은 보존하고 표시용 사본만 만듭니다.",
      );
      const { list } = await task({ op: "draft", file, rect, sheet, amount: multi ? 1 : total });
      collection.push({ list, file });
    }
    const additions = collection.flatMap(({ list, file }) =>
      addEntries(
        list.map((r) => ({ ...r, part: !!rect })),
        file,
        isSheet,
        multi,
      ),
    );
    if (!demo && !rect) bench.clearDemo();
    if (replace) discard();
    example = demo;
    cards.push(...additions);
    gallery();
    choose(additions[!printing && !isSheet && !multi && additions.length > 1 ? 1 : 0]);
  } catch (e) {
    handle(e);
  } finally {
    $("progress").close();
    if (current?.dirty) applyValues();
  }
}
function applyValues() {
  cancelEdits();
  const target = current,
    seq = revision;
  if (!target) return;
  target.values = adjust.map(([e]) => Number(e.value));
  drawAdjust();
  const same = target.values.every((v, i) => v === target.defaultValues[i]);
  function replace(url, thumb) {
    if (target.url !== target.initialUrl) URL.revokeObjectURL(target.url);
    target.url = url;
    target.thumb = thumb;
    bench?.entry();
    target.node.firstChild.src = url;
    target.node.lastChild.textContent = target.name + (same ? "" : " · 조정");
    target.dirty = false;
    $("selected").src = url;
    display();
  }
  if (same) {
    replace(target.initialUrl, target.initialThumb);
    $("jpg").disabled = false;
    return;
  }
  target.dirty = true;
  $("jpg").disabled = true;
  debounce = setTimeout(async () => {
    const values = [...target.values];
    const jobRef = job({ op: "draft", file: target.file, rect: target.rect, values });
    pending = jobRef;
    try {
      const {
        list: [r],
      } = await jobRef.promise;
      if (revision === seq && target === current) replace(URL.createObjectURL(r.thumb), r.thumb);
    } catch (e) {
      if (e.name !== "AbortError" && target === current) {
        target.values = [...target.defaultValues];
        drawAdjust();
        replace(target.initialUrl, target.initialThumb);
        handle(e);
      }
    } finally {
      if (pending === jobRef) {
        pending = null;
        $("jpg").disabled = false;
      }
    }
  }, 150);
}
function setupSliders() {
  controls.forEach(([name, min, max]) => {
    const label = document.createElement("label"),
      row = document.createElement("span"),
      slider = document.createElement("input"),
      out = document.createElement("output");
    slider.type = "range";
    slider.min = min;
    slider.max = max;
    slider.value = 0;
    slider.setAttribute("aria-label", name);
    row.className = "row";
    row.append(name, out);
    out.textContent = 0;
    label.append(row, slider);
    $("sliders").append(label);
    adjust.push([slider, out]);
    slider.oninput = applyValues;
  });
}
function splitBar(slider, left, id) {
  const update = () => {
    const n = Number($(slider).value);
    $(left).style.clipPath = "inset(0 " + (100 - n) + "% 0 0)";
    $(id).style.left = n + "%";
  };
  $(slider).oninput = update;
  update();
}
function sheetSettings() {
  const cols = Number($("cols").value),
    rows = Number($("rows").value),
    inset = Number($("inset").value);
  check(
    [cols, rows].every((n) => Number.isInteger(n) && n > 0 && n <= 12) &&
      cols * rows >= 2 &&
      cols * rows <= 36 &&
      inset >= 0 &&
      inset <= 10,
    "시안 2~36개, 여백 0~10%로 맞춰 주세요.",
  );
  return { cols, rows, inset };
}
function drawSheet() {
  const photo = $("sheetPhoto");
  try {
    const { cols, rows, inset } = sheetSettings();
    const w = photo.naturalWidth,
      h = photo.naturalHeight;
    const wrap = $("sheetArt").parentElement;
    const s = Math.min((wrap.clientWidth - 14) / w, (wrap.clientHeight - 14) / h);
    $("sheetArt").style.width = w * s + "px";
    $("sheetArt").style.height = h * s + "px";
    divisions("sheetLines", cuts(w, cols), cuts(h, rows));
    if (inset) {
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const cell = document.createElement("div");
          Object.assign(cell.style, {
            position: "absolute",
            left: (i * 100 + inset) / cols + "%",
            top: (j * 100 + inset) / rows + "%",
            width: (100 - 2 * inset) / cols + "%",
            height: (100 - 2 * inset) / rows + "%",
            outline: "1px dashed #fbd366",
          });
          $("sheetLines").append(cell);
        }
    }
    say("sliceInfo", cols * rows + "안 · 안쪽 여백은 각 조각에서 덜어낼 테두리입니다.");
    $("separate").disabled = false;
  } catch (e) {
    say("sliceInfo", e.message);
    $("separate").disabled = true;
  }
}
async function openSheet(file) {
  if (!file) return;
  try {
    check(
      ["image/png", "image/jpeg", "image/webp"].includes(file.type) && file.size <= 64 * 1024 ** 2,
      "64 MiB 이하의 PNG, JPG, WebP 시안표를 선택하세요.",
    );
    sheetUrl = URL.createObjectURL(file);
    dropFile = file;
    $("sheetPhoto").src = sheetUrl;
    await $("sheetPhoto").decode();
    $("splitter").showModal();
    drawSheet();
  } catch (e) {
    URL.revokeObjectURL(sheetUrl);
    handle(e);
  }
}
function explain(report) {
  if (!report) return "";
  return report.accepted
    ? "반복 무늬 " +
        report.accepted +
        "개 유형을 적용했습니다. 축소 검증 표본 " +
        report.validation.toLocaleString("ko-KR") +
        "점에서 밝기 제곱오차가 " +
        (report.gain * 100).toFixed(1) +
        "% 감소했습니다. 실제 출력의 정확도와는 차이가 있습니다."
    : "검증에서 개선된 유형이 없어 학습 보정을 제외했습니다.";
}
function dataFor(op) {
  return {
    op,
    settings: settings(),
    file: current.file,
    rect: current.rect,
    values: current.values,
    patches: bench?.patches() || [],
    generation: current.receipt,
  };
}
let masterFile = null,
  masterURL = "";
async function selectedMaster() {
  if (!current || !current.file || active) return;
  processing("선택한 컷의 원본 픽셀을 준비하고 있습니다");
  try {
    const { file } = await task(dataFor("master"));
    masterFile = new File([file], "ArchRetouch-selected.png", { type: "image/png" });
    masterURL = URL.createObjectURL(masterFile);
    $("masterView").src = masterURL;
    say("masterInfo", current.name + " · " + sizeText(current.size) + " · " + bytes(file.size));
    $("detailDialog").showModal();
  } catch (e) {
    handle(e);
  } finally {
    $("progress").close();
  }
}
async function receive(response, source, title) {
  const { file, sheet, sha256, inputs, evidence, kind } = response;
  const { list } = await job({ op: "draft", file, sheet, amount: 1 }).promise;
  const results = addEntries(list, file, !!sheet, false);
  const drift =
    source &&
    Math.abs(results[0].size[0] / results[0].size[1] / (source.size[0] / source.size[1]) - 1) > 0.012;
  for (const [i, item] of results.entries()) {
    item.name = title + (results.length > 1 ? " " + (i + 1) : "");
    if (source) item.original = source.initialUrl;
    item.receipt = { kind, sheet, sha256, inputs, evidence, drift: !!drift, usage: response.usage };
  }
  if (!source && example) discard();
  example = false;
  cards.push(...results);
  gallery();
  choose(results[0]);
}
function saveBlob(file) {
  const url = URL.createObjectURL(file);
  save(url, file.name);
  setTimeout(() => URL.revokeObjectURL(url), 25000);
}
async function zoom(point) {
  if (!current || !plan || active) return;
  processing("출력 픽셀을 대조하고 있습니다");
  try {
    const result = await task({ ...dataFor("proof"), point });
    proofURLs.forEach((u) => URL.revokeObjectURL(u));
    proofURLs = [];
    for (const [key, id] of [
      ["before", "proofBefore"],
      ["after", "proofAfter"],
    ]) {
      const url = URL.createObjectURL(result[key]);
      proofURLs.push(url);
      $(id).src = url;
    }
    const [x, y, r, b] = result.box;
    $("proof").dataset.box = JSON.stringify(result.box);
    const ai = bench.patches().some((p) => p.report.accepted && !p.omit);
    say("proofTitle", ai ? "AI 보강 전후 · 100%" : "100% 부분 교정");
    $("proofMix").value = 50;
    $("proofMix").oninput();
    say(
      "proofText",
      "왼쪽 위 좌표 (" + x + ", " + y + ") · " + sizeText([r - x, b - y]) + ". " + explain(result.report),
    );
    await Promise.all([$("proofBefore").decode(), $("proofAfter").decode()]);
    $("progress").close();
    $("proof").showModal();
    const wrap = $("patch").parentElement;
    wrap.scrollLeft = (wrap.scrollWidth - wrap.clientWidth) / 2;
  } catch (e) {
    handle(e);
  } finally {
    $("progress").close();
  }
}
async function startPrint() {
  if (!current || !plan || active) return;
  const target = current,
    info = plan;
  const mp = (info.pixels[0] * info.pixels[1]) / 1e6;
  if (mp > 80 || (info.tiff && mp > 35)) {
    const ok = await notice(
      sizeText(info.pixels) +
        " · " +
        info.count +
        "개 타일을 순서대로 처리합니다.\n\n" +
        (info.tiff ? "TIFF는 약 " + bytes(mp * 3e6) + "입니다. " : "") +
        "PNG와 PDF는 압축률에 따라 용량이 달라집니다. 메모리가 부족하면 해상도를 낮춰 주세요.",
      true,
      "대형 출력 확인",
    );
    if (!ok || current !== target || plan !== info) return;
  }
  processing("인쇄 파일을 만들고 있습니다");
  try {
    const result = await task(dataFor("print"));
    for (const url of downloadURLs) URL.revokeObjectURL(url);
    downloadURLs = [];
    const key =
      "ArchRetouch-" +
      info.pixels.join("x") +
      "-" +
      info.ppi +
      "ppi-" +
      new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    say("fileSummary", target.name + " · " + sizeText(info.pixels) + " · " + info.ppi + " ppi");
    say("modelReport", explain(result.report));
    $("downloads").replaceChildren();
    for (const [k, blob] of Object.entries(result.files)) {
      const a = document.createElement("a"),
        size = document.createElement("small");
      a.download = key + "." + k;
      a.href = URL.createObjectURL(blob);
      downloadURLs.push(a.href);
      size.textContent = bytes(blob.size);
      a.append(formatMap[k] + " 저장", size);
      $("downloads").append(a);
    }
    show("outputs", true);
    $("progress").close();
    $("outputs").scrollIntoView({ block: "nearest", behavior: "smooth" });
    $("downloads").querySelector("a")?.focus({ preventScroll: true });
  } catch (e) {
    handle(e);
  } finally {
    $("progress").close();
  }
}
function setup() {
  setupSliders();
  click("master", selectedMaster);
  click("saveMaster", () => save(masterURL, masterFile.name));
  click("refine", () => {
    $("detailDialog").close();
    $("use").click();
  });
  $("detailDialog").onclose = () => {
    URL.revokeObjectURL(masterURL);
    masterFile = null;
    masterURL = "";
    $("masterView").removeAttribute("src");
  };
  click("guide", () => $("help").showModal());
  click("empty", () => $("images").click());
  click("pick", () => $("images").click());
  click("sheet", () => $("sheetInput").click());
  $("sheetInput").onchange = (e) => {
    openSheet(e.target.files[0]);
    e.target.value = "";
  };
  $("images").onchange = (e) => {
    load([...e.target.files]);
    e.target.value = "";
  };
  click("separate", () => {
    const file = dropFile,
      sheet = sheetSettings();
    $("splitter").close();
    load([file], { sheet });
  });
  $("splitter").onclose = () => {
    URL.revokeObjectURL(sheetUrl);
    dropFile = null;
    $("sheetPhoto").removeAttribute("src");
  };
  for (const id of ["cols", "rows", "inset"]) $(id).oninput = drawSheet;
  click("clear", async () => {
    if (
      !(await notice(
        "현재 시안 목록과 이전 출력의 다운로드 링크를 비울까요? 디스크의 원본과 저장한 파일은 유지됩니다.",
        true,
        "비우기",
      ))
    )
      return;
    discard();
    bench.clear();
    downloadURLs.forEach((u) => URL.revokeObjectURL(u));
    downloadURLs = [];
    show("outputs", false);
    $("downloads").replaceChildren();
  });
  click("use", () => {
    location.hash = "print";
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  click("reset", () => {
    current.values = [...current.defaultValues];
    drawAdjust();
    applyValues();
  });
  click("jpg", () =>
    save(current.url, "ArchRetouch-" + current.name.replace(/[\\/:*?"<>|]/g, "_") + "-preview.jpg"),
  );
  click("addLooks", () => {
    const found = cards.find(
      (c) =>
        c.file === current.file &&
        c.rect.every((n, i) => n === current.rect[i]) &&
        c.name === recipes[1][0],
    );
    const amount = Number($("amount").value);
    if (
      found &&
      cards.filter((c) => c.file === current.file && c.original === found.original).length === amount
    ) {
      choose(found);
      location.hash = "retouch";
      return;
    }
    location.hash = "retouch";
    load([current.file], { rect: current.rect, amount, demo: example });
  });
  $("compare").onchange = display;
  $("grid").onchange = display;
  splitBar("mix", "original", "line");
  splitBar("proofMix", "proofBefore", "proofLine");
  $("amount").onchange = () => {
    if (current) $("addLooks").click();
  };
  for (const id of [
    "paper",
    "ppi",
    "width",
    "height",
    "long",
    "mode",
    "edge",
    "orientation",
    "pdf",
    "tiff",
  ])
    $(id).oninput = changed;
  click("run", startPrint);
  click("zoom", () => zoom(null));
  click("inspect", (e) => {
    const box = $("inspect").getBoundingClientRect();
    zoom(
      e.detail
        ? [
            Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)),
            Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)),
          ]
        : null,
    );
  });
  for (const name of ["dragenter", "dragover", "dragleave", "drop"])
    window.addEventListener(name, (e) => {
      e.preventDefault();
      $("drop").classList.toggle("drag", name === "dragover" || name === "dragenter");
      if (name === "drop" && !document.querySelector("dialog[open]")) load([...e.dataTransfer.files]);
    });
  window.addEventListener("paste", (e) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (files.length && !document.querySelector("dialog[open]")) {
      e.preventDefault();
      load(files);
    }
  });
  window.addEventListener("hashchange", tab);
  new ResizeObserver(() => {
    display();
    if ($("splitter").open) drawSheet();
  }).observe($("drop"));
  window.addEventListener("beforeunload", (e) => {
    if (active || bench?.busy()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  tab();
}
bench = mount({
  get: () => ({ current, plan, printing, count: cards.length, busy: !!active }),
  settings,
  changed,
  run: async (msg) => job(msg).promise,
  receive,
  zoom,
  download: saveBlob,
  handle,
});
setup();

async function start() {
  // The desktop sends only the currently selected result to this exact origin.
  if (window.opener && location.search === "?selected") {
    const recv = (e) => {
      if (
        e.source !== window.opener ||
        e.origin !== location.origin ||
        e.data?.type !== "arch-image" ||
        !(e.data.file instanceof Blob)
      )
        return;
      removeEventListener("message", recv);
      const file = new File([e.data.file], "selected.png", { type: e.data.file.type });
      if (e.data.sheet) {
        $("cols").value = e.data.sheet.cols;
        $("rows").value = e.data.sheet.rows;
        openSheet(file);
      } else load([file]);
    };
    addEventListener("message", recv);
    window.opener.postMessage({ type: "arch-ready" }, location.origin);
    return;
  }
  const sample = "./courtyard.webp";
  if (sample && typeof Worker !== "undefined") {
    try {
      const res = await fetch(sample);
      if (!res.ok) return;
      const blob = await res.blob();
      if (!active && !current && blob.type.startsWith("image/"))
        await load([new File([blob], "예시.jpg", { type: blob.type })], {
          demo: true,
          amount: 1,
        });
      if (example) await bench.demo();
    } catch {
      /* Opening personal images remains available without the example. */
    }
  }
}
const advancedLink = document.querySelector(".prompts");
if (!document.body.dataset.online) {
  advancedLink.onclick = (e) => {
    e.preventDefault();
    const url = new URL("/", location.href);
    url.hash = sessionStorage.getItem("arch-key") || "";
    window.open(url.href, "_blank", "noopener");
  };
} else {
  const dialog = document.createElement("dialog");
  dialog.id = "advancedView";
  document.body.append(dialog);
  const frame = document.createElement("iframe");
  frame.title = "시점과 영역 지정";
  const bar = document.createElement("div");
  bar.className = "row";
  const close = document.createElement("button");
  close.className = "text";
  close.textContent = "작업실로 돌아가기";
  close.onclick = () => dialog.close();
  bar.append("아키리터치 · 고급 설정", close);
  dialog.append(bar, frame);
  advancedLink.onclick = (e) => {
    e.preventDefault();
    if (!frame.hasAttribute("src")) frame.src = advancedLink.href;
    dialog.showModal();
  };
  addEventListener("message", async (e) => {
    if (
      e.origin !== location.origin ||
      e.source !== frame.contentWindow ||
      e.data?.type !== "approved-result" ||
      !(e.data.output?.file instanceof File)
    )
      return;
    if (active || bench.busy() || cards.length + (e.data.output.sheet?.count || 1) > countLimit) return;
    dialog.close();
    try {
      await receive(e.data.output, null, "고급 시안");
      location.hash = "retouch";
    } catch (err) {
      handle(err);
    }
  });
}
start();
