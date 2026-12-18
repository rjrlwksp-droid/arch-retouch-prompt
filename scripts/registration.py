"""Optional read-only comparison of user-selected fixed landmarks, in integer pixels.

The search locates a correlation peak. It does not transform either image or
establish architectural correctness. Ambiguous peaks withhold region attribution.
"""
from __future__ import annotations

import hashlib
from itertools import combinations
from pathlib import Path


def _matches(region, window, radius):
    import numpy as np
    # Central differences of sRGB luma. Matching the gradient vector lets a
    # local brightness bias change without moving a well-defined corner.
    def edges(rgb):
        y = rgb @ np.array([.2126, .7152, .0722])
        return np.stack([y[1:-1, 2:]-y[1:-1, :-2],
                         y[2:, 1:-1]-y[:-2, 1:-1]], axis=-1)

    ref, search = edges(region), edges(window)
    h, w = ref.shape[:2]
    ref = ref - ref.mean(axis=(0,1))
    power = (ref * ref).sum()
    if power < 1.e-9:
        return {"status":"flat", "offset_px":None}
    scores = []
    for y in range(2*radius+1):
        for x in range(2*radius+1):
            part = search[y:y+h, x:x+w]
            energy = (part*part).sum() - h*w*(part.mean(axis=(0,1))**2).sum()
            if energy > 1.e-9:
                scores.append((float((ref*part).sum()/(power*energy)**.5), x-radius, y-radius))
    if len(scores) < 2:
        return {"status":"flat", "offset_px":None}
    scores.sort(reverse=True)
    score, dx, dy = scores[0]
    gap = score-scores[1][0]
    # These are conservative warnings for bad matches, not design tolerances.
    if score < .75 or gap < .03:
        status = "ambiguous"
    elif max(abs(dx), abs(dy)) == radius:
        status = "search_limit"
    else:
        status = "shift" if (dx or dy) else "zero_peak"
    return {"status":status, "offset_px":None if status=="ambiguous" else [dx,dy],
            "correlation":round(score,6), "gap":round(gap,6)}


def overlaps(a,b):
    x,y,w,h=a
    i,j,m,n=b
    return x<i+m and i<x+w and y<j+n and j<y+h


def prepare(plan, before, after, left, right, regions):
    import numpy as np
    keys = {"view","before","after","landmarks","edit","protect"}
    if not isinstance(plan,dict) or not keys <= set(plan) or set(plan)-keys-{"search_px"}:
        raise ValueError("검수 계획에는 view, before, after, landmarks, edit, protect를 지정하세요.")
    if not isinstance(plan["view"],str) or not plan["view"].strip():
        raise ValueError("검수할 뷰 이름이 비었습니다.")
    if plan["before"] != Path(before).name or plan["after"] != Path(after).name:
        raise ValueError("대조할 원본, 결과 파일명 또는 순서가 검수 계획과 다릅니다.")
    radius = plan.get("search_px",4)
    if type(radius) is not int or not 1 <= radius <= 12:
        raise ValueError("search_px는 1~12의 정수입니다.")
    names, boxes, roles = set(), {}, {}
    for role in ("landmarks","edit","protect"):
        items = plan[role]
        if not isinstance(items,dict) or not items:
            raise ValueError(f"검수 영역 누락 ({role})")
        rows=[]
        for label, rect in items.items():
            if (not isinstance(label,str) or not label.strip() or label.strip().casefold() in names
                    or not isinstance(rect,list) or len(rect)!=4 or any(type(n) is not int for n in rect)):
                raise ValueError("서로 다른 구역 이름과 픽셀 정수 4개를 쓰세요.")
            names.add(label.strip().casefold())
            rows.append((label,*rect))
        boxes[role] = regions(rows,*left.size)
        if role!="landmarks":
            roles.update({name:role for name in boxes[role]})
    fixed = list(boxes["landmarks"].values())
    if len(fixed)<3 or any(overlaps(a,b) for a,b in combinations(fixed,2)):
        raise ValueError("고정 기준점은 서로 겹치지 않게 세 곳 이상 지정하세요.")
    # Twice the centre coordinate keeps this collinearity check exact.
    points=[(2*x+w,2*y+h) for x,y,w,h in fixed]
    a,b=points[:2]
    if not any((b[0]-a[0])*(c[1]-a[1]) != (b[1]-a[1])*(c[0]-a[0]) for c in points[2:]):
        raise ValueError("기준점을 한 직선에만 배치할 수 없습니다.")
    for change in boxes["edit"].values():
        if any(overlaps(change,p) for p in [*fixed,*boxes["protect"].values()]):
            raise ValueError("수정 영역과 보호 영역 또는 고정 기준점이 겹칩니다.")
    marks={}
    for name,(x,y,w,h) in boxes["landmarks"].items():
        if (min(w,h)<8 or max(w,h)>256 or min(x,y)<radius
                or x+w+radius>left.width or y+h+radius>left.height):
            raise ValueError(f"기준점은 가로·세로 8~256px로 잡고 탐색 여백을 남기세요 ({name}).")
        ref=np.asarray(left.crop((x,y,x+w,y+h)).convert("RGB"))
        other=np.asarray(right.crop((x-radius,y-radius,x+w+radius,y+h+radius)).convert("RGB"))
        marks[name]={"xywh":[x,y,w,h],**_matches(ref,other,radius)}
    sources={}
    for role,path in (("before",before),("after",after)):
        digest=hashlib.sha256()
        with Path(path).open("rb") as fp:
            for chunk in iter(lambda:fp.read(1024*1024),b""):
                digest.update(chunk)
        sources[role]={"name":Path(path).name,"sha256":digest.hexdigest()}
    same=all(x["status"]=="zero_peak" for x in marks.values())
    evidence={"view":plan["view"],"inputs":sources,"search_px":radius,"landmarks":marks,
              "status":"zero_peaks_only" if same else "review_registration",
              "samples":{role:boxes[role] for role in ("edit","protect")}}
    return evidence, {**boxes["edit"],**boxes["protect"]} if same else {}, roles
