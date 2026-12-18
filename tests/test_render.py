"""No external service. Tests use a single-pixel protocol fixture and synthetic JSON events."""

import base64
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import codex_image as app
from scripts import generate as g
from scripts import render as r

PNG64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
PNG = base64.b64decode(PNG64)
THREAD = "01234567-89ab-cdef-0123-456789abcdef"
TURN = "test-turn"
ROOT = Path(__file__).resolve().parents[1]


def load(name):
    return g.v.load_json(str(ROOT / "briefs" / (name + ".json")))


def item(verb="completed", *, thread=THREAD, turn=TURN, **extra):
    data = {"type": "imageGeneration", "status": "completed", "id": "call-01", "result": PNG64, **extra}
    return {"method": "item/" + verb, "params": {"threadId": thread, "turnId": turn, "item": data}}


def end(status="completed"):
    return {
        "method": "turn/completed",
        "params": {"threadId": THREAD, "turn": {"id": TURN, "status": status}},
    }


class ServerTests(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.folder = Path(d.name)
        self.client = app.Client(d.name, timeout=1)
        self.client.home = self.folder

    def run_events(self, *events):
        for event in events:
            self.client.events.put(event)
        self.client.events.put(None)
        return self.client.collect(THREAD, TURN)

    def test_validate_correlation_and_order(self):
        self.assertEqual(
            self.run_events(
                item(thread="other", result="invalid"),
                item(turn="other", result="invalid"),
                item("started"),
                item(),
                end(),
            ),
            PNG,
        )

    def test_events_can_arrive_before_turn_start_returns(self):
        self.client._write = lambda data: None
        for event in [item(), end(), {"id": 1, "result": {"turn": {"id": TURN}}}]:
            self.client.events.put(event)
        self.client.call("turn/start", {})
        self.assertEqual(self.client.collect(THREAD, TURN), PNG)

    def test_bad_events_are_terminal(self):
        for events in (
            [item(status="failed", failure={"message": "429"}), end()],
            [item(), item(id="two"), end()],
            [item(turn="different"), end()],
            [end()],
            [item(), end("failed")],
            [item(type="commandExecution"), end()],
            [item(status="failed")],
            [item("started"), item("started", id="retry")],
            [{"method": "error", "params": {"message": "429", "willRetry": True}}],
            [{"method": "item/tool/requestUserInput", "id": 83}],
            [item(result="")],
            [item(result="!", fileId="unresolved")],
            [item(savedPath="other/file.png")],
        ):
            with self.subTest(reason=str(events)[:65]), self.assertRaises(app.GenerationError):
                self.client = app.Client(self.folder, timeout=1)
                self.client.home = self.folder
                self.run_events(*events)

    def test_only_current_thread_and_call_file_accepted(self):
        directory = self.folder / "generated_images" / THREAD
        directory.mkdir(parents=True)
        correct = directory / "call-01.png"
        correct.write_bytes(PNG)
        other = directory / "recent.png"
        other.write_bytes(PNG)
        self.assertEqual(self.client.read_image({"savedPath": str(correct), "id": "call-01"}, THREAD), PNG)
        for file, thread in [
            (other, THREAD),
            (correct, "wrong-thread"),
            (self.folder / "call-01.png", THREAD),
        ]:
            with self.assertRaises(app.GenerationError):
                self.client.read_image({"savedPath": str(file), "id": "call-01"}, thread)

    def test_hash_order_and_absent_evidence(self):
        self.client.input_hashes = ["a", "b"]
        with self.assertRaises(app.GenerationError):
            self.client.read_image(
                {"inputImages": [{"sha256": "b"}, {"sha256": "a"}], "result": PNG64}, THREAD
            )
        self.client.read_image({"inputImages": [{"sha256": "a"}, {"sha256": "b"}], "result": PNG64}, THREAD)
        self.assertEqual(self.client.input_evidence, "tool_hashes_match")

    def test_reject_key_login_before_model(self):
        calls = []

        def respond(req):
            calls.append(req["method"])
            if "id" in req:
                self.client.events.put(
                    {
                        "id": req["id"],
                        "result": {"codexHome": str(self.folder), "account": {"type": "apiKey"}},
                    }
                )

        self.client._write = respond
        with self.assertRaises(app.GenerationError):
            self.client.connect()
        self.assertEqual(calls, ["initialize", "initialized", "account/read"])

    def test_read_only_provider_messages_and_attachment_order(self):
        files = []
        for i in range(2):
            f = self.folder / f"input-{i}.png"
            f.write_bytes(PNG)
            files.append(f)
        sent = []

        def respond(req):
            sent.append(req)
            result = (
                {
                    "sandbox": {"type": "readOnly"},
                    "approvalPolicy": "never",
                    "modelProvider": "openai",
                    "thread": {"id": THREAD},
                }
                if req["method"] == "thread/start"
                else {"turn": {"id": TURN}}
            )
            self.client.events.put({"id": req["id"], "result": result})
            if req["method"] == "turn/start":
                self.client.events.put(item(inputImages=[{"sha256": hashlib.sha256(PNG).hexdigest()}] * 2))
                self.client.events.put(end())

        self.client._write = respond
        self.assertEqual(self.client.image("문구", files, True), PNG)
        self.assertEqual([m["method"] for m in sent], ["thread/start", "turn/start"])
        params = sent[0]["params"]
        self.assertTrue(params["ephemeral"])
        self.assertEqual(params["sandbox"], "read-only")
        self.assertIn("input-0.png", params["developerInstructions"])
        self.assertEqual([s["path"] for s in sent[1]["params"]["input"][1:]], list(map(str, files)))

    def test_reject_dangerous_session(self):
        with patch.object(
            self.client, "call", return_value={"sandbox": {"type": "dangerFullAccess"}}
        ) as call:
            with self.assertRaises(app.GenerationError):
                self.client.image("safe", [], False)
        self.assertEqual(call.call_count, 1)


class FakeClient:
    version = "local-fixture"

    def __init__(self, directory):
        self.folder = Path(directory)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def image(self, body, inputs, edit):
        if edit and not inputs:
            raise AssertionError("missing source")
        if any(p.parent != self.folder or not p.name.startswith("input-") for p in inputs):
            raise AssertionError("not isolated")
        return PNG


class RenderTests(unittest.TestCase):
    def test_saved_hashes_bind_a_brief_to_its_actual_assets(self):
        data = load("clean-wall")
        expected = r.digest(PNG)
        data["source_sha256"] = {"original.png": expected}
        self.assertIn("original.png", r.preflight(g.compile_brief(data), lambda _: PNG))
        for hashes in ({"other.png": expected}, {"original.png": True}, {}, {"original.png": "0" * 64}):
            with self.assertRaises(g.BriefError):
                r.preflight(g.compile_brief({**data, "source_sha256": hashes}), lambda _: PNG)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name) / "new-run"

    def test_structure_integrity_wrong_type_and_truncation(self):
        self.assertEqual(r.image_info(PNG), ("png", [1, 1]))
        for value in (b"", b"not a png", PNG[:-1], PNG[:16] + b"bad" + PNG[19:], PNG + b"trailing", None):
            with self.assertRaises(r.ERROR):
                r.image_info(value)

    def test_validate_actual_input_size(self):
        plan = g.compile_brief({**load("clean-wall"), "base_size": [200, 300]})
        with self.assertRaises(g.BriefError):
            r.preflight(plan, lambda name: PNG)
        self.assertFalse(self.out.exists())

    def test_wrong_folder_bad_name_and_duplicate_files(self):
        plan = g.compile_brief(load("stone-reference"))
        for name in ("../in.png", "C:\\in.png", "/bad.png", "~/.key", ".", "..", "x\n.png"):
            with self.assertRaises(g.BriefError):
                g.filepath(name, "file")
        with self.assertRaises(r.ERROR):
            r.preflight(plan, lambda name: r.input_file(self.out, name))
        with self.assertRaises(g.BriefError):
            r.preflight(plan, lambda name: PNG)
        data = load("stone-reference")
        data["base"] = "one.png"
        with self.assertRaisesRegex(g.BriefError, "중복"):
            r.preflight(g.compile_brief(data), lambda name: PNG)
        with self.assertRaises(g.BriefError):
            r.preflight(g.compile_brief({**load("library"), "targets": ["generic"]}), lambda name: PNG)

    def test_no_partial_batch_after_provider_failure(self):
        plan = g.compile_brief(load("light-study"))
        counts = []

        class Limited(FakeClient):
            def image(self, *args):
                counts.append("attempt")
                if len(counts) == 2:
                    raise app.GenerationError("429")
                return PNG

        with self.assertRaisesRegex(app.GenerationError, "429"):
            r.job(plan, {}, self.out, factory=Limited)
        self.assertEqual(len(counts), 2)
        self.assertEqual([p.name for p in self.out.glob("*.png")], ["01.png"])
        logs = [
            json.loads(line) for line in (self.out / "review.jsonl").read_text(encoding="utf8").splitlines()
        ]
        self.assertEqual([line["status"] for line in logs], ["needs_visual_review", "stopped"])
        self.assertEqual(logs[0]["flags"], ["aspect_ratio"])
        self.assertNotIn(plan.shots[0].body, str(logs))
        with self.assertRaises(FileExistsError):
            r.job(plan, {}, self.out, factory=FakeClient)

    def test_entire_job_and_no_original_mutation(self):
        plan = g.compile_brief(load("two-elevations"))
        assets = r.preflight(plan, lambda name: PNG)
        records = r.job(plan, assets, self.out, factory=FakeClient)
        self.assertEqual([x["name"] for x in records], ["남측", "동측"])
        self.assertEqual(records[0]["flags"], [])
        self.assertTrue(all((self.out / row["file"]).read_bytes() == PNG for row in records))
        self.assertTrue(all(info["blob"] == PNG for info in assets.values()))

    def test_dry_run_never_starts_a_provider(self):
        with patch.object(app.Client, "__enter__", side_effect=AssertionError("unexpected model call")):
            with (
                patch("sys.argv", ["render.py", str(ROOT / "briefs" / "library.json")]),
                patch("builtins.print"),
            ):
                self.assertEqual(r.main(), 0)
