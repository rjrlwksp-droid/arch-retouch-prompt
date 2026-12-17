# arch-retouch-prompt

[한국어](README.md)

This skill diagnoses architectural renders, interiors, aerial views, night scenes, and diagrams, then produces retouch prompts that preserve the underlying design. It helps architects and designers refine light, materials, grounding, and weathering while keeping massing, openings, facade elements, and viewpoint intact.

No direct image generator comes in this repository. It provides prompt guidance, structural validation, and optional measurement scripts.

## Key Capabilities

- Visual diagnosis with grounded hypotheses
- Geometry-preserving retouch prompts for local and global edits
- Realism criteria tailored to distant aerials, close-ups, and interiors
- Preservation of intentional white models, diagrams, and stylized views
- Structural validation and clean paste-ready prompt emission

## Documentation

Reading and applying the written guidelines requires no Python.

- [SKILL.md](SKILL.md) workflow and decision rules
- [USE_CASES.md](USE_CASES.md) three practical Korean input and response examples
- [references/realism.md](references/realism.md) realism principles and symptom checks
- [references/urban-realism.md](references/urban-realism.md) urban aerial and exterior realism criteria
- [references/rules.md](references/rules.md) rules for materials, glass, light, grounding, and local edits
- [references/examples.md](references/examples.md) validation JSON schema and worked examples
- [references/render-evidence.md](references/render-evidence.md) interpreting before-and-after measurements
- [examples/generic.json](examples/generic.json) baseline realism validation example

## Getting Started

### 1. Standalone Text Method

You can read [SKILL.md](SKILL.md) and the reference files directly and write prompts for your preferred image tool without installing anything. Copy the sample request below to start right away.

```text
Review the attached lobby render and write a retouch prompt that softens only the blocked shadow on the white wall under the stairs. Keep the walls, floor, ceiling, columns, openings, and viewpoint unchanged, and add only subtle warm bounce light from the sunlit wood floor near the left window onto the lower wall.
```

### 2. Skill Folder Installation

Clone the repository into an unused `arch-retouch-prompt` directory inside a supported skill folder without overwriting existing files. For Codex users, `~/.codex/skills/arch-retouch-prompt` is a typical target path.

```bash
git clone https://github.com/rjrlwksp-droid/arch-retouch-prompt.git ~/.codex/skills/arch-retouch-prompt
```

## Quick Start

Run the example commands from the repository root. Python 3.10+ is recommended.

```bash
python -X utf8 scripts/validate_prompt.py examples/generic.json --realism --emit generic
```

Validation checks JSON structure and explicit string matching only. When the check passes with exit code 0, it prints the paste-ready prompt body below.

```text
이미지 1의 신축 로비에서 설계와 재료를 유지하고 계단 아래의 막힌 명암만 부드럽게 정리한다.

벽·바닥·천장의 경계와 단차, 기둥과 가구의 형태 및 배치를 고정한다. 모든 문과 창의 위치와 크기, 수량, 프레임 분할을 유지한다. 기존 패널 경계와 줄눈, 루버, 등기구의 위치와 형태를 지킨다. 같은 시점과 화각, 수직선과 소실점, 크롭과 화면비를 유지한다.

왼쪽 통창에서 빛을 받는 밝은 목재 바닥을 기준으로 계단 하부 흰 벽의 아래쪽에만 약한 온기를 반사광으로 되돌린다. 벽 안쪽으로 갈수록 그 빛이 줄어들고 디딤판 바로 밑은 더 어둡게 남긴다. 흰 벽의 도장색과 바닥 결, 창밖 밝기와 기존 조명을 유지한다. 새 조명과 얼룩을 추가하지 않는다.
```

## Optional Render Comparison

Use `scripts/compare_renders.py` only when measuring two equal-sized, aligned still images that you supply. Pillow and NumPy are required only for this optional script. See [references/render-evidence.md](references/render-evidence.md) for how to interpret the measurements.
