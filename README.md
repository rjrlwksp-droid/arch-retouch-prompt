# arch-retouch-prompt

[English](README.en.md)

건축 렌더, 실내, 조감도, 야경과 다이어그램의 어색한 지점을 진단하고 설계를 보존하는 리터치 프롬프트를 작성하는 스킬입니다. 건축가와 디자이너가 매스, 개구부, 입면, 시점을 유지하면서 빛과 재료, 접지, 사용 흔적만 정확히 다듬을 수 있도록 돕습니다.

이 저장소에는 직접 이미지를 생성하는 도구가 들어 있지 않습니다. 프롬프트 구조 검수와 정량 비교 스크립트만 포함합니다.

## 주요 기능

- 이미지 진단과 원인 가설 정리
- 형상, 개구부, 입면, 시점을 고정하는 리터치 프롬프트 작성
- 원경 조감도와 근경·실내 컷에 맞춘 실사화 판별 기준 제공
- 의도된 백색 모형과 다이어그램, 스타일화 표현 유지
- 붙여넣기용 프롬프트 본문의 구조 검수 및 출력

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
