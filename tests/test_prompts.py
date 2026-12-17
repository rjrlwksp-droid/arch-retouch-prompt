"""Run from the repository root with python -m unittest discover -s tests."""
import copy
import json
import subprocess
import sys
import unittest
from pathlib import Path
from scripts.validate_prompt import validate

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "examples"


def read(filename="generic.json"):
    return json.loads((EXAMPLES / filename).read_text(encoding="utf-8"))


class TestPrompts(unittest.TestCase):
    def test_examples(self):
        for example in EXAMPLES.glob("*.json"):
            with self.subTest(filename=example.name):
                errors = validate(read(example))
                if example.name == "missing-domain.json":
                    self.assertIn("required condition domain missing: openings", errors)
                else:
                    self.assertEqual(errors, [])

    def test_emit_returns_only_requested_text(self):
        data = read()
        result = subprocess.run(
            [sys.executable, "-X", "utf8", str(ROOT / "scripts/validate_prompt.py"),
             "-", "--realism", "--emit", "generic"],
            input=json.dumps(data), text=True, capture_output=True, encoding="utf-8",
            check=True,
        )
        self.assertEqual(result.stdout.rstrip(), data["prompts"]["generic"]["body"])

    def test_protection_must_be_present_in_body(self):
        data = read()
        text = data["conditions"][0]["prompt_text"]
        prompt = data["prompts"]["generic"]
        prompt["body"] = prompt["body"].replace(text, "")
        self.assertTrue(validate(data))

    def test_competing_instructions(self):
        data = read()
        change = copy.deepcopy(data["conditions"][0])
        change.update(id="conflict", decision="change", scope=" " + change["scope"])
        data["conditions"].append(change)
        data["prompts"]["generic"]["condition_ids"].append(change["id"])
        self.assertTrue(any("condition conflict" in e for e in validate(data)))

    def test_wrong_types_and_incomplete_data(self):
        for bad in (None, {}, [], 5, True):
            for field in ("domain", "decision"):
                with self.subTest(bad=bad, field=field):
                    data = read()
                    next(c for c in data["conditions"] if c["id"] == "bounce")[field] = bad
                    self.assertTrue(validate(data, realism=True))
        data = read()
        data["realism"][0]["protect"] = "bounce"
        self.assertTrue(validate(data))
        data = read()
        data["unresolved"] = ["window finish"]
        self.assertTrue(validate(data))


if __name__ == "__main__":
    unittest.main()
