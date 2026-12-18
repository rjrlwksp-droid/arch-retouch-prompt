#!/usr/bin/env python3
"""Preflight locally. Only --run sends a validated architectural brief to Codex."""

from __future__ import annotations

import argparse
import hashlib
import json
import struct
import sys
import tempfile
import zlib
from pathlib import Path

if __package__:
    from . import codex_image as provider
    from . import generate as g
else:
    import codex_image as provider
    import generate as g

v = g.v
MAX_INPUT = 25 * 1024 * 1024
MAX_BATCH_INPUT = 192 * 1024 * 1024
MAX_PIXELS = 75_000_000
ERROR = provider.GenerationError


def digest(data):
    return hashlib.sha256(data).hexdigest()


def image_info(data):
    """Check framing and common truncation, never decode, edit or resample pixels."""
    if not isinstance(data, bytes) or not 20 <= len(data) <= provider.MAX_RESULT:
        raise ERROR("이미지 용량 또는 데이터가 올바르지 않습니다.")
    try:
        if data.startswith(b"\x89PNG\r\n\x1a\n"):
            pos, seen, end = 8, False, False
            while pos + 12 <= len(data):
                size = struct.unpack_from(">I", data, pos)[0]
                key = data[pos + 4 : pos + 8]
                stop = pos + 8 + size
                if (
                    stop + 4 > len(data)
                    or zlib.crc32(data[pos + 4 : stop]) != struct.unpack_from(">I", data, stop)[0]
                ):
                    raise ValueError()
                if pos == 8:
                    if key != b"IHDR" or size != 13:
                        raise ValueError()
                    width, height = struct.unpack_from(">II", data, 16)
                if key == b"acTL":
                    raise ValueError()
                if key == b"IDAT" and size:
                    seen = True
                pos = stop + 4
                if key == b"IEND":
                    end = pos == len(data) and size == 0
                    break
            if not seen or not end:
                raise ValueError()
            ext = "png"
        elif data[:2] == b"\xff\xd8" and data.rstrip().endswith(b"\xff\xd9"):
            pos = 2
            while pos < len(data):
                if data[pos] != 255:
                    raise ValueError()
                while data[pos] == 255:
                    pos += 1
                code = data[pos]
                size = struct.unpack_from(">H", data, pos + 1)[0]
                if size < 2 or pos + size >= len(data):
                    raise ValueError()
                if code in {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}:
                    height, width = struct.unpack_from(">HH", data, pos + 4)
                    if b"\xff\xda" not in data[pos + size :]:
                        raise ValueError()
                    break
                pos += size + 1
            else:
                raise ValueError()
            ext = "jpg"
        elif (
            data[:4] == b"RIFF"
            and data[8:12] == b"WEBP"
            and int.from_bytes(data[4:8], "little") + 8 == len(data)
        ):
            head = data[12:16]
            if head == b"VP8X" and len(data) > 30 and not data[20] & 2:
                width, height = (int.from_bytes(data[i : i + 3], "little") + 1 for i in (24, 27))
            elif head == b"VP8L" and data[20] == 47:
                dims = int.from_bytes(data[21:25], "little")
                width, height = 1 + (dims & 0x3FFF), 1 + ((dims >> 14) & 0x3FFF)
            elif head == b"VP8 " and data[23:26] == b"\x9d\x01\x2a":
                width, height = (n & 0x3FFF for n in struct.unpack_from("<HH", data, 26))
            else:
                raise ValueError()
            ext = "webp"
        else:
            raise ValueError()
        if min(width, height) < 1 or width * height > MAX_PIXELS or max(width, height) > 32768:
            raise ValueError()
        return ext, [width, height]
    except (ValueError, IndexError, struct.error):
        raise ERROR("PNG·JPEG·WebP 정지 이미지의 형식, 크기 또는 손상 여부를 확인하세요.") from None


def from_manifest(data):
    errors = v.validate(data)
    g.require(not errors, "검수 보류 · " + " / ".join(errors))
    g.require(g.DEFAULT_TARGET in data["targets"], "실제 생성에는 chatgpt-image 문안이 필요합니다.")
    items = data["manifests"] if v.is_set(data) else {"컷 01": data}
    g.require(0 < len(items) <= g.MAX_VIEWS, "한 번에 처리할 수 있는 컷 수를 초과했어요.")
    shots = []
    for name, entry in items.items():
        text = entry["prompts"][g.DEFAULT_TARGET]["body"]
        g.require(
            len(text) <= 13000 and len(entry["images"]) <= g.MAX_IMAGES, "한 컷의 입력 제한을 초과했어요."
        )
        shots.append(
            g.ShotResult(
                name,
                "approved",
                "source",
                "approved",
                text,
                entry.get("visual_checks", []),
                entry["images"],
                entry.get("output", {}).get("aspect_ratio", "original"),
                entry,
            )
        )
    return g.Compilation("edit", data["targets"], shots, data)


def input_file(folder, name):
    path = folder / name
    if (
        path.is_symlink()
        or path.resolve().parent != folder
        or not path.is_file()
        or path.stat().st_size > MAX_INPUT
    ):
        raise ERROR(f"같은 폴더에 25 MiB 이하의 실제 첨부가 필요합니다. {name}")
    with path.open("rb") as stream:
        return stream.read(MAX_INPUT + 1)


def preflight(compiled, fetch):
    """Validate all inputs, including later views, before the first model call."""
    g.require(g.DEFAULT_TARGET in compiled.targets, "실제 생성에는 chatgpt-image 대상이 필요합니다.")
    assets, total = {}, 0
    for shot in compiled.shots:
        hashes = set()
        for image in shot.images:
            name = g.filepath(image.get("file"), "첨부 파일")
            if name not in assets:
                blob = fetch(name)
                g.require(isinstance(blob, bytes) and len(blob) <= MAX_INPUT, f"{name} 크기를 확인하세요.")
                total += len(blob)
                g.require(total <= MAX_BATCH_INPUT, "한 묶음의 총 첨부 크기가 192 MiB를 넘습니다.")
                ext, size = image_info(blob)
                g.require(
                    Path(name).suffix.lower() in ({".jpg", ".jpeg"} if ext == "jpg" else {"." + ext}),
                    f"{name}의 확장자와 실제 형식이 다릅니다.",
                )
                assets[name] = dict(blob=blob, ext=ext, size=size, sha256=digest(blob))
            info = assets[name]
            if compiled.source_sha256:
                g.require(
                    info["sha256"] == compiled.source_sha256[name],
                    f"{name} 파일의 내용이 저장된 승인본과 다릅니다.",
                )
            g.require(info["sha256"] not in hashes, "같은 이미지가 다른 이름으로 중복 첨부됐어요.")
            hashes.add(info["sha256"])
            g.require(
                "size" not in image or info["size"] == image["size"],
                f"{name} 실제 크기와 등록 크기가 다릅니다.",
            )
            if image["role"] == "original":
                conditions = {item["id"]: item for item in shot.manifest["conditions"]}
                doc = dict(
                    shot.manifest,
                    images=[dict(row, size=info["size"]) if row is image else row for row in shot.images],
                )
                errors = v.contract.check_output(doc, conditions, {g.DEFAULT_TARGET: shot.body})
                g.require(not errors, "원본 크기 대조 실패 · " + " / ".join(errors))
    return assets


def review_output(shot, assets, actual):
    out = shot.manifest.get("output", {}) if shot.manifest else {}
    expected = next((assets[x["file"]]["size"] for x in shot.images if x["role"] == "original"), None)
    target = (
        g.ratio(shot.ratio)
        if shot.ratio and shot.ratio != "original"
        else (g.dimensions(expected) if expected else None)
    )
    flags = []
    if target and target != g.dimensions(actual):
        flags.append("aspect_ratio")
    if "size" in out and actual != out["size"]:
        flags.append("pixel_size")
    return flags


def job(compiled, assets, out, *, factory=provider.Client, on_progress=None, sheet=None):
    """Run sequentially. Never pick up a recent image from some other task."""
    out = Path(out).absolute()
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    history = []
    with (out / "review.jsonl").open("x", encoding="utf-8", newline="\n") as ledger:
        for number, shot in enumerate(compiled.shots, 1):
            if on_progress:
                on_progress(number, len(compiled.shots), shot.name)
            record = dict(
                index=number,
                name=shot.name,
                prompt_sha256=digest(shot.body.encode()),
                input_sha256=[assets[x["file"]]["sha256"] for x in shot.images],
            )
            if sheet:
                record["draft_sheet"] = sheet
            try:
                with tempfile.TemporaryDirectory(prefix="arch-retouch-") as session:
                    paths = []
                    for i, row in enumerate(shot.images, 1):
                        info = assets[row["file"]]
                        path = Path(session) / f"input-{i:02d}.{info['ext']}"
                        path.write_bytes(info["blob"])
                        paths.append(path)
                    with factory(session) as client:
                        blob = client.image(shot.body, paths, compiled.mode == "edit")
                        record["client"] = client.version
                        record["input_evidence"] = getattr(client, "input_evidence", "unverified")
                ext, actual = image_info(blob)
                flags = review_output(shot, assets, actual)
                file = f"{number:02d}.{ext}"
                with (out / file).open("xb") as result:
                    result.write(blob)
                record.update(
                    file=file,
                    status="needs_visual_review",
                    flags=flags,
                    size=actual,
                    sha256=digest(blob),
                    checks=shot.checks,
                )
            except BaseException:
                ledger.write(json.dumps(dict(record, status="stopped"), ensure_ascii=False) + "\n")
                raise
            ledger.write(json.dumps(record, ensure_ascii=False) + "\n")
            ledger.flush()
            history.append(record)
    return history


def probe():
    with tempfile.TemporaryDirectory(prefix="arch-check-") as session:
        with provider.Client(session, timeout=20) as client:
            return client.version


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", nargs="?", help="brief or --manifest JSON")
    p.add_argument("--manifest", action="store_true", help="use approved v1 edit manifest")
    p.add_argument("--images", help="folder containing all named input files, defaults to source folder")
    p.add_argument("--out", help="new output folder, will not overwrite")
    flag = p.add_mutually_exclusive_group()
    flag.add_argument("--run", action="store_true", help="authorize actual image request(s) using Codex")
    flag.add_argument(
        "--check", action="store_true", help="local CLI and ChatGPT authentication only, no model"
    )
    args = p.parse_args()
    try:
        if args.check:
            if args.source or args.manifest or args.out or args.images:
                p.error("--check is a standalone connection check")
            print(f"Codex {probe()} · ChatGPT 로그인 확인 · 이미지 호출 0건")
            return 0
        if not args.source or args.run and not args.out:
            p.error("a JSON input is required, and --run requires --out NEW_FOLDER")
        data = v.load_json(args.source)
        task = from_manifest(data) if args.manifest else g.compile_brief(data)
        path = Path(args.images or Path(args.source).parent).resolve()
        assets = preflight(task, lambda f: input_file(path, f))
        if not args.run:
            print(f"로컬 검수 통과 · {len(task.shots)}컷 · 첨부 {len(assets)}개 · 이미지 호출 0건")
            print(task.text())
            return 0
        records = job(
            task,
            assets,
            args.out,
            on_progress=lambda n, total, name: print(f"{n}/{total} · {name}", flush=True),
        )
        print(f"{len(records)}컷 저장 · 시각 대조 필요 · {Path(args.out) / 'review.jsonl'}")
        return 0
    except (ERROR, ValueError, OSError, RecursionError) as exc:
        print(f"중단 · {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
