# arch-retouch-prompt

[English](README.en.md)

건축 렌더, 실내, 조감도, 야경과 다이어그램의 어색한 지점을 진단하고 설계를 보존하는 리터치 프롬프트를 작성하는 스킬입니다. 건축가와 디자이너가 매스, 개구부, 입면, 시점을 유지하면서 빛과 재료, 접지, 사용 흔적만 정확히 다듬을 수 있도록 돕습니다.

**아키리터치 스튜디오**에서 공간을 적으면 장면과 빛, 재료에 맞는 생성 문안과 확인할 지점 세 가지가 나옵니다. 기존 컷이라면 편집할 곳과 보호할 곳을 나눠 표시하세요. 문안 작성과 검수는 로컬에서 동작합니다. 이미지는 사용자가 생성을 선택하면 Codex의 GPT 이미지 도구로 요청합니다.

![도서관 로비의 같은 설계를 두고 빛 세 가지를 비교하는 스튜디오 화면](docs/studio.png)

## 처음 실행하기

이미지가 있다면 상단의 **시안·인쇄**를 여세요. 원본을 포함해 최대 10가지 가벼운 톤을 비교한 뒤, 고른 한 컷만 인쇄 크기로 확대할 수 있습니다. [시안표 분리, 인쇄 규격과 부분 교정](references/tile-print.md)에서 PNG·TIFF·PDF의 차이를 확인하세요. 보정과 인쇄는 브라우저에서 처리하며 모델 호출이 필요하지 않습니다.

저장소를 내려받아 압축을 풀고 Python 3.10 이상으로 [ArchRetouch.pyw](ArchRetouch.pyw)를 열거나 아래 명령을 실행하세요. 스튜디오는 내 PC에서만 열립니다. 문안을 만드는 데 추가 패키지나 로그인은 필요하지 않습니다.

```sh
python -X utf8 scripts/studio.py
```

1. **새 장면**에서 예시를 고르거나 원하는 공간을 입력합니다. **시안 비교**에서는 빛이나 보조색 한 가지만 바꿉니다.
2. **원본 리터치**에서는 원본 한 장과 참고 자료, 승인한 영역과 보호 구역을 지정합니다. 사각형은 위치를 설명하는 좌표로 전달됩니다.
3. **본문 복사**로 문안만 가져가거나 **이미지 생성 검토**에서 컷 수와 첨부를 확인합니다. **생성 시작**을 누르면 선택한 자료와 문안이 현재 Codex의 ChatGPT 계정으로 전송되며 계정 사용량이 소모될 수 있습니다.

실제 생성에는 [Codex CLI](https://developers.openai.com/codex/cli/)와 ChatGPT 로그인, 내장 이미지 도구를 사용할 수 있는 환경이 필요합니다. 별도 API 키 모드는 지원하지 않습니다. 작업 결과는 사용자 폴더의 `ArchRetouch`에 저장합니다. 프롬프트는 설계 보존을 지시하지만 실제 창 배열과 형상은 결과를 보고 검수해야 합니다.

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
