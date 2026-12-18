#!/usr/bin/env python3
"""Compile a text concept or an explicitly approved edit into reviewable architectural prompts."""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass
from fractions import Fraction
from pathlib import Path

if __package__:
    from . import architecture as a
    from . import validate_prompt as v
else:
    import architecture as a
    import validate_prompt as v

norm = v.contract.norm
MAX_VIEWS = 32
MAX_IMAGES = 5
DEFAULT_TARGET = "chatgpt-image"
LOCKS = {
    "form": ("형태", "건물과 대지의 매스·배치·높이·층수·지붕선을 원본과 동일하게 둔다."),
    "openings": ("개구부", "문과 창의 수, 위치, 크기, 프레임과 분할을 유지한다."),
    "facade": ("입면", "기둥·난간·발코니·루버의 형태와 마감 구획, 줄눈의 위치를 고정한다."),
    "viewpoint": ("시점", "시점과 보이는 면, 투영 방식, 화각, 수직선과 소실점을 고정한다."),
}
INTERIOR = {
    "form": "벽·바닥·천장의 경계와 단차, 기둥·계단·가구의 형태와 배치를 유지한다.",
    "facade": "마감 구획, 줄눈, 붙박이 가구와 등기구의 위치 및 형태를 고정한다.",
}
ROLES = {
    "material": "재료의 결·색·광택",
    "lighting": "빛의 방향과 명암",
    "marking": "선택 영역의 경계",
    "geometry-reference": "지정된 기존 형상",
    "storyboard": "지정된 공간 관계",
}


class BriefError(ValueError):
    """The brief is not ready. There is no executable partial prompt."""


@dataclass(frozen=True)
class ShotResult:
    name: str
    scene: str
    look: str
    scale: str
    body: str
    checks: list
    images: list
    ratio: str | None
    manifest: dict | None

    def preview(self):
        return {
            "name": self.name,
            "scene": self.scene,
            "look": self.look,
            "scale": self.scale,
            "body": self.body,
            "checks": self.checks,
            "images": self.images,
            "ratio": self.ratio,
        }


@dataclass(frozen=True)
class Compilation:
    mode: str
    targets: list
    shots: list
    manifest: dict | None
    source_sha256: dict | None = None

    def preview(self):
        return {"mode": self.mode, "targets": self.targets, "shots": [s.preview() for s in self.shots]}

    def text(self):
        if len(self.shots) == 1:
            return self.shots[0].body
        return "\n\n".join(f"## {s.name}\n\n{s.body}" for s in self.shots)


def require(ok, message):
    if not ok:
        raise BriefError(message)


def fields(data, allowed, where):
    require(isinstance(data, dict), f"{where} 항목은 JSON 객체로 입력하세요.")
    extra = sorted(set(data) - set(allowed))
    require(not extra, f"{where}에서 알 수 없는 항목을 확인하세요. {', '.join(extra)}")


def phrase(value, what, maximum=1600):
    require(
        isinstance(value, str) and 0 < len(value.strip()) <= maximum,
        f"{what} 문구를 1~{maximum}자로 입력하세요.",
    )
    require(
        not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]", value), f"{what}에 잘못된 문자가 있어요."
    )
    require(not any(p.search(value) for p in v.PLACEHOLDERS), f"{what}에 미완성 표시가 남아 있어요.")
    require(re.search(r"[^\W_]", value), f"{what}에 구체적인 내용을 입력하세요.")
    return value.strip()


def option(value, options, what):
    require(
        isinstance(value, str) and value in options,
        f"{what} 항목을 확인하세요. 사용 가능한 값은 {', '.join(sorted(options))}입니다.",
    )
    return value


def names(values, what):
    require(v.contract.unique_names(values), f"{what} 목록은 비워두거나 중복해서 쓸 수 없어요.")
    return [phrase(x, what, 180) for x in values]


def end(value):
    return value if value.endswith((".", "?", "!", "。", "…")) else value + "."


def filepath(entry, what):
    value = phrase(entry, what, 255)
    require(
        not re.search(r'[/\\:*?"<>|,\n\r]', value)
        and value not in (".", "..")
        and value == value.strip(". ")
        and not re.match(r"^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)", value, re.I),
        f"{what}에는 경로를 뺀 파일명만 쓰세요.",
    )
    return value


def ratio(value):
    require(
        isinstance(value, str) and re.fullmatch(r"[1-9]\d{0,5}:[1-9]\d{0,5}", value),
        "화면비는 16:9처럼 양의 정수 두 개로 입력하세요.",
    )
    return Fraction(*map(int, value.split(":")))


def dimensions(value):
    require(
        isinstance(value, list)
        and len(value) == 2
        and all(type(n) is int and 1 <= n <= 100000 for n in value),
        "픽셀 크기는 양의 정수 두 개로 입력하세요.",
    )
    return Fraction(*value)


def check_ratios(text, target, original=None):
    # A time like 18:30 is not a framing directive.
    ratios = {
        ratio(f"{w}:{h}") for w, h in (v.contract._AR.findall(text) + v.contract._AR_SUFFIX.findall(text))
    }
    common = r"(?<![\d:])(?:1:1|16:9|9:16|4:5|5:4|3:2|2:3|3:4|4:3|21:9|9:21)(?![\d:])"
    ratios.update(
        ratio(m.group())
        for m in re.finditer(common, text)
        if not re.search(r"(?:도면|축척|배율|비중|조명비|scale|key.fill)\s*$", text[: m.start()], re.I)
    )
    if target and target != "original":
        ratios.add(ratio(target))
    elif original:
        ratios.add(dimensions(original))
    require(len(ratios) < 2, "본문과 선택한 화면비가 다릅니다. 한 가지로 맞추세요.")
    if ratios:
        value = next(iter(ratios))
        return f"{value.numerator}:{value.denominator}"
    return None


def attachments(row, *, editing):
    images = []
    if editing:
        require(row.get("base"), "편집 원본이 없습니다. 사용할 원본 한 장을 선택하세요.")
        base = filepath(row["base"], "원본")
        sentence = (
            "이미지 1을 편집 원본으로 사용한다. 아래에서 허용한 변경만 적용하고 나머지는 원본대로 유지한다."
        )
        images.append(dict(id="base", role="original", file=base, confirmed_text=base, prompt_text=sentence))
        if "base_size" in row:
            dimensions(row["base_size"])
            images[0]["size"] = row["base_size"]
    refs = row.get("references", [])
    require(
        isinstance(refs, list) and len(refs) <= MAX_IMAGES - len(images),
        f"한 컷의 전체 첨부는 {MAX_IMAGES}개 이내로 입력하세요.",
    )
    for index, ref in enumerate(refs, 1):
        fields(ref, {"file", "role", "note", "roles"}, "참고 이미지")
        role = option(ref.get("role"), ROLES, "참고 역할")
        roles = ref.get("roles", [])
        require(isinstance(roles, list), "보조 역할은 목록으로 입력하세요.")
        roles = names([role] + roles, "이미지 역할")
        labels = [ROLES[option(r, ROLES, "참고 역할")] for r in roles]
        note = phrase(ref.get("note"), "참고에서 사용할 단서", 350)
        require(not v.contract.image_numbers(note), "참고 설명에서 다른 이미지 번호를 빼세요.")
        if set(roles) <= {"material", "lighting", "marking"}:
            require(
                not re.search(
                    r"(?:창\s*배열|창호\s*위치|형상|매스|배치|시점|구도|층수|지붕선)"
                    r".{0,7}(?:따라|따른다|복사|이식|가져와|가져온다|로\s*변경|적용한다|그대로\s*사용)",
                    note,
                ),
                "재료·빛·표시 참고로 다른 건물의 배치나 형상을 바꿀 수 없어요.",
            )
        if editing:
            require(
                not set(roles) & {"geometry-reference", "storyboard"},
                "형상·배치 변경은 고정형 편집과 충돌할 수 있어요. 승인 범위를 나눈 v1 검수 파일을 사용하세요.",
            )
        expr = f"이미지 {len(images) + 1}에서는 {' 및 '.join(labels)} 중 다음 단서만 참고한다. {end(note)}"
        if "marking" in roles:
            expr += " 표시선과 주석은 결과에 그리지 않는다."
        if set(roles) <= {"material", "lighting", "marking"}:
            expr += " 참고의 건물 형태와 구도는 옮기지 않는다."
        images.append(
            dict(
                id=f"ref{index}",
                file=filepath(ref.get("file"), "참고 이미지"),
                role=role,
                roles=roles[1:],
                confirmed_text=note,
                prompt_text=expr,
            )
        )
    files = [v.contract.file_key(i["file"]) for i in images]
    require(len(set(files)) == len(files), "같은 파일은 한 번만 등록하고 필요한 역할을 묶으세요.")
    return images


def explicit_scene(text, hint):
    option(hint, {*a.SHOTS, "auto"}, "장면")
    scene, _, _ = a.infer(text)
    return scene if hint == "auto" else hint


def choose_look(text, scene, hint):
    option(hint, {*a.LOOKS, "auto"}, "표현")
    detected = [key for key, value in a.LOOKS.items() if a.hits(value.pattern, text)]
    times = {"sun", "night", "gold", "blue"}
    timing = set(detected) & times
    if hint in times:
        timing.add(hint)
    require(len(timing) <= 1, "서로 다른 시간대가 겹칩니다. 낮과 밤 대안은 뷰를 나눠 주세요.")
    if scene in a.GRAPHIC:
        require(
            hint in {"drawing", "neutral", "auto"},
            "도면은 선과 면 위주로 표현하세요. 투시도는 별도 컷으로 분리하세요.",
        )
        return "drawing" if hint == "auto" else hint
    if "white" in detected:
        require(hint in {"white", "auto"}, "백색 모형과 다른 룩을 함께 지정했어요.")
    if hint != "auto":
        if timing and hint not in times:
            require(hint in {"neutral", "material"}, "선택한 표현과 시간대가 일치하지 않아요.")
        require(
            not ({"overcast", "sun"} <= (set(detected) | {hint})),
            "흐린 날과 맑은 직사광 중 하나만 골라 주세요.",
        )
        return hint
    if not detected:
        return {"detail": "material"}.get(scene, "neutral")
    return detected[0]


def new_shot(row, shot_name):
    text = phrase(row.get("brief"), "만들 공간과 장면")
    require(
        not re.search(
            r"원본(을|에서|의)?\s*(유지|수정|보존|편집)|이미지\s*\d+\s*(을|를)?\s*편집|"
            r"(?:이\s*사진|이거|이\s*렌더|저\s*사진|사진에서).{0,55}(?:줄여|고쳐|지워|수정|보정|바꿔)|"
            r"(?:리터치|리터칭)\s*(해|해줘|해주세요)|\b(?:retouch|edit the attached)\b",
            text,
            re.I,
        ),
        "원본 수정 요청은 편집 모드에서 원본과 고정 조건을 확인하세요.",
    )
    identity = phrase(row["identity"], "공통 설계") if "identity" in row else ""
    direction = "\n".join(filter(None, (identity, text)))
    scene = explicit_scene(text, row.get("scene", "auto"))
    look = choose_look(direction, scene, row.get("look", "auto"))
    shot, style = a.SHOTS[scene], a.LOOKS[look]
    imgs = attachments(row, editing=False)
    written_ratio = check_ratios(direction, row.get("ratio"))
    if "ratio" in row:
        ratio(row["ratio"])
    require(
        all(1 <= n <= len(imgs) for n in v.contract.image_numbers(direction)),
        "본문에서 지칭한 참고 이미지가 없습니다.",
    )
    if not imgs:
        require(
            not re.search(
                r"(?:첨부|참고|레퍼런스)\s*(?:사진|이미지|자료)(?:대로|처럼|를|에서|의)|"
                r"\b(?:attached|reference)\s+(?:image|photo)\b",
                direction,
                re.I,
            ),
            "언급한 참고 이미지를 등록하고 사용할 단서만 알려 주세요.",
        )
    lines = [end(text)]
    if identity:
        lines.append("이 설계의 공통 조건을 따른다. " + end(identity))
    lines += [x["prompt_text"] for x in imgs]
    lines.append(shot.compose + " " + shot.focus)
    use = a.building_use(direction, scene)
    if use:
        lines.append(use)
    if scene not in a.GRAPHIC | {"model"}:
        mats = [phrase for pattern, phrase in a.MATERIALS if a.hits(pattern, direction)]
        if mats:
            lines.append(" ".join(mats[:3]))
        goals = [sentence for pattern, sentence in a.INTENT if a.hits(pattern, direction)]
        if goals:
            lines.append(" ".join(goals[:2]))
    lines.append(style.direction)
    if "palette" in row:
        key = option(row["palette"], a.PALETTES, "표현 팔레트")
        require(
            look != "white" and not re.search(r"무채색|흑백|단색|\bmonochrome\b", direction, re.I),
            "무채색 또는 백색 요청과 색상 팔레트가 겹칩니다.",
        )
        colors = " · ".join(a.PALETTES[key]["colors"])
        lines.append(
            f"지정된 재료의 고유색을 지킨다. 배경과 보조 표현의 색조에만 {colors} 팔레트를 참고한다."
        )
    if "photo_terms" in row:
        require(type(row["photo_terms"]) is bool, "photo_terms 값은 true 또는 false입니다.")
        if row["photo_terms"]:
            require(scene not in a.GRAPHIC, "도면의 투영과 사진 어휘가 맞지 않습니다.")
            token = style.photo
            require(
                token or (scene == "street" and look == "neutral"),
                "이 장면에는 자동으로 덧붙일 사진 어휘가 없습니다.",
            )
            lines.append(a.PHOTO[token or "standard"].capitalize() + ".")
    if "ratio" in row:
        lines.append(f"최종 화면비는 {row['ratio']}로 맞춘다.")
    checks = [
        shot.check,
        style.proof,
        "공통 설계의 재료와 부재가 각 시점에서 같은 위치에 대응하는가?"
        if identity
        else "요청한 주제와 구도가 한눈에 읽히고 지정하지 않은 장식이나 문자가 없는가?",
    ]
    return ShotResult(
        shot_name,
        scene,
        look,
        shot.scale,
        "\n\n".join(lines),
        checks,
        imgs,
        row.get("ratio", written_ratio),
        None,
    )


def condition(cid, domain, scope, attr, decision, approval, sentence):
    return dict(
        id=cid,
        domain=domain,
        scope=scope,
        attribute=attr,
        decision=decision,
        confirmed_text=approval,
        prompt_text=sentence,
        status="confirmed",
    )


def edit_shot(row, shot_name, targets):
    images = attachments(row, editing=True)
    approved = row.get("locks", [])
    require(
        v.contract.unique_names(approved) and set(approved) == set(LOCKS),
        "편집 전에 형태·개구부·입면·시점 보존을 확인하세요. 형상 변경은 별도 승인 조건으로 분리하세요.",
    )
    edits = row.get("edits")
    require(isinstance(edits, list) and 0 < len(edits) <= 12, "편집할 영역과 바꿀 속성을 1~12개 지정하세요.")
    protect = names(row.get("protect"), "보호 구역")
    scopes = {v.contract.key(name) for name in protect}
    require(all(scopes), "보호 구역 이름을 확인하세요.")
    require(
        not scopes & {"전체", "전체 화면", "모든 영역", "전 영역", "이미지 전체", "entire image"},
        "부분을 수정하려면 전체 보호 대신 수정 위치를 제외한 구역을 지정하세요.",
    )
    for item in edits:
        fields(item, {"cue", "scope", "reference", "request", "scale", "use"}, "수정 지시")
    text = " ".join(
        phrase(item.get("request"), "승인된 수정 요청") + " " + phrase(item.get("scope"), "수정 부위", 180)
        for item in edits
    )
    scene = explicit_scene(text, row.get("scene", "auto"))
    keep = INTERIOR if scene == "interior" else {}
    conditions = []
    allowance = {}
    realism = []
    checks = []
    used = set()
    out = row.get("output", {"aspect_ratio": "original"})
    fields(out, {"aspect_ratio", "size", "reframe"}, "출력")
    target = out.get("aspect_ratio", "original")
    original = dimensions(row["base_size"]) if "base_size" in row else None
    dest = original if target == "original" else ratio(target)
    changes_ratio = target != "original" and (not original or dest != original)
    if "size" in out:
        measured = dimensions(out["size"])
        require(dest and dest == measured, "출력 크기가 지정한 비율과 다르거나 원본 크기를 확인할 수 없어요.")
    if changes_ratio:
        approval = phrase(out.get("reframe"), f"{target} 변경 방식과 승인", 250)
        require(
            str(target) in approval
            and not re.search(r"(?:원본\s*)?화면비\s*(?:를\s*)?(?:유지|보존|고정)", approval),
            "비율 변경 승인 문구에 목표 비율을 명시하고 유지 조건과의 충돌을 정리하세요.",
        )
    else:
        require("reframe" not in out, "기존 비율을 유지할 때는 변경 승인을 함께 입력하지 마세요.")
    for domain, (attribute, statement) in LOCKS.items():
        statement = keep.get(domain, statement)
        if domain == "viewpoint" and not changes_ratio:
            statement += " 원본의 프레이밍과 화면비를 유지한다."
        conditions.append(condition(domain, domain, "편집 원본", attribute, "preserve", statement, statement))
    guard = "다음 구역은 편집에서 제외하고 처음 상태로 둔다. " + end(" · ".join(protect))
    conditions.append(
        condition("keep", "local", "보호 구역", "모든 속성", "preserve", " · ".join(protect), guard)
    )
    output = {"aspect_ratio": target}
    if changes_ratio:
        output["ratio_change"] = "crop"
        allowance["출력 화면"] = ["화면비"]
        conditions.append(
            condition(
                "crop",
                "output",
                "출력 화면",
                "화면비",
                "change",
                approval,
                f"최종 화면비는 {target}로 맞춘다. " + end(approval),
            )
        )
    if "size" in out:
        output["size"] = out["size"]
        statement = f"출력 크기는 {out['size'][0]}×{out['size'][1]}px로 맞춘다."
        conditions.append(condition("size", "output", "출력 화면", "해상도", "change", statement, statement))
        allowance.setdefault("출력 화면", []).append("해상도")
    for n, item in enumerate(edits, 1):
        anchor = phrase(item.get("scope"), "수정 부위", 180)
        reference = phrase(item.get("reference"), "화면에서 비교할 기준", 250)
        request = phrase(item.get("request"), "승인된 수정 요청")
        require(v.contract.key(anchor) not in scopes, f"‘{anchor}’가 보호 구역과 수정 구역에 모두 있어요.")
        for protected in scopes:
            all_parts = re.fullmatch(r"(?:모든|전체|모든\s*층의)\s+(.+)", protected)
            if all_parts:
                require(
                    not v.contract.key(anchor).endswith(all_parts[1]),
                    f"‘{anchor}’가 전체 보호 범위에 들어 있어요.",
                )
        require(norm(anchor) != norm(reference), "수정 부위와 비교 기준은 서로 다른 단서로 지정하세요.")
        require(
            not any(v.contract.image_numbers(x) for x in (request, anchor, reference)),
            "참고 번호는 수정 문장 대신 use에 파일명으로 연결하세요.",
        )
        suggestion = a.infer(request)[2]
        require(
            "cue" in item, f"수정 유형을 확인하세요. 문장에서 추정한 후보는 {a.CUES[suggestion].title}입니다."
        )
        key = option(item["cue"], a.CUES, "수정 유형")
        spec = a.CUES[key]
        if key == "weather":
            require(
                suggestion != "clean"
                and not re.search(r"없애|제거|추가.{0,4}마|줄여|지워|금지|without|remove", request, re.I),
                "얼룩을 줄이는 요청에 추가 효과가 지정됐어요. ‘과한 오염 완화’를 선택하세요.",
            )
        if key == "clean":
            require(
                not re.search(
                    r"(?:오염|얼룩|물때|스테인).{0,6}(?:추가해|추가한다|늘려|더해|강화해)", request
                ),
                "사용 흔적을 더하는 요청과 오염 완화를 한 영역에 함께 쓸 수 없어요.",
            )
        combined = anchor + " " + request
        require(
            not re.search(
                r"(?:층수|지붕선|화각|시점|창(?:호|문)?\s*(?:수량|개수|위치|크기)|카메라\s*위치|화면비)"
                r".{0,8}(?:옮겨|바꿔|높여|줄여|늘려|변경해|변경한다|수정해|넓혀|이동해)",
                combined,
            ),
            "형상·시점 고정과 변경 요청이 충돌해요. 별도 변경 승인을 작성하세요.",
        )
        require(
            not re.search(
                r"(?:창호|창문|개구부|난간|기둥|발코니)(?:을|를|은|는)?\s*(?:한\s*개|두\s*개|\d+\s*개)?\s*"
                r"(?:추가해|추가한다|삭제|없애|철거|이동해|옮겨|늘려)|"
                r"(?:add|remove|move|resize)\s+(?:a |the |two |one )?(?:windows?|doors?|columns?|floors?)\b",
                combined,
                re.I,
            ),
            "설계 요소 추가·삭제와 원본 고정을 함께 적용할 수 없어요.",
        )
        if scene in a.GRAPHIC | {"model"}:
            require(
                key in {"local", "contact", "form_light"},
                "모형·도해의 고유 표현을 유지할 수 있는 국소 수정 유형을 선택하세요.",
            )
        scale = item.get(
            "scale", "scene" if scene == "aerial" else "surface" if scene == "detail" else spec.default_scale
        )
        option(scale, a.SCALES, "화면 크기")
        attrs = allowance.setdefault(anchor, [])
        require(spec.title not in attrs, f"‘{anchor}’에 같은 속성을 두 번 지정했어요.")
        attrs.append(spec.title)
        refs = []
        if "use" in item:
            for file in names(item["use"], "연결할 참고 파일"):
                i = next((i for i, img in enumerate(images, 1) if img["file"] == file), 0)
                require(i > 1, "사용하기로 한 참고 파일을 찾지 못했어요. 첨부 순서와 파일명을 확인하세요.")
                img = images[i - 1]
                roles = {img["role"], *img.get("roles", [])}
                legal = {"marking", "lighting" if spec.domain in {"lighting", "contact"} else "material"}
                if key in {"reflection", "depth", "local"}:
                    legal |= {"material", "lighting"}
                require(roles <= legal, f"이미지 {i}의 역할이 ‘{spec.title}’ 수정과 맞지 않아요.")
                refs.append(f"이미지 {i}")
                used.add(i)
        sentence = f"수정 범위는 {anchor} 안으로 한정한다. {end(request)}"
        if refs:
            sentence += f" 이 수정에만 {', '.join(refs)}의 지정된 단서를 적용한다."
        sentence += f" 비교 기준은 {end(reference)} {spec.method}"
        if len(edits) == 1 or scale != a.CUES[key].default_scale:
            sentence += " " + a.SCALES[scale]
        cid = f"edit{n}"
        conditions.append(condition(cid, spec.domain, anchor, spec.title, "change", request, sentence))
        checks.append(f"{anchor}에서 {spec.check}")
        if key != "local":
            realism.append(
                dict(cue=key, scale=scale, condition=cid, protect="keep", anchor=anchor, reference=reference)
            )
    require(
        used == set(range(2, len(images) + 1)),
        "수정 지시에 연결되지 않은 참고가 있어요. 파일의 적용 범위를 확인하세요.",
    )
    checks = [
        "원본을 겹쳐 볼 때 고정한 윤곽, 개구부와 소실선이 같은 위치에 남아 있는가?",
        " ".join(checks),
        f"{' · '.join(protect)}에 원치 않은 변화가 없는가?",
    ]
    body = "\n\n".join(
        [
            "\n".join(image["prompt_text"] for image in images),
            " ".join(c["prompt_text"] for c in conditions[:4]),
            *[c["prompt_text"] for c in conditions[5:]],
            guard,
        ]
    )
    prompt = dict(condition_ids=[c["id"] for c in conditions], image_ids=[i["id"] for i in images], body=body)
    manifest = dict(
        version=1,
        stage="ready",
        targets=targets,
        images=images,
        conditions=conditions,
        unresolved=[],
        remaining_slots=[],
        prompts={name: dict(prompt) for name in targets},
        visual_checks=checks,
        output=output,
        edit_limits=dict(allow=allowance, protect=protect),
    )
    if realism:
        manifest["realism"] = realism
    scale = realism[0]["scale"] if realism else a.SHOTS[scene].scale
    return ShotResult(shot_name, scene, "source", scale, body, checks, images, target, manifest)


BASE = {"name", "scene", "references"}
MODES = {
    "new": BASE | {"brief", "look", "ratio", "palette", "photo_terms", "identity"},
    "edit": BASE | {"base", "base_size", "locks", "edits", "protect", "output"},
}


def expand_comparison(data):
    """Change a single requested variable in an otherwise fixed new-scene brief."""
    fields(data, MODES["new"] | {"mode", "targets", "compare"}, "시안 비교")
    compare = data["compare"]
    fields(compare, {"axis", "values"}, "비교 변수")
    axis = option(compare.get("axis"), {"palette", "look"}, "비교 기준")
    values = names(compare.get("values"), "비교할 값")
    require(2 <= len(values) <= 9, "한 번에 2~9가지 안을 비교할 수 있습니다.")
    require(
        axis not in data or (axis == "look" and data[axis] == "auto"),
        "비교할 항목을 고정값으로도 지정했어요. 고정 선택을 먼저 해제하세요.",
    )
    if axis == "look":
        text = phrase(data.get("brief"), "비교할 공간")
        if "identity" in data:
            text += " " + phrase(data["identity"], "공통 설계")
        require(
            not any(
                a.hits(a.LOOKS[x].pattern, text)
                for x in ("sun", "gold", "blue", "overcast", "night", "white", "drawing", "window")
            ),
            "조명 비교에서는 공통 설명의 시간대와 빛을 빼고 공간과 재료만 지정하세요.",
        )
        require(
            explicit_scene(data["brief"], data.get("scene", "auto")) not in a.GRAPHIC | {"model"},
            "촬영 조명 비교에는 건축 장면을 사용하세요.",
        )
    source = {k: val for k, val in data.items() if k in MODES["new"] and k != axis}
    views = []
    for key in values:
        if axis == "look":
            option(key, set(a.LOOKS) - {"drawing", "white"}, "비교할 빛")
            title = a.LOOKS[key].title
        else:
            title = a.PALETTES[option(key, a.PALETTES, "비교 팔레트")]["name"]
        views.append({**source, "name": title, axis: key})
    return {"mode": "new", "views": views, "targets": data.get("targets", [DEFAULT_TARGET])}


def compile_brief(data):
    """The one entry point used by the CLI, studio and renderer. Validate every view first."""
    require(isinstance(data, dict), "작업 지시를 JSON 객체로 입력하세요.")
    expected = None
    if "source_sha256" in data:
        data = dict(data)
        expected = data.pop("source_sha256")
        require(
            isinstance(expected, dict)
            and expected
            and all(isinstance(x, str) and re.fullmatch("[a-f0-9]{64}", x) for x in expected.values()),
            "파일 확인용 SHA-256 값이 올바르지 않아요.",
        )
    mode = option(data.get("mode"), MODES, "작업 모드")
    if "compare" in data:
        require(mode == "new", "한 변수 비교는 신규 장면만 지원합니다. 편집 대안은 뷰별 승인을 사용하세요.")
        data = expand_comparison(data)
    targets = names(data.get("targets", [DEFAULT_TARGET]), "출력 대상")
    for key in targets:
        option(key, v.TARGETS, "출력 대상")
    if "views" in data:
        common = (
            {"identity", "palette", "ratio", "look", "photo_terms"}
            if mode == "new"
            else {"locks", "protect", "shared_condition_ids"}
        )
        fields(data, common | {"views", "mode", "targets"}, "묶음")
        views = data["views"]
        require(
            isinstance(views, list) and 2 <= len(views) <= MAX_VIEWS,
            f"묶음에는 2~{MAX_VIEWS}개 뷰가 필요해요.",
        )
        defaults = {k: val for k, val in data.items() if k in common and k != "shared_condition_ids"}
        rows = []
        for view in views:
            fields(view, MODES[mode], "뷰")
            require("name" in view, "모든 뷰의 이름을 지정하세요.")
            require(
                not (set(view) & set(defaults)),
                "공통 조건을 개별 뷰에서 덮어쓸 수 없습니다. 조건을 각 뷰로 나누세요.",
            )
            rows.append({**defaults, **view})
    else:
        fields(data, MODES[mode] | {"mode", "targets"}, "작업")
        rows = [data]
    labels = names([row.get("name", "컷 01") for row in rows], "뷰 이름")
    shots = []
    for name, row in zip(labels, rows):
        try:
            shot = new_shot(row, name) if mode == "new" else edit_shot(row, name, targets)
            require(len(shot.body) <= 13000, "한 컷의 지시가 너무 길어요. 승인 범위를 다듬어 주세요.")
        except BriefError as exc:
            raise BriefError(f"{name} · {exc}") from exc
        shots.append(shot)
    manifest = None
    if mode == "edit":
        manifest = shots[0].manifest
        if len(shots) > 1:
            manifest = {
                "version": 1,
                "targets": targets,
                "views": {s.name: s.images[0]["file"] for s in shots},
                "manifests": {s.name: s.manifest for s in shots},
            }
            if "shared_condition_ids" in data:
                manifest["shared_condition_ids"] = names(data["shared_condition_ids"], "공통 조건 ID")
        errors = v.validate(manifest)
        require(not errors, "검수 보류 · " + " / ".join(errors))
    if expected:
        require(
            set(expected) == {x["file"] for shot in shots for x in shot.images},
            "저장된 원본·참고 이미지 목록과 요청한 파일이 다릅니다.",
        )
    return Compilation(mode, targets, shots, manifest, expected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("text", nargs="?", help="one new scene, in Korean or English")
    src.add_argument("--brief", help="new or edit JSON file, or - for stdin")
    src.add_argument(
        "--catalog", action="store_true", help="list scene, look, correction and palette identifiers"
    )
    parser.add_argument("--scene", choices=sorted(a.SHOTS))
    parser.add_argument("--look", choices=sorted(a.LOOKS))
    parser.add_argument("--palette", choices=sorted(a.PALETTES))
    parser.add_argument("--ratio")
    parser.add_argument("--format", choices=["text", "review", "manifest"], default="text")
    parser.add_argument("--out", help="new output file, never overwrite")
    args = parser.parse_args()
    try:
        options = {
            k: getattr(args, k) for k in ("scene", "look", "palette", "ratio") if getattr(args, k) is not None
        }
        require(args.text is not None or not options, "간편 옵션은 한 줄 신규 생성에서만 사용하세요.")
        if args.catalog:
            output = a.catalog()
        else:
            data = v.load_json(args.brief) if args.brief else dict(mode="new", brief=args.text, **options)
            result = compile_brief(data)
            if args.format == "manifest":
                require(
                    result.manifest is not None,
                    "편집 검수 파일은 편집 모드에서만 만듭니다. 신규 컷은 --format review를 쓰세요.",
                )
                output = result.manifest
            else:
                output = result.preview() if args.format == "review" else result.text()
        text = output if isinstance(output, str) else json.dumps(output, ensure_ascii=False, indent=2)
        if args.out:
            with Path(args.out).open("x", encoding="utf-8", newline="\n") as handle:
                handle.write(text + "\n")
        else:
            print(text)
        return 0
    except (OSError, ValueError, RecursionError) as exc:
        print(f"ERROR · {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
