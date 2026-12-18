"""Read pinned upstream examples strictly as inert UTF-8 data. No network or code execution."""
import hashlib
from pathlib import Path
import re
import unittest

from scripts.architecture import DATA


class TestSource(unittest.TestCase):
    def source(self, name, oid):
        root = Path(__file__).resolve().parent / "upstream" / "gongnyang"
        body = (root / name).read_bytes().replace(b"\r\n", b"\n")
        header = b"blob " + str(len(body)).encode("ascii") + b"\0"
        self.assertEqual(hashlib.sha1(header + body, usedforsecurity=False).hexdigest(), oid)
        return body.decode("utf-8")

    def test_all_nine_architectural_palettes_match_the_upstream_order(self):
        source = self.source("look-presets.md", "6ad21984126b072817858c6c64f649ef37ccb9d6")
        groups = re.findall(r"^## (L\d+) .+?\n.*?^- 팔레트: ([^\n]+)", source, flags=re.M | re.S)
        self.assertEqual(len(groups), 9)
        self.assertEqual(
            [(code, re.findall(r"#[0-9A-F]{6}", line)) for code, line in groups],
            [(entry["code"], entry["colors"]) for entry in DATA["palettes"]],
        )

    def test_selected_terms_are_literal_upstream_phrases(self):
        source = self.source("photo-vocab.md", "33dd02a7a2bccd6145434d0aa347a745e3de28b7")
        self.assertTrue(DATA["photo"])
        for phrase in DATA["photo"].values():
            self.assertIn(phrase, source)
