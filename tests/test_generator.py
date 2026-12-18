"""Pure, offline regression cases for the brief compiler. No model calls."""

import copy
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts import architecture as a
from scripts import generate as g
from scripts import render
from scripts import validate_prompt as v

ROOT = Path(__file__).resolve().parents[1]


def example(stem="clean-wall"):
    return v.load_json(str(ROOT / "briefs" / (stem + ".json")))


def new(text, **options):
    return g.compile_brief(dict(mode="new", brief=text, **options))


class TestConcept(unittest.TestCase):
    def test_building_type_suggestions_remain_at_the_right_scale(self):
        self.assertIn("지붕 아래 그늘", new("축구 경기장 조감도").text())
        self.assertIn("세대 모듈", new("수변 공동주택 조감도").text())
        self.assertNotIn("책상 높이", new("도서관 독서실이 있는 건물 외관").text())
        self.assertIn("읽는 눈높이", new("중정을 향한 도서관 실내 독서 공간").text())
        self.assertEqual(new("아파트 정면 입면도").shots[0].scene, "elevation")
        self.assertEqual(new("공동주택 배치도").shots[0].scene, "plan")

    def test_published_briefs_and_edit_roundtrips(self):
        for file in (ROOT / "briefs").glob("*.json"):
            with self.subTest(file=file.name):
                result = g.compile_brief(example(file.stem))
                self.assertTrue(result.shots)
                if result.mode == "edit":
                    self.assertEqual(v.validate(result.manifest, realism=True), [])
                    self.assertEqual(render.from_manifest(result.manifest).text(), result.text())
                else:
                    self.assertIsNone(result.manifest)
                    self.assertNotIn("이미지 1", result.text())
                for shot in result.shots:
                    self.assertEqual(len(set(shot.checks)), 3)

    def test_shot_and_light_are_independent(self):
        for text, scene, look in [
            ("한밤의 계단식 도서관 로비", "interior", "night"),
            ("백색 모형으로 본 주거동", "model", "white"),
            ("동선 다이어그램", "diagram", "drawing"),
            ("강변 타워의 드론 조감도", "aerial", "neutral"),
            ("석재 접합부 상세 컷", "detail", "material"),
            ("공원과 산책로의 블루 아워", "landscape", "blue"),
            ("오피스텔의 맑은 날", "tower", "sun"),
            ("정면 입면도", "elevation", "drawing"),
            ("평면도", "plan", "drawing"),
            ("야경 말고 흐린 날 석재 외관", "street", "overcast"),
            ("A soft overcast aerial of housing", "aerial", "overcast"),
            ("A warm lobby at night", "interior", "night"),
        ]:
            with self.subTest(text=text):
                s = new(text).shots[0]
                self.assertEqual((s.scene, s.look), (scene, look))
                self.assertIn(text, s.body)
                self.assertNotIn("화면비", s.body)

    def test_material_vocabulary_is_optional_and_scoped(self):
        self.assertIn("부재의 긴 방향", new("목재 로비").text())
        self.assertNotIn("주위 풍경", new("유리 없는 외관").text())
        self.assertNotIn("주위 풍경", new("백색 모형으로 본 유리 타워").text())
        self.assertNotIn("나무결", new("목재 다이어그램").text())
        self.assertIn("반사 폭", new("고급스러운 로비").text())
        self.assertNotIn("스테인", new("깨끗한 미술관").text())
        self.assertNotIn("#", new("도서관").text())
        self.assertIn("soft diffuse", new("흐린 날 외관", photo_terms=True).text().lower())
        for key, p in a.PALETTES.items():
            self.assertIn(p["colors"][0], new("광장", palette=key).text())
        self.assertEqual(len(a.PALETTES), 9)

    def test_human_wording_beats_rules(self):
        for text in (
            "더러운 물자국만 줄여줘",
            "폐허 같아",
            "오염을 약하게",
            "물때를 닦아 줘",
            "얼룩을 지워줘",
            "빗자국을 옅게",
            "벽을 깨끗하게",
        ):
            self.assertEqual(a.infer(text)[2], "clean", text)
        self.assertNotEqual(a.infer("스테인리스 표면")[2], "weather")
        self.assertEqual(a.infer("물때의 사용 흔적을 추가")[2], "weather")

    def test_compare_only_one_axis_changes(self):
        data = example("light-study")
        r = g.compile_brief(data)
        self.assertEqual([s.look for s in r.shots], ["sun", "overcast", "blue"])
        self.assertEqual(len({s.body.replace(a.LOOKS[s.look].direction, "") for s in r.shots}), 1)
        data["compare"] = {"axis": "palette", "values": ["L1", "L2"]}
        r = g.compile_brief(data)
        self.assertEqual(len({s.look for s in r.shots}), 1)
        for index, key in enumerate(("L1", "L2")):
            self.assertIn(a.PALETTES[key]["colors"][0], r.shots[index].body)
        for bad in (
            {"axis": "look", "values": ["sun", "sun"]},
            {"axis": "palette", "values": ["L1"]},
            {"axis": "look", "values": ["sun", "wrong"]},
            {"axis": "scene", "values": ["street", "tower"]},
        ):
            with self.assertRaises(g.BriefError):
                g.compile_brief({**data, "compare": bad})
        with self.assertRaises(g.BriefError):
            g.compile_brief({**example("light-study"), "brief": "야경 외관"})
        with self.assertRaises(g.BriefError):
            g.compile_brief({**data, "palette": "L3"})

    def test_unapproved_or_ambiguous_inputs(self):
        for row in [
            {},
            {"mode": "new", "brief": " "},
            {"mode": "edit", "brief": "현관"},
            {"brief": "외관", "mode": "new", "edited": True},
            {"brief": "야경과 정오를 한 장에", "mode": "new"},
            {"brief": "평면도", "mode": "new", "look": "night"},
            {"brief": "백색 모형", "mode": "new", "palette": "L6"},
            {"brief": "자료 {{내용}}", "mode": "new"},
            {"brief": "원본을 편집해줘", "mode": "new"},
            {"brief": "첨부 사진처럼 해줘", "mode": "new"},
            {"brief": "이미지 2의 석재", "mode": "new"},
            {"brief": "외관", "mode": "new", "ratio": "0:0"},
            {"brief": "16:9 건물", "mode": "new", "ratio": "9:16"},
            {"brief": "외관", "mode": "new", "targets": ["bad-target"]},
            {"mode": "new", "views": [{"name": "A", "brief": "하나"}, {"name": "Ａ", "brief": "둘"}]},
            {
                "mode": "new",
                "identity": "목재",
                "views": [{"name": "A", "identity": "유리", "brief": "a"}, {"name": "B", "brief": "b"}],
            },
        ]:
            with self.subTest(case=row), self.assertRaises(g.BriefError):
                g.compile_brief(row)
        self.assertEqual(new("화면비 4:5 도서관").shots[0].ratio, "4:5")
        self.assertIsNone(new("18:30 로비").shots[0].ratio)

    def test_artistic_model_and_plan_skip_photographic_noise(self):
        for t in ("건축 모형", "배치도", "동선 도해"):
            p = new(t).text()
            self.assertNotIn("하늘", p)
            self.assertNotIn("얼룩", p)
            self.assertNotIn("렌즈", p)


class TestBoundedEdit(unittest.TestCase):
    def test_global_protection_and_geometry_mutations_are_rejected(self):
        for area in ("전체 화면", "모든 수직 외벽"):
            data = example()
            data["protect"].append(area)
            with self.assertRaises(g.BriefError):
                g.compile_brief(data)
        for request in ("창문을 두 개 추가해", "기둥을 철거해", "move the window"):
            data = example()
            data["edits"][0]["request"] = request
            with self.assertRaises(g.BriefError):
                g.compile_brief(data)

    def test_missing_basics_fail_closed(self):
        for key in ("base", "edits", "locks", "protect"):
            data = example()
            del data[key]
            with self.subTest(key=key), self.assertRaises(g.BriefError):
                g.compile_brief(data)
        for domain in g.LOCKS:
            d = example()
            d["locks"].remove(domain)
            with self.assertRaises(g.BriefError):
                g.compile_brief(d)
        for key in ("cue", "scope", "request", "reference"):
            d = example()
            del d["edits"][0][key]
            with self.assertRaises(g.BriefError):
                g.compile_brief(d)

    def test_roles_and_protection(self):
        for change in (
            {"cue": "weather"},
            {"scope": "유리"},
            {"reference": "오른쪽 흰 건물의 수직 외벽"},
            {"request": "창호 위치를 옮겨줘"},
            {"request": "이미지 2를 따라줘"},
            {"use": ["absent.png"]},
        ):
            d = example()
            d["edits"][0].update(change)
            with self.subTest(change=change), self.assertRaises(g.BriefError):
                g.compile_brief(d)
        for change in (
            {"role": "lighting"},
            {"role": "geometry-reference"},
            {"file": "approved.jpg"},
            {"role": "original"},
            {"file": "../other.png"},
            {"note": "형상을 그대로 복사한다."},
        ):
            d = example("stone-reference")
            d["references"][0].update(change)
            with self.subTest(change=change), self.assertRaises(g.BriefError):
                g.compile_brief(d)
        d = example("stone-reference")
        del d["edits"][0]["use"]
        with self.assertRaises(g.BriefError):
            g.compile_brief(d)

    def test_all_corrections_and_scales(self):
        for cue in a.CUES:
            for scale in a.SCALES:
                data = example()
                data["edits"][0].update(
                    cue=cue, scale=scale, request="기존 경계 안에서만 지정한 효과를 적용한다."
                )
                result = g.compile_brief(data)
                self.assertEqual(v.validate(result.manifest), [])
                self.assertIn(a.CUES[cue].method, result.text())
                if cue != "local":
                    self.assertEqual(result.manifest["realism"][0]["scale"], scale)

    def test_manifest_integrity(self):
        d = g.compile_brief(example()).manifest
        d["prompts"]["generic"]["body"] += " 지붕을 바꾼다."
        self.assertTrue(v.validate(d))
        d = g.compile_brief(example("two-elevations")).manifest
        self.assertFalse(v.validate(d))
        for op in ("mismatch", "override", "incomplete"):
            broken = copy.deepcopy(d)
            if op == "mismatch":
                broken["views"]["남측"] = "east.png"
            elif op == "override":
                broken["manifests"]["동측"]["conditions"][0]["confirmed_text"] = "다른 승인"
            else:
                del broken["manifests"]["남측"]
            self.assertTrue(v.validate(broken))
        with self.assertRaises(g.BriefError):
            g.compile_brief({**example("two-elevations"), "shared_condition_ids": ["edit1"]})

    def test_reframe_requires_a_grounded_approval(self):
        d = dict(example(), base_size=[1600, 1000])
        for out in [
            {"aspect_ratio": "9:16"},
            {"aspect_ratio": "original", "size": [111, 150]},
            {"aspect_ratio": "9:16", "reframe": "잘라줘"},
            {"aspect_ratio": "9:16", "reframe": "원본 화면비 유지, 9:16으로"},
            {"aspect_ratio": "9:16", "reframe": "9:16으로", "size": [32, 18]},
        ]:
            with self.assertRaises(g.BriefError):
                g.compile_brief({**d, "output": out})
        d["output"] = {"aspect_ratio": "9:16", "reframe": "중앙부를 9:16으로 잘라낸다.", "size": [900, 1600]}
        result = g.compile_brief(d)
        self.assertIn("900×1600", result.text())
        self.assertNotIn("원본의 프레이밍과 화면비를 유지", result.text())
        self.assertFalse(v.validate(result.manifest))

    def test_emit_only_after_whole_set_passes_and_never_clobber(self):
        with tempfile.TemporaryDirectory() as tmp:
            doc = example("two-elevations")
            dest = Path(tmp) / "review.json"

            def run():
                return subprocess.run(
                    [
                        sys.executable,
                        "-X",
                        "utf8",
                        str(ROOT / "scripts/generate.py"),
                        "--brief",
                        "-",
                        "--format",
                        "manifest",
                        "--out",
                        str(dest),
                    ],
                    input=json.dumps(doc),
                    capture_output=True,
                    text=True,
                    encoding="utf8",
                )

            doc["views"][1]["base"] = ""
            self.assertNotEqual(run().returncode, 0)
            self.assertFalse(dest.exists())
            doc["views"][1]["base"] = "east.png"
            self.assertEqual(run().returncode, 0)
            self.assertFalse(v.validate(v.load_json(str(dest))))
            prior = dest.read_bytes()
            self.assertNotEqual(run().returncode, 0)
            self.assertEqual(prior, dest.read_bytes())
