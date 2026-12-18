"""No real provider. Verify single-sheet planning, authority binding and the portable asset set."""

import json
import tempfile
import unittest
from pathlib import Path

from scripts import generate as g
from scripts import studio
from scripts.drafts import compile_drafts
from tests.test_render import PNG, PNG64, FakeClient, load, r


class DraftTests(unittest.TestCase):
    def test_plain_preserves_every_original_field(self):
        for name in ("library", "light-study", "two-elevations", "clean-wall"):
            doc = load(name)
            self.assertEqual(compile_drafts(doc), (g.compile_brief(doc), None))

    def test_transpose_draft_frames(self):
        for ratio, grid in [("16:9", (2, 3)), ("9:16", (3, 2))]:
            doc = {"mode": "new", "brief": "중정이 있는 나무 로비", "ratio": ratio}
            plan, sheet = compile_drafts(doc, 6)
            self.assertEqual((sheet["cols"], sheet["rows"]), grid)
            self.assertIn(g.compile_brief(doc).shots[0].body, plan.shots[0].body)
            self.assertEqual(sheet["frame"], ratio)
            self.assertEqual(len(plan.shots), 1)

    def test_proof_never_bypasses_edit_locks_or_shape(self):
        doc = load("clean-wall")
        with self.assertRaises(g.BriefError):
            compile_drafts(doc, 4)
        doc["base_size"] = [975, 1597]
        plan, sheet = compile_drafts(doc, 4)
        self.assertEqual(sheet["frame"], "975:1597")
        self.assertEqual(plan.manifest, g.compile_brief(doc).manifest)
        doc["locks"] = []
        with self.assertRaises(g.BriefError):
            compile_drafts(doc, 4)

    def test_refuse_multi_view_and_bad_counts(self):
        for name in ("two-elevations", "light-study", "housing"):
            with self.assertRaises(g.BriefError):
                compile_drafts(load(name), 4)
        for count in [0, -1, None, True, False, 1.0, "4", [], 3, 500]:
            with self.assertRaises(g.BriefError):
                compile_drafts(load("library"), count)

    def test_ticket_bound_to_draft_count_and_hash(self):
        with (
            tempfile.TemporaryDirectory() as d,
            studio.Studio(Path(d) / "runs", factory=FakeClient) as server,
        ):
            doc = dict(load("clean-wall"), base_size=[1, 1])
            inputs = {"brief": doc, "hashes": {"original.png": r.digest(PNG)}, "drafts": 6}
            key = server.preview(inputs)["ticket"]
            args = {
                "brief": doc,
                "files": {"original.png": PNG64},
                "drafts": 4,
                "confirm": True,
                "ticket": key,
            }
            with self.assertRaises(g.BriefError):
                server.generate(args)
            self.assertFalse(server.destination.exists())
            args.update(ticket=server.preview(inputs)["ticket"], drafts=6)
            response = server.generate(args)
            self.assertEqual(len(response["records"]), 1)
            self.assertEqual(response["sheet"]["count"], 6)
            log = json.loads((Path(response["folder"]) / "review.jsonl").read_text(encoding="utf8"))
            self.assertEqual(log["draft_sheet"], response["sheet"])
            self.assertEqual(log["input_sha256"], [r.digest(PNG)])
            with self.assertRaises(g.BriefError):
                server.generate(args)

    def test_portable_view_is_self_contained(self):
        files = {name[0] for name in studio.PUBLIC.values()}
        for module in (studio.ASSETS / "lab").iterdir():
            if module.suffix in {".mjs", ".html", ".css", ".icc"}:
                self.assertIn("lab/" + module.name, files)
        self.assertFalse(any(".." in name for name in files))
