import { locks, regions, sample, compare } from "./reference.mjs";
import { attach, connection, requestImage } from "./engine.mjs";
import { patchTag } from "./detail.mjs";

const $ = (id) => document.getElementById(id);
const label = (id, s) => ($(id).textContent = s);
const show = (id, val) => ($(id).hidden = !val);
const actions = {
  mood: "무드 이식",
  new: "새 장면 생성",
  edit: "원본 리터치",
  tile: "AI 타일 보강",
  brief: "고급 설정",
};
const click = (id, f) => ($(id).onclick = f);
const idle = "원본과 레퍼런스를 고르면 밝기, 명암, 색 분포를 비교합니다.";
const message = (err) =>
  err?.name === "AbortError"
    ? "추가 생성을 중단했습니다. 이미 시작된 작업은 사용량에 포함될 수 있습니다."
    : err.message || "작업 중 오류가 발생했습니다.";
export function mount(ui) {
  let kind = "mood",
    reference = null,
    sequence = 0,
    working = null,
    elapsed = 0,
    refreshing = false;
  let lastSource,
    comparison,
    refVersion = 0,
    editingRef = false;
  const selected = new Set(),
    memo = new WeakMap();
  let picker = null,
    currentIndex = null;
  function guarded(f) {
    return async (...args) => {
      try {
        await f(...args);
      } catch (err) {
        ui.handle(err);
      }
    };
  }
  function setKind(next) {
    kind = next;
    document
      .querySelectorAll("#kinds button")
      .forEach((b) => b.setAttribute("aria-pressed", b.dataset.kind === kind));
    show("moodControls", kind === "mood");
    show("strengthField", kind === "mood");
    show("safeFields", kind !== "new");
    show("ratioField", kind === "new");
    label(
      "promptLabel",
      kind === "new" ? "새로 그릴 건축 장면" : kind === "edit" ? "수정할 위치와 내용" : "추가 요청",
    );
    $("sceneText").placeholder =
      kind === "new"
        ? "용도, 매스, 시점과 원하는 빛을 적어 주세요."
        : kind === "edit"
          ? "예를 들어 왼쪽 석재 벽의 얼룩만 줄여 줘."
          : "예시처럼 흐린 저녁빛과 실내 조명만 적용해 줘.";
    label(
      "generate",
      kind === "mood" ? "무드 이식하기" : kind === "edit" ? "리터치하기" : "새 이미지 생성",
    );
    if (!ui.get().printing)
      label(
        "guideLine",
        kind === "new"
          ? "공간과 시점을 적고 시안을 생성하세요."
          : kind === "mood"
            ? "건축 원본을 기준으로 레퍼런스의 빛과 분위기를 입힙니다."
            : "선택한 시안에서 바꿀 위치와 내용을 지정하세요.",
      );
    updatePromptNote();
  }
  const notes = {
    mood: "원본과 레퍼런스 두 장을 함께 분석합니다.",
    edit: "현재 선택한 컷 한 장만 편집합니다.",
    new: "열려 있는 이미지는 보내지 않습니다.",
  };
  function updatePromptNote() {
    label(
      "engineHint",
      Number($("draftCount").value) > 1
        ? "한 번에 시안표 한 장을 생성합니다. 실제 경계가 맞는지 확인하세요."
        : notes[kind],
    );
  }
  function busyNotice(title, controller) {
    working = controller;
    elapsed = Date.now();
    $("progress").showModal();
    $("bar").removeAttribute("value");
    let description = "입력과 연결 확인 중";
    label("doing", title);
    const draw = () =>
      label("phase", description + " · " + Math.floor((Date.now() - elapsed) / 1000) + "초");
    draw();
    const timer = setInterval(draw, 1000);
    return {
      progress: (s) => {
        description = s;
        draw();
      },
      end() {
        clearInterval(timer);
        working = null;
        $("progress").close();
      },
    };
  }
  async function health(showResult = false) {
    if (refreshing || working) return;
    refreshing = true;
    const state = $("engineState");
    state.disabled = true;
    label("engineState", "Codex 확인 중");
    try {
      const { version } = await connection();
      state.dataset.ready = "yes";
      label("engineState", "이 PC의 Codex 연결됨");
      state.title = "Codex " + version + " · 로그인 다시 확인";
      if (showResult) {
        label("connectionReport", "Codex " + version + "에서 ChatGPT 로그인을 확인했습니다. 이미지 요청은 보내지 않았습니다.");
        $("connectionHelp").showModal();
      }
    } catch (error) {
      state.dataset.ready = "no";
      label("engineState", "Codex 연결 안내");
      state.title = "이 PC의 설치와 로그인 확인";
      label("connectionReport", error?.name === "TypeError"
        ? "로컬 작업실이 닫혔습니다. 실행기를 다시 열어 주세요."
        : error.message);
      if (showResult) $("connectionHelp").showModal();
    } finally {
      state.disabled = false;
      refreshing = false;
    }
  }
  function updateReading() {
    const source = ui.get().current;
    if (!reference || !source) {
      label("refNotes", reference ? "기준이 될 원본을 열어 주세요." : idle);
      comparison = null;
      return;
    }
    const ref = reference,
      mark = ++sequence;
    comparison = null;
    label("refNotes", "원본과 레퍼런스 분석 중");
    if (!memo.has(source.thumb)) memo.set(source.thumb, sample(source.thumb));
    memo
      .get(source.thumb)
      .then((stats) => {
        if (mark !== sequence || ref !== reference || source !== ui.get().current) return;
        comparison = compare(stats, ref.stats);
        label("refNotes", "원본 대비 " + comparison.note);
      })
      .catch(() => {
        if (mark === sequence) label("refNotes", "사진을 다시 확인해 주세요.");
      });
  }
  async function setRef(file, demo = false) {
    if (!file) return;
    const stamp = ++refVersion;
    editingRef = true;
    try {
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
        throw Error("JPG, PNG 또는 WebP 한 장을 넣어 주세요.");
      const stats = await sample(file);
      if (stamp !== refVersion) return;
      if (reference) URL.revokeObjectURL(reference.url);
      reference = { file, stats, url: URL.createObjectURL(file), demo };
      $("refPhoto").src = reference.url;
      label("refLabel", demo ? "예시 레퍼런스 교체" : "레퍼런스 교체");
      show("refPhoto", true);
      show("clearRef", true);
      show("swatches", true);
      $("swatches").replaceChildren(
        ...stats.palette.map((c) => {
          const chip = document.createElement("span");
          chip.style.background = c;
          chip.title = c;
          return chip;
        }),
      );
      updateReading();
    } finally {
      if (stamp === refVersion) editingRef = false;
    }
  }
  function removeRef() {
    ++refVersion;
    editingRef = false;
    if (reference) URL.revokeObjectURL(reference.url);
    reference = null;
    $("refPhoto").removeAttribute("src");
    show("refPhoto", false);
    show("clearRef", false);
    show("swatches", false);
    label("refLabel", "분위기를 가져올 사진 추가");
    updateReading();
  }
  function mark() {
    const { current, plan } = ui.get();
    return current && plan ? patchTag(current, plan) : "";
  }
  function patches() {
    const { current } = ui.get();
    return current?.layers?.tag === mark() ? current.layers.items : [];
  }
  function entry() {
    const { current, plan, printing } = ui.get();
    if (lastSource !== current?.thumb) {
      lastSource = current?.thumb;
      updateReading();
    }
    const record = current?.receipt;
    show("rawResult", !!record);
    if (record) {
      const check =
        record.evidence === "tool_hashes_match"
          ? "첨부 순서 및 내용 확인됨"
          : record.kind === "new" || !record.inputs.length
            ? "신규 장면"
            : "첨부 전달됨 · 도구 입력은 수동 검토";
      label(
        "provenance",
        "GPT 이미지 · " +
          actions[record.kind] +
          " · " +
          check +
          (record.sheet ? " · 시안표 분할 위치 확인 필요" : "") +
          (record.drift ? " · 원본과 비율 차이 확인" : ""),
      );
    } else label("provenance", "탭을 닫기 전에 선택한 원본과 결과물을 저장하세요.");
    if (!printing) return;
    const tag = mark();
    if (!picker || picker.current !== current || picker.tag !== tag) {
      selected.clear();
      currentIndex = null;
      picker = { current, tag };
    }
    const list = patches();
    const box = $("tileChooser");
    box.replaceChildren();
    if (!plan || !current) {
      $("detail").disabled = true;
      $("tileAll").disabled = true;
      return;
    }
    $("tileAll").disabled = false;
    box.style.gridTemplateColumns = "repeat(" + plan.cols + ", minmax(0, 1fr))";
    box.style.setProperty("--columns", plan.cols);
    box.style.aspectRatio = plan.pixels.join(" / ");
    box.style.backgroundImage = "url(" + current.url + ")";
    for (let index = 0; index < plan.count; index++) {
      const row = Math.floor(index / plan.cols) + 1,
        col = (index % plan.cols) + 1;
      const item = document.createElement("button");
      const patch = list.find((p) => p.index === index);
      item.dataset.index = index;
      item.setAttribute("aria-pressed", selected.has(index));
      if (patch) item.dataset.done = patch.omit || !patch.report.accepted ? "skip" : "yes";
      const title = row + "행 " + col + "열";
      item.textContent = patch ? (item.dataset.done === "yes" ? "✓" : "–") : index + 1;
      item.title = title + (patch ? patch.report.reason || " · 보강 완료" : "");
      item.setAttribute("aria-label", item.title);
      item.onclick = () => {
        selected.has(index) ? selected.delete(index) : selected.add(index);
        currentIndex = index;
        entry();
      };
      box.append(item);
    }
    const included = list.filter((p) => p.report.accepted && !p.omit);
    label(
      "tileGuide",
      plan.cols + "열 × " + plan.rows + "행 · 보강할 부분을 고르세요. 선택한 타일당 1회 생성합니다.",
    );
    label("detail", selected.size ? "선택한 " + selected.size + "개 타일 보강" : "보강할 타일 선택");
    $("detail").disabled = selected.size === 0;
    $("reviewTile").disabled = !included.length;
    $("patches").replaceChildren(
      ...list.map((p) => {
        const row = document.createElement("div"),
          name = document.createElement("span"),
          button = document.createElement("button");
        name.textContent =
          "#" +
          (p.index + 1) +
          " · " +
          (p.report.reason || "보강 후보 " + p.report.changed.toLocaleString("ko-KR") + " px");
        button.className = "text";
        button.textContent = p.omit ? "복원" : "제외";
        button.hidden = !p.report.accepted;
        button.onclick = () => {
          p.omit = !p.omit;
          entry();
        };
        row.append(name, button);
        return row;
      }),
    );
    label(
      "detailSummary",
      list.length
        ? "보강 " + included.length + "개 적용 · " + (list.length - included.length) + "개 제외"
        : current.layers?.items.length
          ? "규격이나 보정값이 달라 이전 보강은 적용하지 않습니다."
          : "선택하지 않은 영역은 기본 확대 방식으로 처리합니다.",
    );
    label("run", included.length ? "AI 보강 " + included.length + "개 합쳐 저장" : "최종 파일 만들기");
    const count = plan.cols * plan.rows;
    if (count > 120) box.classList.add("dense");
    else box.classList.remove("dense");
  }
  function approve(action, scope, requests, images, details) {
    const dialog = $("approval");
    dialog.returnValue = "";
    label("acceptTitle", actions[action] + " 확인");
    label("scopeInfo", scope);
    label("requestInfo", details);
    show("requireLocks", action !== "new");
    $("lockGeometry").checked = false;
    $("startAI").disabled = action !== "new";
    $("lockGeometry").onchange = () => ($("startAI").disabled = !$("lockGeometry").checked);
    $("inputsView").replaceChildren(
      ...images.map(([url, caption]) => {
        const fig = document.createElement("figure"),
          img = new Image(),
          name = document.createElement("figcaption");
        img.src = url;
        name.textContent = caption;
        fig.append(img, name);
        return fig;
      }),
    );
    label(
      "costInfo",
      "이 PC에서 로그인한 Codex로 선택한 자료를 보냅니다. 시작된 작업은 취소해도 본인 계정의 사용량에 반영될 수 있습니다.",
    );
    label("startAI", "GPT 이미지 " + requests + "회 실행");
    $("startAI").onclick = () => {
      if (action === "new" || $("lockGeometry").checked) dialog.close("allow");
    };
    dialog.showModal();
    return new Promise((resolve) =>
      dialog.addEventListener("close", () => resolve(dialog.returnValue === "allow"), { once: true }),
    );
  }
  async function original(current) {
    const [x, y, r, b] = current.rect;
    if (
      x === 0 &&
      y === 0 &&
      current.whole &&
      current.values.every((v) => v === 0) &&
      current.file.size <= 25 * 1024 ** 2
    )
      return current.file;
    const result = await ui.run({
      op: "master",
      rect: [x, y, r, b],
      file: current.file,
      values: current.values,
    });
    return result.file;
  }
  async function generate() {
    const { current, busy, count } = ui.get(),
      ref = reference,
      action = kind;
    if (working || busy) return;
    const prompt = $("sceneText").value.trim(),
      protect = $("safeText").value.trim(),
      amount = Number($("draftCount").value);
    const enabled = [...$("channels").querySelectorAll("input:checked")].map((x) => x.value);
    if (action !== "new" && !current) throw Error("건축 원본부터 열어 주세요.");
    if (current?.dirty && action !== "new") throw Error("보정이 반영된 뒤 실행해 주세요.");
    if (action === "mood" && (!ref || editingRef))
      throw Error("분위기를 가져올 레퍼런스 한 장을 넣어 주세요.");
    if (action === "mood" && (!comparison || !enabled.length))
      throw Error("레퍼런스 분석과 가져올 요소를 확인하세요.");
    if (!prompt && action !== "mood")
      throw Error(
        action === "new" ? "새로 그릴 장면과 시점을 적어 주세요." : "수정할 위치와 내용을 적어 주세요.",
      );
    if (amount + count > 60) throw Error("결과를 저장한 뒤 시안 목록에 공간을 확보하세요.");
    const frames = action === "new" ? [] : [[current.url, "건축 원본"]];
    if (action === "mood") frames.push([ref.url, "무드 참고"]);
    const job = {
      kind: action,
      prompt,
      protected: protect,
      channels: enabled,
      analysis: action === "mood" ? comparison.description : "",
      locks: action === "new" ? [] : locks,
      ratio: $("aspect").value,
      strength: $("intensity").value,
      count: amount,
    };
    const summary =
      action === "mood"
        ? enabled.map((c) => regions[c]).join(" · ")
        : action === "edit"
          ? "요청한 부분만 변경"
          : "화면 비율 " + job.ratio;
    if (
      !(await approve(
        action,
        summary + (amount > 1 ? " · " + amount + "안 시안표 1장" : " · 단일 컷 1장"),
        1,
        frames,
        [prompt, action !== "new" && protect ? "보호 영역 · " + protect : ""].filter(Boolean).join("\n"),
      ))
    )
      return;
    if (action !== kind || current !== ui.get().current || ref !== reference)
      throw Error("선택이 바뀌었습니다. 다시 확인하세요.");
    const controller = new AbortController(),
      progress = busyNotice(actions[action], controller);
    try {
      const images = [];
      if (action !== "new") images.push(await attach(await original(current), "original"));
      if (action === "mood") images.push(await attach(ref.file, "mood"));
      if (images.length === 2 && images[0].sha256 === images[1].sha256)
        throw Error("원본과 다른 레퍼런스를 선택하세요.");
      if (controller.signal.aborted) throw new DOMException("cancel", "AbortError");
      const response = await requestImage(
        { ...job, approved: true, images },
        progress.progress,
        controller.signal,
      );
      if (controller.signal.aborted) throw new DOMException("cancel", "AbortError");
      await ui.receive(response, action === "new" ? null : current, actions[action]);
      label("engineHint", "생성 완료 · 선택한 컷을 그대로 업스케일할 수 있습니다.");
    } finally {
      progress.end();
    }
  }
  function review() {
    const list = patches().filter((p) => p.report.accepted && !p.omit);
    const patch = list.find((p) => p.index === currentIndex) || list.at(-1);
    if (!patch) return;
    const [l, t, r, b] = patch.core;
    const [w, h] = ui.get().plan.pixels;
    ui.zoom([(l + r) / 2 / w, (t + b) / 2 / h]);
  }
  async function enhance() {
    const { current, plan, busy } = ui.get();
    if (!current || !plan || !selected.size || working || busy) return;
    const indexes = [...selected].sort((a, b) => a - b),
      tag = mark();
    if (indexes.length > 48) throw Error("한 묶음은 48장까지 가능합니다. 원하는 영역부터 나눠 선택하세요.");
    const changes = $("tileText").value.trim(),
      list = patches().slice();
    const already = indexes.filter((i) => list.some((p) => p.index === i)).length;
    if (
      !(await approve(
        "tile",
        plan.pixels.join(" × ") + " px · " + plan.count + "개 중 " + indexes.length + "개 선택",
        indexes.length,
        [[current.url, "선택한 컷과 보강할 영역"]],
        "타일 " +
          indexes.map((i) => i + 1).join(", ") +
          (already ? " · 이전 결과 " + already + "개 재생성" : "") +
          "\n영역과 축소 전경을 함께 보내고 위치가 맞는 질감만 반영합니다." +
          (changes ? "\n" + changes : ""),
      ))
    )
      return;
    if (current !== ui.get().current || tag !== mark()) throw Error("출력 조건이 바뀌었습니다.");
    const controller = new AbortController(),
      progress = busyNotice("타일 디테일 보강", controller),
      signal = controller.signal;
    try {
      let context;
      for (let k = 0; k < indexes.length; k++) {
        if (signal.aborted) throw new DOMException("cancel", "AbortError");
        const index = indexes[k];
        label("doing", "타일 " + (index + 1) + " 보강 · " + (k + 1) + " / " + indexes.length);
        progress.progress("주변을 포함해 영역을 준비하고 있습니다");
        const spec = {
          file: current.file,
          rect: current.rect,
          values: current.values,
          settings: ui.settings(),
          index,
        };
        const input = await ui.run({ ...spec, op: "tileInput" });
        if (!context) context = await attach(input.context, "context");
        const frame = await attach(input.file, "tile");
        const answer = await requestImage(
          {
            kind: "tile",
            locks,
            count: 1,
            prompt: changes,
            panel: input.panel,
            approved: true,
            images: [frame, context],
          },
          progress.progress,
          signal,
        );
        if (signal.aborted) throw new DOMException("cancel", "AbortError");
        progress.progress("원본과 윤곽을 맞추고 질감을 확인합니다");
        const patch = await ui.run({
          ...spec,
          op: "tileResult",
          candidate: answer.file,
          hash: answer.sha256,
          evidence: answer.evidence,
        });
        patch.usage = answer.usage;
        if (current !== ui.get().current || tag !== mark() || signal.aborted)
          throw Error("영역이 바뀌어 중지했습니다.");
        const old = list.findIndex((p) => p.index === index);
        if (old >= 0) list.splice(old, 1);
        list.push(patch);
        current.layers = { tag, items: list };
        currentIndex = index;
        selected.delete(index);
        entry();
        if (!patch.report.accepted)
          throw Error(
            "타일 " +
              (index + 1) +
              " · " +
              patch.report.reason +
              ". 이후 타일 생성은 멈췄습니다. 다른 영역을 확인하세요.",
          );
      }
    } finally {
      progress.end();
    }
    review();
  }
  function setup() {
    const chips = $("channels");
    for (const [key, text] of Object.entries(regions)) {
      const input = document.createElement("input"),
        el = document.createElement("label");
      input.type = "checkbox";
      input.value = key;
      input.checked = ["light", "air", "palette", "finish"].includes(key);
      el.append(input, text);
      chips.append(el);
    }
    document.querySelectorAll("#kinds button").forEach((b) => (b.onclick = () => setKind(b.dataset.kind)));
    const btn = $("pickRef");
    click("pickRef", () => $("reference").click());
    $("reference").onchange = guarded(async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      await setRef(file);
    });
    for (const type of ["dragenter", "dragover", "dragleave", "drop"])
      btn.addEventListener(type, (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.toggle("over", !["drop", "dragleave"].includes(type));
        if (type === "drop") guarded(setRef)(e.dataTransfer.files[0]);
      });
    click("clearRef", removeRef);
    click("engineState", () => health(true));
    click("probeAgain", () => {
      $("connectionHelp").close();
      health(true);
    });
    click("generate", guarded(generate));
    $("draftCount").onchange = updatePromptNote;
    $("tileChooser").addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        selected.clear();
        entry();
      }
    });
    click("detail", guarded(enhance));
    click("reviewTile", review);
    click("tileClear", () => {
      selected.clear();
      entry();
    });
    click("tileAll", () => {
      const plan = ui.get().plan;
      if (!plan) return;
      selected.clear();
      for (let i = 0; i < plan.count; i++) selected.add(i);
      entry();
    });
    click("rawResult", () => {
      const entry = ui.get().current;
      if (entry?.receipt) ui.download(entry.file);
    });
    document.querySelectorAll("#scaleBtns button").forEach(
      (b) =>
        (b.onclick = () => {
          const entry = ui.get().current;
          if (!entry) return;
          $("paper").value = "pixels";
          $("long").value = Math.max(...entry.size) * Number(b.dataset.scale);
          ui.changed();
        }),
    );
    click("backEdit", () => (location.hash = "retouch"));
    setKind(kind);
    health();
  }
  setup();
  return {
    entry,
    patches,
    refresh: () => setKind(kind),
    cancel: () => working?.abort(),
    busy: () => !!working,
    clear: () => {
      removeRef();
      $("sceneText").value = "";
      $("safeText").value = "";
      $("tileText").value = "";
    },
    clearDemo: () => {
      if (reference?.demo || refVersion === 0) removeRef();
    },
    demo: async () => {
      if (refVersion !== 0) return;
      const blob = await (await fetch("./twilight.webp")).blob();
      if (!refVersion && blob.type.startsWith("image/"))
        await setRef(new File([blob], "twilight.webp", { type: blob.type }), true);
    },
    error: message,
  };
}
