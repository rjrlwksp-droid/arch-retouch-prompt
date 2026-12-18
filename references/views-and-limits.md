# 원본과 바꿀 범위 확인

해당하는 항목만 쓴다. 검수 기록의 근거는 사용자 지시와 실제 첨부다. 이미 확인한 내용은 다시 묻지 않는다.

## 이미지와 참고의 역할

편집할 원본의 주 역할은 `original`이다. 직전 승인본을 고치는 경우 그 승인본이 원본이다. 과거 컷의 창 배열만 복원하면 과거 컷을 `geometry-reference`로 둔다. 같은 컷의 석재까지 사용하라는 승인이 있으면 그 항목에 `"roles":["material"]`을 추가한다. 형상으로 쓰지 말라는 문장은 별도 보존 조건에 둔다.

첨부를 식별할 수 있으면 `images[]`의 `file`에 짧은 파일명이나 안정적인 첨부 식별자를 기록한다. 같은 이름의 다른 첨부는 고유한 식별자로 구별한다. 경로나 파일 내용을 읽지 않는다. 본문에서 “이미지 2”를 지칭할 때 실제 두 번째 첨부와 역할을 대조한다. 첨부 번호를 쓰지 않은 문장, 같은 사진을 다른 이름으로 올린 경우와 지시의 의미는 직접 확인한다.

## 국소 편집

[흰 벽 보정 사례](../examples/stain-recovery.json)에 다음 최상위 필드를 더할 수 있다.

```json
{
  "edit_limits": {
    "allow": {"오른쪽 흰 건물의 수직 외벽": ["오염 강도"]},
    "protect": ["옥상 바닥", "유리"]
  }
}
```

- `allow`의 키는 편집할 `scope`, 값은 그 구역에서 바꿔도 되는 `attribute` 목록이다. 모든 `change`와 `enhance`가 여기에 들어 있어야 한다. 인접 반사나 접촉 음영까지 허용한 경우에만 그 구역과 속성을 추가한다.
- `protect`에는 통째로 건드리지 않을 구역만 쓴다. 같은 면의 도장색을 유지하고 흔적만 지운다면 도장색은 그 면의 `preserve` 조건으로 둔다. 마킹 안팎이나 전체와 부분이 겹치면 공통된 이름으로 먼저 분리한다.
- 보호 구역 이름은 실제 보존 문장에도 넣는다. 한정 편집의 본문은 이미지와 확정 조건에 연결한 문장만으로 완결한다. 목록에 없는 추가 문장이 한 도구에만 붙거나 보호 지시가 빠지면 검증에 실패한다. 부가 설명은 붙여넣기 블록 밖에 둔다.
- 이 목록은 기존의 승인 조건을 추가로 제한한다. 허용 목록을 근거로 새로운 변경을 승인할 수 없다. 픽셀 마스크나 의미상 겹치는 영역을 추론하지 않는다.

## 화면비와 픽셀 크기

확인한 원본 치수는 해당 이미지 항목의 `"size":[1600,1000]`처럼 기록한다. 재료 참고 사진의 치수는 결과 비율의 기준으로 쓰지 않는다.

- 원본 비율 유지라면 수치를 만들 필요가 없다. 원본을 두 배로 키우라는 지시가 있다면 최상위에 `"output":{"aspect_ratio":"original","size":[3200,2000]}`처럼 쓴다. 크기는 정수 픽셀의 가로·세로 순서다.
- 비율을 바꾸기로 확정했다면 `"output":{"aspect_ratio":"9:16","ratio_change":"crop"}`처럼 승인 조건 ID를 연결한다. `crop`은 `domain`이 `output` 또는 `viewpoint`인 `change` 조건이어야 한다. `confirmed_text`와 `prompt_text`에 목표 비율을 쓰고 보존하는 원근·방향과 변경하는 화면비를 분리한다. 원본 비율 유지와 충돌하면 사용자 지시를 먼저 확인한다.
- 명시한 비율과 크기, 본문의 명시적 화면비가 일치하는지 검사한다. 크기가 없는 원본의 실제 비율은 확인할 수 없다. 형식적인 AR 꼬리표나 도구 전용 크기를 강제하지 않는다.

## 둘 이상의 뷰 또는 대안

각 결과마다 기존 단일 검수 JSON을 완성한다. 두 파일이 있을 때 아래처럼 묶는다. 뷰 이름과 원본 대응은 먼저 받은 요청 목록을 기준으로 적는다. `views`의 값은 각 원본의 `file`이며, 그 값이 없을 때만 원본의 `id`를 쓴다. 같은 원본을 쓰는 색상 대안도 서로 다른 이름으로 관리한다.

```python
import json
from pathlib import Path

def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))

bundle = {
    "version": 1,
    "targets": ["chatgpt-image"],
    "views": {"남측": "south.png", "동측": "east.png"},
    "shared_condition_ids": ["stone"],
    "manifests": {"남측": read("south.json"), "동측": read("east.json")}
}
Path("pair.json").write_text(json.dumps(bundle, ensure_ascii=False), encoding="utf-8")
```

`shared_condition_ids`에는 모든 컷에 같은 범위와 승인 내용을 쓰기로 한 조건만 넣는다. 해당 ID의 도메인·범위·속성·결정·확인 문구가 같아야 한다. 각 컷에 보이는 면과 이미지 번호는 그 컷의 `prompt_text`에 맞춘다. 공통 승인 조건이 없다면 목록을 생략한다. 각 문안은 다른 컷을 읽지 않아도 완결돼야 한다.

```powershell
python -X utf8 scripts/validate_prompt.py pair.json
python -X utf8 scripts/validate_prompt.py pair.json --view "남측" --emit chatgpt-image
```

`--emit`도 전 뷰를 먼저 검증한다. 한 곳이라도 미확정이거나 누락되면 본문을 출력하지 않는다. 실사화 문안은 각 뷰에 `realism`을 작성한다. 모두 실사화일 때 `--realism`으로 일괄 강제할 수 있다.
