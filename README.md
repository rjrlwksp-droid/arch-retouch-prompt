# arch-retouch-prompt

[English](README.en.md)

**[Windows 64비트 실행기 다운로드](https://github.com/rjrlwksp-droid/arch-retouch-prompt/releases/latest/download/ArchRetouch.exe)** · [릴리스와 SHA-256 확인](https://github.com/rjrlwksp-droid/arch-retouch-prompt/releases/latest)

**건축 원본에 원하는 사진의 빛과 분위기를 옮기고, 고른 시안만 인쇄 크기로 키웁니다.** 원본의 매스와 창 배열, 입면과 시점을 기준으로 삼습니다. 레퍼런스에서 빛·공기감·색조·재료·실내 조명·식재를 따로 선택할 수 있습니다.

| 건축 원본 | 무드 레퍼런스 | 무드 이식 결과 |
|---|---|---|
| ![석회석 중정](studio/lab/courtyard.webp) | ![황혼의 벽돌집](studio/lab/twilight.webp) | ![저녁빛을 입힌 중정](docs/mood-result.webp) |

세 이미지는 모두 가상 장면입니다. 원형 벽돌집의 황혼과 따뜻한 조명이 원본 중정의 석재와 유리에서 어떻게 보이는지 비교해 보세요. [작업 화면](docs/studio.png)에서 원본과 결과를 겹쳐 볼 수 있습니다.

## 내 PC에서 실행하기

1. 이 PC에서 Codex에 **본인 ChatGPT 계정**으로 로그인하세요. 이미 로그인했다면 바로 다음 단계로 가세요.
2. 위의 **ArchRetouch.exe**를 더블클릭하세요. Python 설치 없이 기본 브라우저에 작업실이 열립니다. 실행 파일은 코드 서명되지 않았습니다. [검증 안내](docs/verification.md)에서 파일 해시를 대조할 수 있습니다.
3. 우측 상단에 **이 PC의 Codex 연결됨**이 표시되면 준비가 끝납니다. **Codex 연결 안내**가 보이면 클릭해 설치 또는 로그인 상태를 확인하세요. 자동 감지가 안 되면 [Codex CLI](https://developers.openai.com/codex/cli/)를 설치하고 `codex login`으로 로그인한 뒤 실행기를 다시 여세요.

작업실은 이 PC의 임시 주소 `127.0.0.1`에서만 열립니다. API 키 입력이나 별도 서비스 가입은 필요하지 않습니다. 생성과 AI 타일 보강을 승인하면 요청과 선택한 자료를 이 PC의 Codex가 OpenAI에 전송합니다. 본인 계정에서 사용할 수 있는 이미지 도구와 사용 한도가 적용됩니다. 파일을 직접 연 뒤 일반 확대와 출력만 이용할 때는 생성 요청이 없습니다.

## 무드 이식부터 인쇄까지

작업실에서 **무드 이식**, **리터치**, **새로 생성**을 선택할 수 있습니다. 시안표 한 장에 여러 안을 요청하면 작업실에서 각 칸을 나눠 보여 줍니다. 일반 톤 비교와 인쇄 파일 생성은 이 기기에서 처리합니다.

1. **원본 열기**로 설계 이미지를 고르고 오른쪽에 분위기를 가져올 사진을 넣습니다. [무드 이식 안내](references/mood-transfer.md)를 따라 바꿀 요소와 보호 구역을 지정합니다.
2. 시안 구성을 고른 뒤 **무드 이식하기**를 누릅니다. 두 이미지의 역할, 설계 보존 조건, 실행 횟수를 확인합니다. **원본 비교**에서 지붕선·개구부·카메라와 바뀐 빛을 대조합니다.
3. 시안을 고르고 **선택한 컷 업스케일**을 누릅니다. 인쇄 크기와 이미지 비율에 따라 격자가 달라집니다. AI 보강은 선택한 타일마다 한 번 생성하며, 개별적으로 제외할 수 있습니다. [100% 부분 교정과 PNG·TIFF·PDF 출력](references/tile-print.md)을 확인하세요.

탭을 닫기 전에 생성 원본과 완성 파일을 저장하세요. 여러 시점과 문안 검수는 **고급 설정**에서 할 수 있습니다. [계정 사용량 안내](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-shared-usage-limits)

### 소스에서 실행하기

Windows에서는 Python 3.10 이상으로 [ArchRetouch.pyw](ArchRetouch.pyw)를 열 수 있습니다. macOS와 Linux를 포함해 저장소 루트에서 다음 명령으로도 실행됩니다. 문안 작성에는 추가 패키지나 로그인이 필요하지 않습니다.

```sh
python -X utf8 scripts/studio.py
```

### 명령행에서도 바로 쓰기

```sh
python -X utf8 scripts/generate.py "도서관 중정으로 열린 목재 계단 로비" --look blue --ratio 4:5
python -X utf8 scripts/generate.py --brief briefs/light-study.json
python -X utf8 scripts/render.py --check
python -X utf8 scripts/render.py briefs/library.json
```

위 명령은 이미지 요청을 보내지 않습니다. 실제 요청에는 `--run --out 새폴더`를 추가합니다. [생성기 안내](references/generator.md)에서 [건축 예시 여섯 가지](briefs), [다중 뷰와 국소 편집 승인](references/views-and-limits.md), [결과 대조](references/render-evidence.md)를 확인하세요.

## 주요 기능

- 이미지 진단과 원인 가설 정리
- 형상, 개구부, 입면, 시점을 고정하는 리터치 프롬프트 작성
- 원경 조감도와 근경·실내 컷에 맞춘 실사화 판별 기준 제공
- 의도된 백색 모형과 다이어그램, 스타일화 표현 유지
- 붙여넣기용 프롬프트 본문의 구조 검수 및 출력
- 장면 10종, 빛·표현 10종, 수정 유형 10종과 배경 팔레트 9종
- 여러 뷰 전체를 먼저 검사한 뒤 순서대로 실행하고 오류가 발생하면 중단
- 같은 구도와 비율의 원본·결과를 경계선으로 비교하고, 실제 파일의 해시와 규격 차이를 기록

## 문서 읽기

문서를 읽고 그대로 활용하는 데에는 Python이 필요하지 않습니다.

- [SKILL.md](SKILL.md) 작업 절차와 판정 기준
- [USE_CASES.md](USE_CASES.md) 실무 입력과 기대 응답 예시 3가지
- [references/realism.md](references/realism.md) 실사화 원리와 증상별 판별법
- [references/urban-realism.md](references/urban-realism.md) 도시 조감도와 외관 실사화 기준
- [references/rules.md](references/rules.md) 외장재, 유리, 빛, 접지, 국소 편집 규칙
- [references/examples.md](references/examples.md) 검수 JSON 형식과 적용 예시
- [references/render-evidence.md](references/render-evidence.md) 동일 구도 전후 비교 측정 해석
- [examples/generic.json](examples/generic.json) 기본 실사화 검수 예시
- [검증 방법](docs/verification.md)과 [기여자 및 외부 자료 고지](CONTRIBUTORS.md)

[@gongnyang](https://github.com/gongnyang)의 [공냥 프롬프트 킷](https://github.com/gongnyang/gongnyang-prompt-kit)에서 가져온 색 조합과 사진 어휘를 건축용 선택지에 적용했습니다. 해당 자료의 [MIT 고지](references/gongnyang/LICENSE)를 함께 제공합니다.

## 사용 방법

### 1. 텍스트만으로 바로 쓰기

별도 설치 없이 [SKILL.md](SKILL.md)와 참고 문서를 읽고, 사용 중인 이미지 도구에 맞춰 프롬프트를 작성할 수 있습니다. 아래 요청을 복사해 에이전트에게 그대로 전달하면 바로 시작할 수 있습니다.

```text
첨부한 로비 렌더에서 계단 아래 흰 벽의 막힌 명암만 부드럽게 정리하는 리터치 프롬프트를 작성해 줘. 벽과 바닥, 천장, 기둥, 창호, 시점은 그대로 유지하고 왼쪽 통창의 밝은 목재 바닥에서 올라오는 약한 반사광만 벽 아래쪽에 더해 줘.
```

### 2. 스킬 폴더에 설치하기

지원하는 스킬 폴더 안의 비어 있는 `arch-retouch-prompt` 디렉터리에 저장소를 복제합니다. 기존 폴더를 덮어쓰지 않도록 주의하세요. Codex 사용자 환경에서는 `~/.codex/skills/arch-retouch-prompt` 경로를 예로 들 수 있습니다.

```bash
git clone https://github.com/rjrlwksp-droid/arch-retouch-prompt.git ~/.codex/skills/arch-retouch-prompt
```

## 빠른 시작

스크립트 예시는 저장소 루트에서 실행합니다. Python 3.10 이상을 권장합니다.

```bash
python -X utf8 scripts/validate_prompt.py examples/generic.json --realism --emit generic
```

검수는 JSON 구조와 명시적 문자열 대응만 확인합니다. 정상 통과 시 종료 코드 0과 함께 아래처럼 붙여넣기용 본문이 출력됩니다.

```text
이미지 1의 신축 로비에서 설계와 재료를 유지하고 계단 아래의 막힌 명암만 부드럽게 정리한다.

벽·바닥·천장의 경계와 단차, 기둥과 가구의 형태 및 배치를 고정한다. 모든 문과 창의 위치와 크기, 수량, 프레임 분할을 유지한다. 기존 패널 경계와 줄눈, 루버, 등기구의 위치와 형태를 지킨다. 같은 시점과 화각, 수직선과 소실점, 크롭과 화면비를 유지한다.

왼쪽 통창에서 빛을 받는 밝은 목재 바닥을 기준으로 계단 하부 흰 벽의 아래쪽에만 약한 온기를 반사광으로 되돌린다. 벽 안쪽으로 갈수록 그 빛이 줄어들고 디딤판 바로 밑은 더 어둡게 남긴다. 흰 벽의 도장색과 바닥 결, 창밖 밝기와 기존 조명을 유지한다. 새 조명과 얼룩을 추가하지 않는다.
```

## 선택 사항 전후 이미지 비교

사용자가 직접 준비한 동일 픽셀 크기와 동일 정렬의 정지 이미지 두 장을 비교할 때만 `scripts/compare_renders.py`를 사용할 수 있습니다. 이 스크립트를 실행할 때만 Pillow와 NumPy가 필요합니다. 자세한 해석 기준은 [references/render-evidence.md](references/render-evidence.md)를 참고하세요.
