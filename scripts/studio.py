#!/usr/bin/env python3
"""Temporary loopback UI. Only a confirmed, single-use render ticket may start a turn."""

from __future__ import annotations

import argparse
import base64
import binascii
import json
import secrets
import sys
import threading
import time
import webbrowser
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __package__:
    from . import generate as g
    from . import render, scene
    from .drafts import compile_drafts
else:
    import generate as g
    import render, scene
    from drafts import compile_drafts

ASSETS = Path(__file__).resolve().parents[1] / "studio"
PUBLIC = {
    "/": ("index.html", "text/html"),
    "/style.css": ("style.css", "text/css"),
    "/app.js": ("app.js", "text/javascript"),
    "/section.svg": ("section.svg", "image/svg+xml"),
}
PUBLIC["/lab/"] = ("lab/index.html", "text/html")
for name in (
    "lab",
    "worker",
    "layout",
    "looks",
    "raster",
    "texture",
    "files",
    "process",
    "engine",
    "reference",
    "detail",
    "workbench",
):
    PUBLIC[f"/lab/{name}.mjs"] = (f"lab/{name}.mjs", "text/javascript")
PUBLIC["/lab/lab.css"] = ("lab/lab.css", "text/css")
PUBLIC["/lab/composer.css"] = ("lab/composer.css", "text/css")
for photo in ("courtyard", "twilight"):
    PUBLIC[f"/lab/{photo}.webp"] = (f"lab/{photo}.webp", "image/webp")
PUBLIC["/lab/srgb.icc"] = ("lab/srgb.icc", "application/vnd.iccprofile")
CAP = 50 * 1024 * 1024


def fingerprint(brief, hashes):
    return render.digest(
        json.dumps([brief, hashes], sort_keys=True, ensure_ascii=False).encode()
    )


def attachment_names(plan):
    return {item["file"] for shot in plan.shots for item in shot.images}


class Studio(ThreadingHTTPServer):
    allow_reuse_address = False

    def __init__(self, destination=None, factory=render.provider.Client):
        self.key = secrets.token_hex(32)
        self.ticket = None
        self.results = {}
        self.turn = threading.Lock()
        self.checking = threading.Lock()
        self.ledger = threading.Lock()
        self.destination = Path(destination or Path.home() / "ArchRetouch")
        self.factory = factory
        self.activity = time.monotonic()
        self.closed = False
        super().__init__(("127.0.0.1", 0), Handler)
        self.host = f"127.0.0.1:{self.server_port}"
        self.origin = "http://" + self.host
        self.url = self.origin + "/#" + self.key

    def preview(self, payload):
        with self.ledger:
            self.ticket = None
        data = payload.get("brief")
        count = payload.get("drafts", 1)
        plan, sheet = compile_drafts(data, count)
        hashes = payload.get("hashes", {})
        g.require(isinstance(hashes, dict), "첨부 목록을 확인하세요.")
        needed = attachment_names(plan)
        g.require(set(hashes) <= needed, "사용하지 않은 첨부가 있습니다.")
        g.require(
            not plan.source_sha256 or plan.source_sha256 == hashes,
            "저장된 첨부와 현재 이미지가 다릅니다.",
        )
        ready = (
            set(hashes) == needed
            and g.DEFAULT_TARGET in plan.targets
            and all(isinstance(x, str) and len(x) == 64 for x in hashes.values())
        )
        key = secrets.token_hex(24) if ready else None
        with self.ledger:
            self.ticket = (
                (key, fingerprint([data, count], hashes), time.monotonic())
                if ready
                else None
            )
        return dict(
            plan=plan.preview(),
            ticket=key,
            missing=sorted(needed - set(hashes)),
            manifest=plan.manifest,
            sheet=sheet,
        )

    def generate(self, payload):
        key = payload.get("ticket")
        g.require(
            isinstance(key, str) and payload.get("confirm") is True,
            "먼저 생성할 문안을 확인하세요.",
        )
        with self.ledger:
            ticket = self.ticket
            g.require(
                ticket and secrets.compare_digest(key, ticket[0]),
                "이미 실행했거나 변경된 요청입니다.",
            )
            self.ticket = None
        g.require(
            time.monotonic() - ticket[2] < 900,
            "확인 유효 시간이 지나 문안을 다시 확인해야 합니다.",
        )
        data, files = payload.get("brief"), payload.get("files")
        count = payload.get("drafts", 1)
        plan, sheet = compile_drafts(data, count)
        g.require(
            isinstance(files, dict) and set(files) == attachment_names(plan),
            "검수한 첨부 목록과 다릅니다.",
        )

        def fetch(name):
            value = files[name]
            g.require(
                isinstance(value, str) and len(value) <= 4 * render.MAX_INPUT // 3 + 4,
                "각 이미지는 25 MiB까지 열 수 있습니다.",
            )
            return base64.b64decode(value, validate=True)

        # Attachment shape/locks apply to one approved view, independently of sheet margins.
        assets = render.preflight(g.compile_brief(data) if sheet else plan, fetch)
        g.require(
            sum(len(item["blob"]) for item in assets.values()) <= CAP,
            "첨부 합계는 50 MiB까지 가능합니다.",
        )
        fingerprint_now = fingerprint(
            [data, count], {k: val["sha256"] for k, val in assets.items()}
        )
        g.require(
            secrets.compare_digest(fingerprint_now, ticket[1]),
            "미리 본 문안과 이미지가 달라졌어요. 다시 확인하세요.",
        )
        ident = datetime.now().strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(4)
        out = self.destination / ident
        try:
            records = render.job(plan, assets, out, factory=self.factory, sheet=sheet)
        except (OSError, render.ERROR) as exc:
            message = (
                str(exc)
                if isinstance(exc, render.ERROR)
                else "로컬 실행 또는 저장이 실패했습니다."
            )
            if out.exists():
                message += f" 진행 기록은 {out}에 있습니다."
            raise render.ERROR(message) from None
        for meta in records:
            key = secrets.token_hex(16)
            self.results[key] = (out / meta["file"], meta["sha256"])
            meta["handle"] = key
        return {"folder": str(out), "records": records, "sheet": sheet}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Never log paths, tokens, approved briefs or file names.

    def setup(self):
        super().setup()
        self.connection.settimeout(45)

    def send(self, status, content, kind="application/json"):
        if isinstance(content, dict):
            content = json.dumps(content, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header(
            "Content-Type",
            kind + ("; charset=utf-8" if not kind.startswith("image/") else ""),
        )
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; "
            "base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        )
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        route = self.path.split("?", 1)[0]
        if self.headers.get("Host") != self.server.host or route not in PUBLIC:
            return self.send(404, {})
        file, kind = PUBLIC[route]
        self.send(200, (ASSETS / file).read_bytes(), kind)

    def do_POST(self):
        s = self.server
        if (
            self.headers.get("Host") != s.host
            or self.headers.get("Origin") != s.origin
            or not secrets.compare_digest(
                self.headers.get("X-Arch-Token", "").encode(), s.key.encode()
            )
            or self.headers.get_content_type() != "application/json"
        ):
            return self.send(
                403,
                {
                    "error": "이 창의 연결이 만료되었습니다. 스튜디오를 다시 열어 주세요."
                },
            )
        lock = None
        try:
            limit = (
                70 * 1024 * 1024
                if self.path in {"/api/create", "/api/scene"}
                else 1024 * 1024
            )
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= limit or self.headers.get("Transfer-Encoding"):
                return self.send(413, {"error": "입력 크기를 확인하세요."})
            raw = self.rfile.read(length)
            payload = json.loads(
                raw,
                object_pairs_hook=g.v.unique_object,
                parse_constant=g.v.reject_constant,
            )
            if not isinstance(payload, dict):
                return self.send(400, {"error": "작업 형식을 확인하세요."})
            # A read-only login probe must never interrupt a large upload.
            if self.path in {"/api/create", "/api/probe", "/api/scene"}:
                gate = s.checking if self.path == "/api/probe" else s.turn
                if not gate.acquire(blocking=False):
                    return self.send(409, {"error": "이미 실행 중입니다."})
                lock = gate
            s.activity = time.monotonic()
            if self.path == "/api/catalog":
                result = g.a.catalog()
            elif self.path == "/api/infer":
                inferred, look, cue = g.a.infer(
                    g.phrase(payload.get("text"), "요청", 2400)
                )
                result = dict(scene=inferred, look=look, cue=cue)
            elif self.path == "/api/preview":
                result = s.preview(payload)
            elif self.path == "/api/import":
                brief = json.loads(
                    payload.get("content", ""),
                    object_pairs_hook=g.v.unique_object,
                    parse_constant=g.v.reject_constant,
                )
                g.compile_brief(brief)
                result = {"brief": brief}
            elif self.path == "/api/probe":
                result = {"version": render.probe()}
            elif self.path == "/api/create":
                result = s.generate(payload)
            elif self.path == "/api/scene":
                result = scene.run(payload, factory=s.factory)
            elif self.path == "/api/result":
                record = s.results.get(payload.get("handle"))
                if not record:
                    return self.send(404, {})
                path, sha = record
                if (
                    path.is_symlink()
                    or path.stat().st_size > render.provider.MAX_RESULT
                ):
                    return self.send(403, {})
                content = path.read_bytes()
                if render.digest(content) != sha:
                    return self.send(409, {})
                kind = {
                    ".jpg": "image/jpeg",
                    ".webp": "image/webp",
                    ".png": "image/png",
                }[path.suffix]
                return self.send(200, content, kind)
            elif self.path == "/api/close" and not s.turn.locked():
                s.closed = True
                result = {"closed": True}
            else:
                return self.send(404, {})
            self.send(200, result)
        except (g.BriefError, render.ERROR) as exc:
            self.send(400, {"error": str(exc)})
        except (
            ValueError,
            TypeError,
            RecursionError,
            binascii.Error,
            KeyError,
            AttributeError,
        ):
            self.send(400, {"error": "입력 형식 또는 첨부 파일을 확인하세요."})
        except (ConnectionError, TimeoutError):
            pass
        except OSError:
            self.send(400, {"error": "로컬 파일 또는 Codex 연결을 확인하세요."})
        finally:
            if lock:
                s.activity = time.monotonic()
                lock.release()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--no-browser",
        action="store_true",
        help="print the private URL without opening a tab",
    )
    p.add_argument(
        "--self-check",
        action="store_true",
        help="verify bundled assets and a local brief, then exit",
    )
    p.add_argument(
        "--check-codex", action="store_true",
        help="check the current local ChatGPT sign-in without starting an image request",
    )
    args = p.parse_args()
    if args.check_codex:
        try:
            return 0 if render.probe() else 4
        except (render.ERROR, OSError, TimeoutError):
            return 4
    with Studio() as server:
        if args.self_check:
            for file, _ in PUBLIC.values():
                if not (ASSETS / file).is_file():
                    return 2
            demo = server.preview(
                {"brief": {"mode": "new", "brief": "도서관 로비 야경"}}
            )
            shot = demo["plan"]["shots"][0]
            return 0 if (shot["scene"], shot["look"]) == ("interior", "night") else 3
        server.timeout = 1
        start_url = server.url.replace("/#", "/lab/#")
        if args.no_browser or not webbrowser.open_new_tab(start_url):
            if sys.stdout is None:
                if not args.no_browser:
                    raise RuntimeError("기본 웹 브라우저를 지정한 뒤 다시 실행해 주세요.")
                return 5
            print(start_url, flush=True)
        try:
            while not server.closed and (
                server.turn.locked() or time.monotonic() - server.activity < 1800
            ):
                server.handle_request()
        except KeyboardInterrupt:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
