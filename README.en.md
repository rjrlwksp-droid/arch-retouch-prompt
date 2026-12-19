# arch-retouch-prompt

[한국어](README.md)

**[Download ArchRetouch.exe for Windows x64](https://github.com/rjrlwksp-droid/arch-retouch-prompt/releases/latest/download/ArchRetouch.exe)** · [Release notes and SHA-256 checksums](https://github.com/rjrlwksp-droid/arch-retouch-prompt/releases/latest)

**Give an architectural view the mood of another photograph.** The original sets the massing, openings, facade rhythm and viewpoint. Choose the reference qualities to transfer, compare generated proofs, then upscale one selected view for print.

Arch Retouch Studio turns a short brief into a shot-specific prompt and three visual checks. The Korean-language studio and the compiler work locally. Actual image creation is optional and uses the built-in GPT image tool through a locally installed [Codex CLI](https://developers.openai.com/codex/cli/) signed in with ChatGPT.

| Source design | Mood reference | Result |
|---|---|---|
| ![Limestone courtyard](studio/lab/courtyard.webp) | ![Round pavilion at dusk](studio/lab/twilight.webp) | ![Courtyard at dusk](docs/mood-result.webp) |

These are fictional scenes. The [comparison view](docs/studio.png) lets you check the roofline, openings and perspective before approving the edit.

## Local Windows launcher

Sign in to Codex on this PC using your own ChatGPT account and double-click **ArchRetouch.exe**. It opens a private loopback address in your default browser. The executable is unsigned and includes Python. Compare its SHA-256 with the release checksum before running it.

**이 PC의 Codex 연결됨** indicates that Studio found your signed-in Codex. Click **Codex 연결 안내** to check the connection. If automatic detection fails, install [Codex CLI](https://developers.openai.com/codex/cli/), run `codex login` and restart Studio. The app accepts no API keys. Approved image jobs send your selected prompts and images through your local Codex to OpenAI. Account limits and image tool availability apply. Standard resizing and print assembly do not start image jobs.

## Run the studio

Start with **무드 이식** for [reference-guided editing](references/mood-transfer.md), **리터치** for a single-image edit, or **새로 생성** for a new view. Choose the reference channels, review the attached images and approve one image or one contact sheet. Select a result, then click **선택한 컷 업스케일**. The browser computes tile rows and columns independently from the fitted image and processing limit. Each selected AI tile requests one additional generation. You can exclude a result before export. Ordinary resizing, tone previews and print assembly run locally. See the [print guide](references/tile-print.md) for details.

Open [ArchRetouch.pyw](ArchRetouch.pyw) with Python 3.10+ on Windows, or run the first command below. Prompt drafting needs no third-party packages. The studio listens on the loopback interface only.

```sh
python -X utf8 scripts/studio.py
python -X utf8 scripts/generate.py "A timber library lobby overlooking a courtyard" --look blue --ratio 4:5
python -X utf8 scripts/generate.py --brief briefs/light-study.json
python -X utf8 scripts/render.py --check
python -X utf8 scripts/render.py briefs/library.json
```

The compiler accepts Korean and common English cues. The generated architectural direction is in Korean. The commands above send no image requests. Select the final confirmation in Studio, or add `--run --out runs/library-01` to the last command to submit an actual generation. The selected prompts and attachments are sent using the signed-in account and may consume its usage allowance. API key authentication is rejected.

Save the generated original and finished print before you close the tab. The print record includes dimensions, input fingerprints and the number of pixels actually changed by each accepted tile. A failed request stops the sequence. There is no application-level retry. High-level edit instructions and selection rectangles cannot guarantee pixel-accurate preservation.

Explore the [six briefs](briefs), [compiler and runner guide](references/generator.md), [verification notes](docs/verification.md), and [contributor credits](CONTRIBUTORS.md). Palette sets and selected photographic phrases are adapted from [@gongnyang's prompt kit](https://github.com/gongnyang/gongnyang-prompt-kit) with its [MIT notice](references/gongnyang/LICENSE).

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
