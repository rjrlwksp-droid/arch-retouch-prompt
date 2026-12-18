"""No provider, saved credentials, or external images are required."""

from __future__ import annotations

import base64
from pathlib import Path
from unittest import TestCase
from unittest.mock import Mock

from scripts import codex_image, scene, render

ROOT = Path(__file__).resolve().parents[1] / "studio" / "lab"


def frame(role, name):
    blob = (ROOT / (name + ".webp")).read_bytes()
    return dict(
        role=role,
        data=base64.b64encode(blob).decode("ascii"),
        sha256=render.digest(blob),
    )


def mood(**kwargs):
    return {
        **dict(
            approved=True,
            kind="mood",
            count=1,
            locks=list(scene.LOCKS),
            images=[frame("original", "courtyard"), frame("mood", "twilight")],
            strength="balanced",
            channels=["light", "air", "interior"],
            protected="the stone roof",
            prompt="soft amber",
        ),
        **kwargs,
    }


class Capture:
    account_pin = "a" * 64
    plan_type = "promax"
    input_evidence = "attachment_order_only"
    used_percent = 26

    def __init__(self):
        self.calls = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def image(self, body, paths, edit):
        self.calls.append(
            (body, paths, edit, [render.digest(f.read_bytes()) for f in paths])
        )
        return (ROOT / "courtyard.webp").read_bytes()


class Scene(TestCase):
    def test_transfer_uses_both_actual_inputs_in_order(self):
        capture = Capture()
        q = mood()
        response = scene.run(q, factory=lambda _: capture, pin=capture.account_pin)
        self.assertEqual(len(capture.calls), 1)
        body, paths, edit, actual = capture.calls[0]
        self.assertEqual(actual, [a["sha256"] for a in q["images"]])
        self.assertFalse(any(p.exists() for p in paths))
        self.assertTrue(edit)
        self.assertEqual(response["mime"], "image/webp")
        self.assertEqual(response["inputs"], actual)
        self.assertEqual(response["usageBefore"], 26)
        self.assertEqual(response["evidence"], "attachment_order_only")
        for word in (
            scene.PRESERVE,
            "SECOND",
            "the stone roof",
            "soft amber",
            "interior luminaires",
        ):
            self.assertIn(word, body)
        self.assertNotIn(scene.CHANNELS["landscape"], body)
        self.assertNotIn(scene.CHANNELS["palette"], body)

    def test_invalid_prompts_never_start(self):
        q = mood()
        inputs = q["images"]
        invalid = [
            dict(approved=False),
            dict(approved=1),
            dict(images=inputs[::-1]),
            dict(images=inputs[:1]),
            dict(images=[inputs[0], dict(inputs[0], role="mood")]),
            dict(images=[inputs[0], dict(inputs[1], sha256="a" * 64)]),
            dict(images=[inputs[0], dict(inputs[1], data="!!")]),
            dict(strength="auto"),
            dict(channels=["light", "light"]),
            dict(channels=["shape"]),
            dict(channels=[]),
            dict(locks=[]),
            dict(locks=list(scene.LOCKS[:3])),
            dict(kind="new"),
            dict(count=3),
            dict(count=True),
        ]
        factory = Mock(side_effect=AssertionError("unexpected call"))
        for change in invalid:
            with self.subTest(keys=list(change)), self.assertRaises(scene.Error):
                scene.run({**q, **change}, factory=factory)
        factory.assert_not_called()

    def test_new_does_not_leak_open_attachments_or_protections(self):
        q = mood(
            kind="new",
            images=[],
            prompt="small library by a river",
            ratio="3:2",
            count=4,
        )
        body, sheet, edit = scene.compose(q, [])
        self.assertFalse(edit)
        self.assertNotIn(q["protected"], body)
        self.assertEqual(sheet, dict(count=4, cols=2, rows=2, ratio="3:2"))
        self.assertIn("ONE borderless contact sheet", body)

    def test_edit_is_single_input(self):
        q = mood(kind="edit")
        q["images"].pop()
        body, sheet, edit = scene.compose(q, scene.assets(q))
        self.assertIsNone(sheet)
        self.assertTrue(edit)
        self.assertIn(scene.PRESERVE, body)
        self.assertNotIn("SECOND", body)
        q["prompt"] = "  "
        with self.assertRaises(scene.Error):
            scene.compose(q, scene.assets(q))

    def test_contact_grid_changes_with_orientation(self):
        a, b = scene.proof((1536, 1024), 6)[0], scene.proof((1024, 1536), 6)[0]
        self.assertEqual((a["cols"], a["rows"]), (b["rows"], b["cols"]))
        self.assertEqual(a["rows"] * a["cols"], 6)
        self.assertGreater(a["rows"], a["cols"])

    def test_full_tile_contract(self):
        q = mood(
            kind="tile",
            images=[frame("tile", "courtyard"), frame("context", "twilight")],
            panel=dict(region=[100, 40, 1636, 1064], pixels=[4000, 3000]),
        )
        files = scene.assets(q)
        body, sheet, edit = scene.compose(q, files)
        self.assertIn("exact CROP", body)
        self.assertIn("100..1636", body)
        self.assertIn("surrounding scene ONLY", body)
        self.assertIsNone(sheet)
        self.assertTrue(edit)
        for bounds in (
            [1, 1, 0, 4],
            [-1, 40, 1636, 1064],
            [0, 0, 1, 1],
            [100, 40, 5000, 1064],
            [100, False, 1636, 1064],
        ):
            with self.subTest(bounds=bounds), self.assertRaises(scene.Error):
                scene.compose({**q, "panel": {**q["panel"], "region": bounds}}, files)
        with self.assertRaises(scene.Error):
            scene.compose({**q, "count": 2}, files)
        with self.assertRaises(scene.Error):
            scene.compose(q, files[::-1])

    def test_account_change_or_non_pro_stops_a_pinned_job(self):
        for plan, pin in (
            ("pro", "b" * 64),
            ("business", "a" * 64),
            ("plus", "a" * 64),
        ):
            c = Capture()
            c.plan_type = plan
            with self.assertRaises(scene.Error):
                scene.run(mood(), factory=lambda _: c, pin=pin)
            self.assertEqual(c.calls, [])

    def test_server_failure_is_terminal(self):
        c = Capture()
        c.image = Mock(side_effect=scene.Error("rate"))
        with self.assertRaises(scene.Error):
            scene.run(mood(), factory=lambda _: c)
        self.assertEqual(c.image.call_count, 1)

    def test_server_reported_hash_mismatch_is_terminal(self):
        c = codex_image.Client(ROOT)
        c.input_hashes = ["first", "second"]
        test = {"result": "YQ=="}
        for observed in (["second", "first"], ["first"], ["first", "changed"]):
            with self.assertRaises(scene.Error):
                c.read_image(
                    {**test, "inputImages": [dict(sha256=x) for x in observed]},
                    "unused",
                )
        c.read_image(
            {**test, "inputImages": [dict(sha256=x) for x in c.input_hashes]}, "unused"
        )
        self.assertEqual(c.input_evidence, "tool_hashes_match")


class Meter(TestCase):
    def test_largest_active_counter_wins(self):
        self.assertEqual(
            codex_image.included_usage(
                dict(primary=dict(usedPercent=22), secondary=dict(usedPercent=94))
            ),
            94,
        )
        self.assertEqual(
            codex_image.included_usage(
                dict(primary=dict(usedPercent=0), credits={"hasCredits": False})
            ),
            0,
        )

    def test_fail_closed_even_if_credits_are_available(self):
        ok = dict(primary=dict(usedPercent=8), credits=dict(hasCredits=True))
        for record in (
            None,
            {},
            dict(primary=None),
            dict(primary={}),
            dict(primary=dict(usedPercent=95)),
            dict(primary=dict(usedPercent=True)),
            dict(primary=dict(usedPercent=float("nan"))),
            dict(primary=dict(usedPercent=-1)),
            dict(primary=dict(usedPercent=101)),
            dict(ok, secondary=dict(usedPercent=99)),
            dict(ok, rateLimitReachedType="weekly"),
            dict(ok, spendControlReached=True),
        ):
            with self.subTest(counter=record), self.assertRaises(scene.Error):
                codex_image.included_usage(record)

    def test_block_before_turn_and_no_fallback(self):
        c = codex_image.Client(ROOT)
        c.plan_type = "promax"
        c.call = Mock(return_value={"rateLimits": {"primary": {"usedPercent": 99}}})
        with self.assertRaises(scene.Error):
            c.image("no turn", [], False)
        c.call.assert_called_once_with("account/rateLimits/read", {})
