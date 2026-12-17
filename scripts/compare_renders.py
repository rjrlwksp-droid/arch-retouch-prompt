#!/usr/bin/env python3
"""Read-only brightness and RGB comparison of registered architectural stills."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def regions(specs, width, height):
    """x, y are the top-left origin. No clamping or automatic registration."""
    result = {}
    for name, *values in specs or [["full", 0, 0, width, height]]:
        name = name.strip()
        if not name or name in result:
            raise ValueError("측정 구역마다 서로 다른 이름을 지정하세요.")
        x, y, w, h = map(int, values)
        if min(x, y) < 0 or min(w, h) <= 0 or x + w > width or y + h > height:
            raise ValueError(f"측정 구역이 비어 있거나 화면 밖입니다 ({name}).")
        result[name] = (x, y, w, h)
    return result


def compare(before: Path, after: Path, specs=None):
    import numpy as np
    from PIL import Image

    def brightness(rgb):
        a = rgb.astype(np.float32)
        return .2126 * a[..., 0] + .7152 * a[..., 1] + .0722 * a[..., 2]

    with Image.open(before) as left, Image.open(after) as right:
        if left.size != right.size:
            raise ValueError("두 이미지의 픽셀 크기가 다릅니다. 자동 확대·정렬은 하지 않습니다.")
        boxes = regions(specs, *left.size)
        for im in (left, right):
            if getattr(im, "n_frames", 1) != 1 or im.mode not in {"RGB", "RGBA", "L"}:
                raise ValueError("단일 RGB·회색조 렌더를 사용하세요.")
            if im.getexif().get(274, 1) != 1:
                raise ValueError("EXIF 회전 정보가 없는 정방향 렌더를 사용하세요.")
            if "transparency" in im.info or (im.mode == "RGBA" and im.getextrema()[3][0] < 255):
                raise ValueError("두 렌더를 동일한 불투명 배경에서 출력한 뒤 비교하세요.")
        if left.info.get("icc_profile") != right.info.get("icc_profile"):
            raise ValueError("두 렌더의 ICC 프로필이 다릅니다. 같은 색 설정의 출력을 사용하세요.")

        out = {}
        for label, (x, y, w, h) in boxes.items():
            # Limit transient NumPy buffers on large architectural plates.
            totals = np.zeros(6, dtype=np.float64)
            count = w * h
            rows = max(1, 524288 // w)
            for row in range(y, y + h, rows):
                bounds = (x, row, x + w, min(row + rows, y + h))
                a, b = (np.asarray(im.crop(bounds).convert("RGB")) for im in (left, right))
                u, v = (brightness(rgb).astype(np.float64) for rgb in (a, b))
                totals += [u.sum(), v.sum(), (u*u).sum(), (v*v).sum(),
                           np.abs(v-u).sum(), np.count_nonzero(np.any(a != b, axis=2))]
            m0, m1, s0, s1, delta = totals[:5] / count
            def stats(m, s):
                return {"mean": round(float(m), 5), "std": round(float(max(0, s-m*m)**.5), 5)}
            out[label] = {
                "xywh": [x,y,w,h], "pixels": count,
                "before": stats(m0,s0), "after": stats(m1,s1),
                "mean_abs_delta": round(float(delta), 5),
                "signed_delta": round(float(m1-m0), 5),
                "rgb_changed_pixels": int(totals[5]),
            }
        return {"size": list(left.size), "metric": "sRGB Y' 0-255", "regions": out}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--region", nargs=5, action="append",
                        metavar=("NAME", "X", "Y", "WIDTH", "HEIGHT"))
    args = parser.parse_args()
    try:
        result = compare(args.before, args.after, args.region)
    except ImportError as exc:
        parser.error(f"측정에는 Pillow와 NumPy가 필요합니다 ({exc}).")
    except (OSError, ValueError, SyntaxError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
