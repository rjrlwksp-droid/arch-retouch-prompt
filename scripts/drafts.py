"""Optional one-call proof sheet. Output print tiles are planned independently."""

from __future__ import annotations

from dataclasses import replace
from math import log

if __package__:
    from . import generate as g
else:
    import generate as g


def compile_drafts(document, count=1):
    """Validate the approved work first. A sheet groups alternatives of just one view."""
    g.require(type(count) is int and count in (1, 2, 4, 6, 9), "시안표 장수를 확인하세요.")
    plan = g.compile_brief(document)
    if count == 1:
        return plan, None
    g.require(
        len(plan.shots) == 1, "시안표는 한 시점에서 사용하세요. 여러 컷과 조건 비교는 개별 컷으로 실행합니다."
    )
    shot = plan.shots[0]
    size = next((item.get("size") for item in shot.images if item["role"] == "original"), None)
    aspect = (
        g.ratio(shot.ratio) if shot.ratio and shot.ratio != "original" else g.dimensions(size) if size else None
    )
    g.require(
        document["mode"] != "edit" or aspect is not None, "시안표를 만들려면 원본의 실제 크기를 지정하세요."
    )
    aspect = aspect or g.ratio("3:2")
    choices = [(c, count // c) for c in range(1, count + 1) if not count % c]
    cols, rows = min(
        choices, key=lambda v: abs(log(float(aspect) * v[0] / v[1])) + 0.14 * abs(log(v[0] / v[1]))
    )
    frame = f"{aspect.numerator}:{aspect.denominator}"
    sheet = aspect * g.ratio(f"{cols}:{rows}")
    ratio = f"{sheet.numerator}:{sheet.denominator}"
    grid = {"cols": cols, "rows": rows, "count": count, "frame": frame, "ratio": ratio}
    approved = (
        "각 칸은 동일한 원본의 독립적인 편집안이다. 아래에서 허용한 수정의 강도와 재질 표현만 미세하게 달리한다. "
        "원본과 모든 참고, 보호 대상 및 변경 범위는 각 칸에서 동일하다."
        if document["mode"] == "edit"
        else "하나의 설계와 같은 카메라를 유지하고, 아래 조건에서 정하지 않은 조명 농도나 표현의 강도만 달리한다."
    )
    body = (
        f"검토용 시안표 이미지 한 장을 만든다. 가로 {cols}열, 세로 {rows}행으로 정확히 등분하여 "
        f"서로 독립적인 {count}안을 빈틈없이 채운다. 전체 시안표 비율은 {ratio}, 각 칸의 비율은 {frame}이다. "
        "칸마다 한 장면 전체가 보여야 한다. 장면을 여러 칸에 걸쳐 분할하지 않는다. "
        "칸 사이 여백, 액자, 구분선, 글자, 번호를 넣지 않는다. 아래 구도와 보존 조건은 각 칸에 적용한다. "
        f"{approved}\n\n{shot.body}"
    )
    g.require(len(body) <= 13000, "시안표 문안이 너무 깁니다. 장면 설명을 줄여 주세요.")
    result = replace(
        shot,
        body=body,
        ratio=ratio,
        checks=[f"{cols}열 × {rows}행의 분할선과 개별 컷의 경계 대조", *shot.checks],
    )
    return replace(plan, shots=[result]), grid
