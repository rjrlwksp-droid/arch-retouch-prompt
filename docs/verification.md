# 재현과 검증 범위

저장소 루트에서 Python 3.10 이상으로 아래 명령을 실행한다. 마지막 두 명령도 실제 이미지를 요청하지 않는다.

```sh
python -X utf8 -m unittest discover -s tests
python -X utf8 scripts/studio.py --self-check
python -X utf8 scripts/generate.py --brief briefs/two-elevations.json --format manifest --out checked.json
python -X utf8 scripts/validate_prompt.py checked.json --realism --view 남측 --emit chatgpt-image
python -X utf8 scripts/render.py briefs/library.json
```

`checked.json`은 새 경로를 사용한다. 스튜디오의 자체 검사는 로컬 포트와 내장 화면 파일, 문안 생성을 확인하고 브라우저를 열지 않은 채 종료한다.

## 재현할 수 있는 검사

Node.js 22 이상에서 `node --test tests/test_print.mjs tests/test_detail.mjs tests/test_local.mjs`를 실행하면 합성 패턴으로 용지 맞춤, 비정수 경계, 타일 누락 및 중복, 확대와 부분 교정의 픽셀 일치, PNG·TIFF·PDF 구조를 확인한다. 보강 테스트는 동일 결과와 오정렬 거절, 강한 윤곽과 이음선 보호, 행 단위 출력, 포화로 변하지 않는 픽셀 제외와 작업 분리를 검사한다. Python 검사에는 무드 원본과 레퍼런스의 순서 및 해시, 미승인 실행 차단, 한도 조회 실패, 시안표 구성, 한 번 실행한 요청의 재사용 거부가 포함된다.

| 영역 | 확인하는 동작 |
|---|---|
| 기존 문안 | 기존 유효 예시, 잘못된 예시, 범용 본문 그대로 출력, 보호 문장 누락과 속성 충돌 검출 |
| 신규 문안 | 장면과 빛의 독립 판정, 공간의 용도, 부정 표현, 도면·모형 보존, 한 변수만 변경 |
| 원본 편집 | 원본·참고의 역할 분리, 여러 뷰의 공통 승인, 원본 비율과 크롭 승인, 구역 제한 |
| 이미지 실행 | 대체 응답으로 첨부 순서, 작업 식별자, 반환 경로·해시, 빈 결과, 한도 오류, 다음 컷 중단 검사 |
| 작업실 | 임시 로컬 포트에서 요청 출처·접근값·일회성 승인, 작업 불러오기와 결과 재확인 검사 |
| 출처 | [공냥 원자료 두 파일](../tests/upstream/gongnyang)의 Git 객체 식별자, 팔레트 9종의 순서와 색상, 채택한 사진 어휘의 일치 확인 |

테스트에는 실사용 계정, 도면, 현장 사진이 필요하지 않다. 테스트용 바이트는 통신과 파일 입출력을 검증하는 고정값이다. 실제 이미지를 생성하지 않는다.

## 사용자 화면 수동 점검

첫 화면의 예시 건축물과 레퍼런스를 확인한다. 원본을 사용자 파일로 교체하면 예시 레퍼런스가 빠져야 한다. 직접 고른 참고는 유지한다. 레퍼런스가 없거나 선택한 요소가 없으면 실행을 차단한다. 확인창을 닫고 시안을 선택해 업스케일한 뒤, 한 칸만 선택하면 실행 횟수는 1회다. 요청을 취소하고 일반 출력만 확인하면 이미지 사용량을 소모하지 않는다.

고급 설정은 다음 순서로 확인한다.

1. 새 장면에 ‘중정 도서관 로비의 흰 석재 계단’을 적고 빛 3안을 선택한다. 공통 문장이 같고 빛의 묘사만 달라야 한다.
2. 비교를 끈 뒤 컷을 추가하고 한 컷을 비워 둔다. 다른 컷도 생성할 수 없어야 한다.
3. 원본 리터치에서 한 장을 열고 흰 벽과 인접 보호 영역에 겹치는 상자를 그린다. 겹치는 위치를 해소하기 전에는 출력하지 않아야 한다.
4. 보호와 수정 지시를 확인하고 작업 JSON을 저장한다. JSON과 해당 이미지들을 함께 열고 상자와 문장이 복원되는지 본다. 파일명이 같아도 내용이 달라졌다면 불러오기를 중단해야 한다.
5. 이미지 생성 검토 화면에서 취소한다. 전송과 실제 이미지 작업이 없어야 한다.

## 실제 결과의 확인

별도로 생성한 결과가 있으면 외곽과 기준선을 먼저 대조한다. 크기나 비율이 달라졌다면 원인부터 확인한다. 스튜디오는 비율이 다를 때 원본을 억지로 늘려 겹치지 않는다. [선택 구역 측정 안내](../references/render-evidence.md)에 따라 같은 구도의 파일에만 측정 도구를 적용한다. 작은 오차나 비슷한 평균 밝기로 설계 보존과 사실감을 보증할 수 없다.

## Windows 실행 파일 확인

공개 실행 파일은 서명되지 않았습니다. [릴리스](https://github.com/rjrlwksp-droid/arch-retouch-prompt/releases/latest)에서 `ArchRetouch.exe`와 `SHA256SUMS.txt`를 같은 폴더에 저장하세요. PowerShell에서 아래 두 줄의 해시가 일치하는지 먼저 확인합니다.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\ArchRetouch.exe
Get-Content -LiteralPath .\SHA256SUMS.txt
```

실행기를 열면 현재 사용자에게 설치된 Codex를 확인합니다. Windows에서 PATH에 등록된 CLI가 없으면 등록된 Codex 앱의 실행 파일도 찾습니다. Codex의 이미지 생성 도구 사용 가능 여부는 실제 요청 시 계정 상태에 따라 달라집니다. 아래 명령은 이미지 요청 없이 각각 화면 파일과 로그인 상태를 점검합니다. 정상이라면 두 명령 모두 0이 표시됩니다. 로그인 확인이 실패하면 두 번째 명령은 4를 반환합니다.

```powershell
(Start-Process -FilePath .\ArchRetouch.exe -ArgumentList '--self-check' -Wait -PassThru -WindowStyle Hidden).ExitCode
(Start-Process -FilePath .\ArchRetouch.exe -ArgumentList '--check-codex' -Wait -PassThru -WindowStyle Hidden).ExitCode
```

## 직접 빌드하기

64비트 Windows에서 깨끗한 저장소와 Python 3.10 이상, PyInstaller 6 이상을 사용합니다. 배포본은 Python 3.12.10과 PyInstaller 6.22.3으로 검증했습니다.

```powershell
python -m pip install PyInstaller==6.22.3
python -X utf8 scripts/build_windows.py
```

`dist`에 실행 파일, 검증 해시, Python·PyInstaller·외부 자료의 고지가 생성됩니다. 실행기는 허용 목록의 작업실 화면과 기본 예시만 묶고 Codex 프로그램, 계정, 사용자 이미지, 환경변수 파일은 포함하지 않습니다. [기여자 고지](../CONTRIBUTORS.md)를 함께 유지하세요.
