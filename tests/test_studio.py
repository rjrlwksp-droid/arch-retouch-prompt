"""Local browser boundary tests. No Codex account, browser, or external network required."""

import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

from scripts import studio
from tests.test_render import PNG, PNG64, FakeClient, load, r


class TestStudio(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.output = Path(folder.name) / "out"
        self.s = studio.Studio(self.output, factory=FakeClient)
        self.thread = threading.Thread(
            target=self.s.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True
        )
        self.thread.start()
        self.addCleanup(self.stop)
        self.data = load("clean-wall")
        self.headers = {
            "Content-Type": "application/json",
            "X-Arch-Token": self.s.key,
            "Origin": self.s.origin,
        }

    def stop(self):
        self.s.shutdown()
        self.s.server_close()
        self.thread.join(1)

    def call(self, path, data=None, headers=None, method="POST"):
        conn = http.client.HTTPConnection("127.0.0.1", self.s.server_port, timeout=5)
        try:
            conn.request(
                method,
                path,
                json.dumps(data) if data is not None else None,
                headers if headers is not None else self.headers,
            )
            reply = conn.getresponse()
            payload = reply.read()
            if "application/json" in reply.getheader("Content-Type", ""):
                payload = json.loads(payload)
            return reply.status, payload
        finally:
            conn.close()

    def ticket(self):
        code, out = self.call("/api/preview", {"brief": self.data, "hashes": {"original.png": r.digest(PNG)}})
        self.assertEqual(code, 200)
        self.assertTrue(out["ticket"])
        return dict(ticket=out["ticket"], confirm=True, brief=self.data, files={"original.png": PNG64})

    def test_static_files_hide_credentials(self):
        for path in studio.PUBLIC:
            code, content = self.call(path, method="GET")
            self.assertEqual(code, 200)
            self.assertNotIn(self.s.key.encode(), content)
        for path in ("/../SKILL.md", "/api/create", "/private", "/.git/config"):
            self.assertEqual(self.call(path, method="GET")[0], 404)

    def test_deny_foreign_origin_host_and_absent_token(self):
        for field, value in [
            ("Origin", "http://example.invalid"),
            ("Host", "localhost:80"),
            ("X-Arch-Token", "no"),
            ("Content-Type", "text/plain"),
        ]:
            self.assertEqual(self.call("/api/catalog", {}, {**self.headers, field: value})[0], 403)
        self.assertEqual(self.call("/api/catalog", {}, {})[0], 403)

    def test_input_and_ticket_are_bound(self):
        x = self.ticket()
        x["brief"]["name"] = "다른 컷"
        self.assertEqual(self.call("/api/create", x)[0], 400)
        x = self.ticket()
        x["files"]["another.png"] = PNG64
        self.assertEqual(self.call("/api/create", x)[0], 400)
        self.assertFalse(self.output.exists())

    def test_bad_preview_also_expires_earlier_ticket(self):
        x = self.ticket()
        self.assertEqual(self.call("/api/preview", {"brief": {"mode": "new"}})[0], 400)
        self.assertEqual(self.call("/api/create", x)[0], 400)

    def test_project_import_cannot_invoke_a_provider(self):
        self.assertEqual(self.call("/api/import", {"content": json.dumps(self.data)})[1]["brief"], self.data)
        self.assertEqual(self.call("/api/import", {"content": '{"mode":"new","mode":"edit"}'})[0], 400)
        self.assertFalse(self.output.exists())

    def test_used_stale_expired_and_missing_file(self):
        x = self.ticket()
        self.ticket()
        self.assertEqual(self.call("/api/create", x)[0], 400)
        x = self.ticket()
        self.s.ticket = (*self.s.ticket[:2], -1000)
        self.assertEqual(self.call("/api/create", x)[0], 400)
        x = self.ticket()
        x["confirm"] = False
        self.assertEqual(self.call("/api/create", x)[0], 400)
        code, reply = self.call("/api/preview", {"brief": self.data})
        self.assertEqual(code, 200)
        self.assertIsNone(reply["ticket"])
        self.assertFalse(self.output.exists())

    def test_render_once_and_read_only_its_result(self):
        x = self.ticket()
        code, result = self.call("/api/create", x)
        self.assertEqual(code, 200)
        self.assertEqual(self.call("/api/create", x)[0], 400)
        handle = result["records"][0]["handle"]
        self.assertEqual(self.call("/api/result", {"handle": handle}), (200, PNG))
        self.assertEqual(self.call("/api/result", {"handle": "../config.json"})[0], 404)
        saved = Path(result["folder"]) / "01.png"
        saved.write_bytes(PNG + b"modified")
        self.assertEqual(self.call("/api/result", {"handle": handle})[0], 409)

    def test_do_not_start_or_close_during_generation(self):
        with self.s.turn:
            self.assertEqual(self.call("/api/create", self.ticket())[0], 409)
            self.assertNotEqual(self.call("/api/close", {})[0], 200)
            self.assertFalse(self.s.closed)

    def test_unsupported_target_and_missing_approval_do_not_receive_a_ticket(self):
        data = {**load("library"), "targets": ["generic"]}
        self.assertIsNone(self.call("/api/preview", {"brief": data})[1]["ticket"])
        self.data["locks"] = []
        self.assertEqual(self.call("/api/preview", {"brief": self.data})[0], 400)
        self.assertFalse(self.output.exists())
