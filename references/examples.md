# 검수 형식과 예시

## 도구를 지정하지 않은 실내 리터치

[공통 문안 예제](../examples/generic.json)에서 보호 조건과 바꿀 영역이 어떻게 연결되는지 볼 수 있다.

```sh
python -X utf8 scripts/validate_prompt.py examples/generic.json --realism --emit generic
```

## 사용법

대화 중 확정한 조건을 내부 JSON으로 만들고 검증한다.

```powershell
python -X utf8 scripts/validate_prompt.py examples/complete.json
```

성공 시 `PASS`와 조건·이미지·도구 개수가 출력되고 exit 0이다. 누락·충돌·미확정·자리표시자는 `ERROR:`로 출력되고 nonzero다. `examples/missing-domain.json`은 의도된 실패 예시다.

## 필드 계약

- `version`은 숫자 `1`을 사용한다.
- `stage`: 완성본은 `ready`. 원본 없음이나 답변 대기는 `blocked_missing_original` 또는 `draft`로 기록할 수 있으나 검증은 실패한다.
- `targets`에는 기본적으로 `generic`을 사용한다. 대상별 납품이면 `chatgpt-image` 또는 `antigravity-nanobanana` 중 요청한 대상만 둔다. 이 값은 본문을 구분하기 위한 이름이며 외부 호출을 하지 않는다.
- `images` 배열 순서가 첨부 이미지 번호다. 물리 첨부 하나마다 고유 `id`, 주 역할 `role`, 사용자 확인을 반영한 `confirmed_text`, 본문에 그대로 들어갈 `prompt_text`를 한 항목에 둔다. 한 결과의 편집 베이스 한 장만 주 역할로 `original`을 쓴다. 여러 역할이면 같은 항목의 `roles`에 보조 역할을 두며 같은 파일을 다시 등록하지 않는다.
- `conditions`: 고유 `id`, `domain`, `scope`, `attribute`, `decision`, `confirmed_text`, `prompt_text`, `status`를 둔다. 완성본의 status는 모두 `confirmed`다.
- `unresolved`, `remaining_slots`: 완성본에서는 빈 배열이어야 한다.
- `prompts`: 각 target 키에 `condition_ids`, `image_ids`, `body`를 둔다. `image_ids` 순서는 `images` 배열과 정확히 같아야 한다. 모든 확정 조건과 이미지를 참조하고, 각 `prompt_text`가 body에 실제 포함되어야 한다. `[MATERIAL]`, `[PERSONA_LOCK]` 같은 미치환 대문자 슬롯은 실패하며 일반 자연어 대괄호는 허용한다.
- `visual_checks`: 선택적 내부 기록이며, 있으면 붙여넣기 본문 밖에서 대조할 사례별 핵심 지점 세 개를 둔다.

필수 도메인은 `form`, `openings`, `facade`, `viewpoint`다. 조건 충돌은 공백·대소문자·가운뎃점과 쉼표를 정규화한 동일 `scope + attribute`에 `preserve`와 `change/enhance`가 함께 있는지 검사한다. 동의어나 포함 관계는 작성자가 먼저 정리한다. 국소 수정과 출력 크기, 다중 뷰에는 [추가 검증](views-and-limits.md)을 적용한다.

## 완성 본문 예시

`examples/complete.json`은 다음 확정 조건을 ChatGPT 이미지와 Antigravity 나노바나나 본문에 동일하게 연결한다.

- 형태·개구부·입면 요소·시점은 보존한다.
- 원본은 형상/구도 기준, 재료 사진은 석재 표면 기준이다.
- 외벽 석재만 변경하고 빛·접지 표현을 그 재료와 연결한다.

사용자에게는 JSON 대신 검증된 본문과 `이미지 1=원본, 이미지 2=재료 참고` 같은 첨부 역할 안내를 제공한다.

한 장 마킹 콘티는 `examples/storyboard-marking.json`, 승인된 03 결과를 편집 베이스로 두고 01 원본에서 한 창 형상만 복원하는 경우는 `examples/edited-geometry-reference.json`을 참고한다. 후자는 03 결과를 `original`, 01 원본을 `geometry-reference`로 구분한다.

## 후속 국소 수정 예시

> 직전 승인 이미지와 원본을 기준으로, 마킹 이미지에서 표시한 1층 기단만 웜그레이 석재로 수정한다. 기단의 기존 판재 크기와 줄눈 배열을 유지한다. 승인한 건물 외곽선·층수·창호 위치/크기/개수·프레임/분할·발코니·루버·기둥·시점을 보존한다. 변경한 기단과 맞닿는 지면의 접촉 음영과 인접 유리 반사만 새 재료와 일관되게 연결한다. 마킹 선은 편집 지시이며 최종 이미지에는 남기지 않는다.

후속 검수에서도 네 필수 도메인의 보존 조건, 원본/승인본/마킹 역할, 국소 변경 조건을 조건 ID로 다시 연결한다. “모든 창 색 보존”처럼 복구 대상까지 덮는 조건은 쓰지 않고, 복구 대상 외 창과 표시한 한 창을 서로 다른 범위로 적는다.

대안 또는 뷰가 둘 이상이면 각각의 manifest에 해당 원본, 네 필수 도메인, 해당 조건과 완성 본문을 모두 넣는다. 공통 조건만 담은 부분 manifest와 뷰별 조각 manifest로 나누지 않는다.

## 도시 원경과 외벽 과오염 수정

실사화 편집용 문안을 만들 때는 핵심 보정마다 `realism` 배열에 다음과 같은 한 행을 붙인다. 장면에서 먼저 선택한 원리를 문장과 대조하는 내부 검수용이다.

```json
{"cue":"clean","scale":"surface","condition":"wall","protect":"protected","anchor":"흰 벽 중앙","reference":"기존 턱 바로 밑"}
```

- `scale`은 납품 크기에서 구분되는 전체 관계 `scene`, 모듈 `module`, 표면 `surface`다. `cue`는 면별 빛 `form_light`, 접촉 `contact`, 간접광 `indirect`, 반사 `reflection`, 거리 대비 `depth`, 마감 `finish`, 흔적 추가 `weather`, 과오염 복구 `clean`, 수목 `vegetation` 중 해당하는 것만 고른다.
- `condition`은 해당 속성에 허용된 편집 조건 ID, `protect`는 유지할 조건 ID다. `anchor`는 고칠 부위, `reference`는 그와 관계있는 실제 광원·옆면·접점·경계 등이다. 두 구절을 편집 조건의 `prompt_text` 안에 자연스럽게 넣는다. 같은 범위에 오염 추가와 제거를 동시에 지정하지 않는다.
- 세 대조점은 서로 달라야 한다. 핵심 수정 부위의 `anchor` 구절을 대조점 한 곳에도 그대로 넣어 다른 장면의 검수 문구가 섞이지 않게 한다.
- `visual_checks`에는 설계 기준점, 목표한 시각 변화, 바뀌면 안 되는 주변의 대조점 세 가지를 쓴다. `python -X utf8 scripts/validate_prompt.py examples/interior-light.json --realism --emit chatgpt-image`로 [실내 간접광 예시](../examples/interior-light.json)를 출력할 수 있다. 보정 문장이 실제 장면과 일치하는지는 육안으로 확인한다.

- [원경 조감도](../examples/urban-distance.json)는 원본에 있는 건물만 두고 깊이와 접지감을 보완하는 예시다. 두 출력 도구에 공통으로 전달할 조건과 시각 대조점을 보여 준다.
- [외벽 국소 복구](../examples/stain-recovery.json)는 직전 편집본에서 흰 벽의 과한 오염만 걷어 내고 옥상과 유리를 유지하는 예시다.
- [야간 출입구](../examples/night-lobby.json)는 기존 매입등과 가려지는 부분을 기준으로 바닥의 반사만 연동한다.

각 예시의 장면·확정 내용은 해당 예시 안에서만 유효하다. 실제 작업에서는 원본과 사용자 요청에 맞춰 다시 작성한다. 스테인·수목·대기 원근은 기존 `material`·`environment`·`lighting`·`contact`·`local` 중 실제로 바꾸는 항목에만 기록한다. 측정치와 렌더러 옵션을 붙여넣기 본문에 넣지 않는다.

## 오류 예시

`examples/missing-domain.json`은 `openings` 조건을 고의로 누락했다. 검증기는 다음과 같이 실패해야 한다.

```text
ERROR: required condition domain missing: openings
```

검증기가 잡지 못하는 오류도 있다. 예를 들어 사용자가 말한 “동측”을 작성자가 실수로 “서측”이라 옮긴 경우, 두 문자열이 구조상 일관되면 의미 오류를 판정하지 못한다. 납품 전 확인 요약과 원문 지시를 사람이 대조한다.
