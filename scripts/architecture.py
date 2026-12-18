"""Architectural direction library. Only explicit edits are allowed to use a correction."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import NamedTuple

DATA = json.loads(
    (Path(__file__).resolve().parents[1] / "references" / "gongnyang" / "palettes.json").read_text(
        encoding="utf-8"
    )
)
PALETTES = {row["code"]: row for row in DATA["palettes"]}
PHOTO = DATA["photo"]


class Shot(NamedTuple):
    title: str
    pattern: str
    scale: str
    compose: str
    focus: str
    check: str


# The order breaks ties for "white model of a tower" and "aerial view of housing".
SHOTS = {
    "diagram": Shot(
        "도해·단면",
        r"다이어그램|도해|아이소메트릭|액소노|분해도|단면도|(?:diagram|axonometric|isometric|section drawing)\b",
        "scene",
        "공간의 연결과 단절을 먼저 읽히게 한다. 같은 기능은 같은 선의 굵기와 농도로 묶고 주제와 보조선의 위계를 분명히 한다.",
        "보이는 외곽과 절단면을 구분한다. 지정된 표기만 넣고 리더선이 다른 공간을 가리키지 않게 한다.",
        "동선이 실제로 연결되고 절단선과 투영선이 구분되는가?",
    ),
    "model": Shot(
        "건축 모형",
        r"백색\s*모형|건축\s*모형|스태디\s*모형|디오라마|\b(?:maquette|white model|architectural model|diorama)\b",
        "module",
        "모형의 절단면, 켜의 두께와 문턱이 읽히는 각도를 취한다. 한 축척 안에서 본체와 대지판이 맞물리게 한다.",
        "재료 고유색을 살리고 얕은 접점 그림자로 깊이를 낸다. 실물 크기의 표면 무늬와 도로 사진은 생략한다.",
        "대지판과 입면 부재의 축척이 일치하는가?",
    ),
    "detail": Shot(
        "마감·상세",
        r"상세\s*컷|접합부|근접|클로즈업|마감\s*상세|디테일\s*컷|\b(?:detail|close[ -]?up|macro)\b",
        "surface",
        "두 재료가 만나는 모서리를 화면의 기준으로 삼고 앞면과 돌아가는 면이 함께 읽히게 한다.",
        "단면 두께와 이음 간격이 원근에 맞춰 줄어들게 한다. 반사 하이라이트도 재료의 경계에서 바뀌게 한다.",
        "표면 결이 모서리를 넘어 붙거나 줄눈 폭이 흐트러지지 않았는가?",
    ),
    "aerial": Shot(
        "도시 조감",
        r"조감|항공|드론|원경|상공|부감|네트워크\s*전경|\b(?:aerial|bird.?s.eye|drone|skyline)\b",
        "scene",
        "대지와 주변을 연결하는 도로와 지붕선을 따라 시선이 흐르게 한다. 앞뒤 동의 겹침으로 거리와 높이 차를 전달한다.",
        "각 동은 지붕 외곽과 입면 분할의 큰 리듬으로 구별한다. 먼 면에서는 창틀과 잎을 면의 농담으로 묶고 가까운 접점만 또렷하게 남긴다.",
        "축소해서도 주동의 윤곽과 주변 연결 도로, 지붕의 높이 차가 읽히는가?",
    ),
    "plan": Shot(
        "평면·배치",
        r"배치도|평면도|수직\s*하향|정사영\s*평면|\b(?:site plan|floor plan|top[ -]down plan)\b",
        "scene",
        "수직 위에서 내려다본 평행투영으로 경계와 출입 동선을 끊김 없이 표현한다. 열린 곳과 막힌 곳은 선과 면의 차이로 구분한다.",
        "선 굵기는 외곽, 내부, 배경 순으로 정리한다. 확인되지 않은 방위나 치수, 세대 번호는 쓰지 않는다.",
        "경계선과 출입구가 이어지고 원근 때문에 평면이 기울지 않았는가?",
    ),
    "interior": Shot(
        "실내·로비",
        r"인테리어|실내|로비|거실|주방|침실|복도|서재|라운지|다이닝|\b(?:interior|lobby|atrium|room|kitchen|hallway|lounge|foyer)\b",
        "module",
        "바닥에서 문턱과 천장으로 시선이 이어지게 하고 문틀·가구·계단의 상대 크기로 공간의 깊이를 표현한다.",
        "빛이 입사하는 가까운 면과 그 빛을 되받는 벽을 구분한다. 깊은 틈의 음영과 가구가 바닥에 닿는 접점은 남긴다.",
        "문틀과 가구의 비례가 맞고 광원에서 멀수록 반사광이 약해지는가?",
    ),
    "landscape": Shot(
        "조경·공공공간",
        r"산책로|조경|공원|광장|수변|중정|정원|공공공간|\b(?:garden|landscape design|courtyard|park|plaza|promenade)\b",
        "module",
        "보행면에서 수목과 건물로 이어지는 단차와 진입부를 읽히게 한다. 반복 수목은 수관의 겹침과 방향으로 구별한다.",
        "포장 경계와 식재 기반이 같은 지면에 놓이도록 접점을 맞춘다. 잎의 결보다 수관 아래의 열린 틈과 그늘의 농도 차를 먼저 잡는다.",
        "산책 동선이 끊기지 않고 수목 밑동과 시설물이 지면에 닿는가?",
    ),
    "tower": Shot(
        "고층·주거동",
        r"초고층|타워|아파트|주거동|공동주택|오피스텔|주상복합|\b(?:tower|apartment|residential block|high[ -]rise)\b",
        "module",
        "저층부의 출입 방식과 상층부의 반복 모듈, 최상부의 끝맺음이 각기 읽히게 한다.",
        "층마다 창이 일관된 축을 따르게 한다. 반사와 실내 밝기 차는 방위와 깊이에 연동하고 층을 가로지르는 임의 무늬를 피한다.",
        "수평 띠와 세대 모듈이 모서리까지 같은 층에서 만나는가?",
    ),
    "elevation": Shot(
        "정면 입면",
        r"입면도|정면\s*입면|정투상|\b(?:orthographic elevation|front elevation)\b",
        "module",
        "정면에서 입면을 평행투영한다. 반복 모듈과 개구부 사이의 벽 폭을 일관되게 읽히게 한다.",
        "돌출 깊이는 한 방향의 얕은 음영으로 나타내고 외곽선과 층 기준선은 분리해 선명하게 둔다.",
        "모서리와 층 기준선이 수렴 없이 평행한가?",
    ),
    "street": Shot(
        "외관·가로",
        r"가로변|거리|보행자|외관|투시|길가|파사드|외부|\b(?:exterior|street|façade|facade|building)\b",
        "module",
        "진입로에서 출입구까지 공간이 어떻게 이어지는지 보이게 한다. 가까운 벽과 뒤쪽 모서리의 겹침으로 깊이를 잡는다.",
        "개구부의 안쪽 면과 외벽을 분리하고, 돌출부 아래의 그늘은 깊이에 따라 달라지게 한다. 기단이 지면에 닿는 선은 좁고 연속적이어야 한다.",
        "출입구의 깊이와 기단의 접점이 읽히고 창의 축이 일관되는가?",
    ),
}


class Look(NamedTuple):
    title: str
    pattern: str
    direction: str
    proof: str
    photo: str = ""


LOOKS = {
    "drawing": Look(
        "정보 위계",
        r"도식화|선화|선도|\bline drawing\b",
        "주요 윤곽은 한 단계 진하게, 배경은 얇고 조용하게 정리한다. 음영은 관계를 가리지 않는 범위에 둔다.",
        "선과 면의 위계만으로 공간 관계가 읽히는가?",
    ),
    "white": Look(
        "백색 모형",
        r"백색\s*모형|화이트\s*모형|\bwhite model\b",
        "백색 무광 면의 미세한 명도 차와 절단면에서 생긴 짧은 그림자로 부재를 구별한다.",
        "흰 면의 밝은 부분에 접합부가 묻히지 않았는가?",
        "soft",
    ),
    "blue": Look(
        "블루 아워",
        r"해질\s*무렵|블루\s*아워|박명|땅거미|\b(?:twilight|blue hour|dusk)\b",
        "하늘의 남은 빛으로 외곽을 읽히게 하고 점등된 부분의 온기는 바로 닿는 면에서만 은은하게 퍼지게 한다.",
        "하늘과 실내 양쪽에서 밝은 경계가 남아 있는가?",
        "lamp",
    ),
    "night": Look(
        "야경",
        r"야경|야간|한밤|밤(?:의|에|하늘|중|\s|$)|\b(?:night|nighttime|after dark)\b",
        "광원 자체, 바로 비친 면, 빛이 잦아드는 면의 밝기를 구분한다. 어두운 구역에도 모서리 단서는 남기고 모든 창을 일률적으로 밝히지 않는다.",
        "광원 주변의 번짐이 창틀과 층의 구분을 덮지 않는가?",
    ),
    "gold": Look(
        "낮은 햇빛",
        r"노을|일몰|일출|석양|골든\s*아워|아침\s*햇살|해질녘|\b(?:golden hour|sunset|sunrise)\b",
        "낮게 들어오는 빛의 방향에 맞춰 긴 그림자를 잇는다. 빛받는 면의 온기와 그늘에 남은 재료색이 함께 보이게 한다.",
        "저각광이 닿는 면과 그늘이 같은 방향을 설명하는가?",
        "warm",
    ),
    "overcast": Look(
        "흐린 날",
        r"흐린|흐림|우중|장마|우천|비\s*오는|비가\s*온|구름\s*낀|\b(?:overcast|cloudy|rainy)\b",
        "넓은 하늘에서 오는 빛으로 면 전체의 대비를 누그러뜨리고, 파인 곳과 재료 경계에서는 깊이를 남긴다.",
        "큰 그림자가 부드러워도 입면의 안팎이 구분되는가?",
        "soft",
    ),
    "sun": Look(
        "맑은 낮",
        r"맑은|한낮|정오|쾌청|직사광|햇살|\b(?:sunny|midday|hard sun)\b",
        "볕과 그늘의 경계는 물체와의 거리에 따라 단단하거나 부드럽게 이어진다. 하이라이트에도 마감의 고유색을 남긴다.",
        "햇빛을 받은 면이 하얗게 날아가지 않았는가?",
        "direct",
    ),
    "window": Look(
        "실내 채광",
        r"채광|자연광|창가|창문\s*빛|\b(?:window light|daylit)\b",
        "개구부 가까이에서 시작한 밝기가 내부로 갈수록 약해지고 바닥에서 돌아온 빛은 벽의 아래쪽에 옅게 남는다.",
        "창밖의 밝기와 깊은 실내의 재료가 모두 읽히는가?",
    ),
    "material": Look(
        "재료 관찰",
        r"재료\s*비교|마감\s*비교|재료감|재질감|\bmaterial study\b",
        "같은 광원 아래 질감이 거친 면의 넓은 명암과 매끈한 면의 좁은 반짝임을 구별한다. 미세한 결이 형상의 윤곽을 이기지 않게 한다.",
        "광택과 결 차이가 같은 빛 아래에서 설명되는가?",
    ),
    "neutral": Look(
        "중성 기록",
        "",
        "고유색을 읽을 수 있는 중간톤을 확보한다. 같은 방향을 보는 면은 일관되게 밝히고 겹침 아래에는 깊이가 느껴지는 음영을 남긴다.",
        "밝기와 색의 차이가 재료와 방향에 맞는가?",
    ),
}


class Cue(NamedTuple):
    title: str
    domain: str
    pattern: str
    method: str
    check: str
    default_scale: str


CUES = {
    "clean": Cue(
        "과한 오염 완화",
        "material",
        r"더럽|더러[운워움]|지저분|폐허|너무\s*낡|깨끗|세척|청소|과한\s*(?:스테인(?!리스)|얼룩)|(?:물때|물자국|빗자국|물자욱|얼룩|스테인(?!리스)|오염).{0,14}(?:없애|제거|빼|지워|닦|줄|완화|덜|약하|옅게)|\b(?:remove stains?|clean|too dirty)\b",
        "흘러내린 자국의 대비를 먼저 낮춘다. 그늘과 재료 본래의 색 편차는 남기고 새것처럼 균일하게 덮지 않는다.",
        "오염만 줄고 원래 재료색과 그늘이 남았는가?",
        "surface",
    ),
    "weather": Cue(
        "미세한 사용 흔적",
        "material",
        r"사용\s*흔적|물자국|물때|빗자국|스테인(?!리스)|오염|얼룩|빗물|풍화|\b(?:patina|weathering|stain)\b",
        "물이 모이거나 손이 닿는 근거가 있는 곳에만 약한 농도 차를 둔다. 흐름은 중력 방향을 따르고 중간에 끊긴다. 원래 표면이 먼저 읽히는 강도에서 멈춘다.",
        "흔적이 생길 이유가 있는 위치에 국한되고 폐허처럼 보이지 않는가?",
        "surface",
    ),
    "vegetation": Cue(
        "수관과 식재",
        "environment",
        r"수관|수목|나무|조경|식재|\b(?:trees?|foliage|vegetation)\b",
        "기존 수관 안에서 밝은 면과 빈틈의 분포를 달리해 반복을 줄인다. 수고와 수관의 바깥 경계, 밑동의 위치는 지킨다.",
        "같은 수관 무늬의 반복이 줄고 식재 경계는 남았는가?",
        "module",
    ),
    "depth": Cue(
        "원근과 거리감",
        "environment",
        r"원근감|깊이감|원경|장난감|모형\s*같|공기감|거리감|\b(?:atmospheric|depth|toy.like)\b",
        "앞뒤로 겹치는 면을 따라 뒤쪽의 작은 명암 차부터 줄인다. 앞쪽 윤곽과 먼 지붕의 큰 단차는 읽히게 두고 화면 전체를 흐리지 않는다.",
        "최종 크기에서도 앞뒤 면이 구분되고 큰 윤곽이 남았는가?",
        "scene",
    ),
    "contact": Cue(
        "접지와 그늘",
        "contact",
        r"뜬다|떠\s*(?:있|보)|접지|접촉|그림자|\b(?:contact|floating|shadow)\b",
        "실제 맞닿는 선의 얕은 틈에 가장 좁은 그늘을 두고, 떨어지는 쪽으로 경계를 풀어 검은 테두리가 남지 않게 한다.",
        "접점이 떠 보이지 않고 검은 외곽선도 생기지 않았는가?",
        "module",
    ),
    "indirect": Cue(
        "반사광·간접광",
        "lighting",
        r"간접광|반사광|바운스|막힌\s*그늘|\b(?:bounce|indirect)\b",
        "빛을 되돌려 주는 면에 가까운 쪽에서 시작해 거리가 멀어질수록 밝기와 색 번짐을 줄인다. 깊은 틈에는 본래의 어둠을 남긴다.",
        "광원에서 먼 곳까지 같은 밝기로 들뜨지 않았는가?",
        "module",
    ),
    "reflection": Cue(
        "유리·금속 반사",
        "material",
        r"반사|유리|거울|\b(?:reflection|glazing|glass)\b",
        "면의 방향이 같으면 반사상의 수평선을 잇고 모서리에서 방향을 바꾼다. 반사 강도와 내부 가시성은 보는 각도에 맞춰 함께 조절한다.",
        "반사상이 같은 면에서 이어지고 프레임의 위치가 유지되는가?",
        "module",
    ),
    "form_light": Cue(
        "면과 빛",
        "lighting",
        r"빛|명암|노출|조명|야경|채광|\b(?:exposure|lighting|light)\b",
        "광원 쪽을 향한 면과 등진 면의 밝기를 분리한다. 돌출부 밑으로 갈수록 빛이 잦아들게 하되 기존 재료색이 보이는 범위를 지킨다.",
        "광원의 방향과 면의 밝기가 모순되지 않는가?",
        "module",
    ),
    "finish": Cue(
        "마감·재질",
        "material",
        r"마감|재질|재료|질감|광택|도장|석재|벽돌|\b(?:material|finish|roughness)\b",
        "이음선과 모서리에서 표면 결의 범위를 끊는다. 결의 크기는 보이는 부재에 맞추고 밝은 반사와 고유색이 각각 읽히게 한다.",
        "표면 변화가 부재 경계에서 멈추고 줄눈 위치가 남았는가?",
        "surface",
    ),
    "local": Cue(
        "직접 지정",
        "local",
        "",
        "지정한 경계 안에서 지시한 속성만 수정한다. 연결부가 주변과 어긋나지 않는지 확인한다.",
        "표시한 영역과 지시한 속성에서만 차이가 보이는가?",
        "module",
    ),
}

MATERIALS = [
    (
        r"목재|원목|나무결|우드|\b(?:wood|timber|oak)\b",
        "목재의 결은 부재의 긴 방향을 따르고 판재가 바뀌는 곳에서 끊긴다.",
    ),
    (r"벽돌|조적|\bbrick", "벽돌은 모서리에서 켜를 맞추고 줄눈이 벽돌 면보다 살짝 물러나 보이게 한다."),
    (
        r"석재|대리석|석회석|화강석|트래버틴|\b(?:stone|limestone|marble|granite)\b",
        "석재는 절단 경계마다 결을 끊고 판 하나에 큰 무늬가 반복되지 않게 한다.",
    ),
    (
        r"콘크리트|노출콘|\bconcrete\b",
        "콘크리트는 넓고 낮은 반사와 미세한 명도 편차로 읽히게 한다. 임의의 균열이나 물때는 만들지 않는다.",
    ),
    (
        r"유리|커튼월|\b(?:glass|glazing|curtain wall)\b",
        "유리는 같은 면에서 주위 풍경의 반사 방향을 잇고 시선 각도에 따라 실내가 보이는 정도를 달리한다.",
    ),
    (
        r"알루미늄|금속|스테인리스|철판|\b(?:aluminium|aluminum|metal|steel)\b",
        "금속의 길게 이어지는 밝은 띠는 절곡선에서 방향이 바뀐다.",
    ),
    (
        r"방수\s*(?:코트|도막)|우레탄\s*방수",
        "방수 도막은 낮은 광택과 연속된 색면으로 표현하고 지붕 위의 설비와 파라펫 윤곽을 살린다.",
    ),
]
GRAPHIC = {"plan", "diagram", "elevation"}
SCALES = {
    "scene": "최종 크기에서 큰 면과 겹침으로 읽히게 하고 미세한 결의 대비를 키우지 않는다.",
    "module": "반복 부재의 실제 간격에 맞춰 세기를 조절하고 윤곽을 번지게 하지 않는다.",
    "surface": "가까이 보이는 이음과 결에 맞추고 주변 면으로 효과를 퍼뜨리지 않는다.",
}


# Read one use at a time. Describe relationships, never add missing rooms or dimensions.
USES = [
    (
        r"경기장|스타디움|아레나|\b(?:stadium|arena)\b",
        "경기장",
        "지붕 바깥선과 관람 공간의 안쪽 테두리를 구분한다. 구조가 반복되는 구간은 코너에서 자연스럽게 돌아가며 지붕 아래 그늘은 깊이에 비례한다.",
    ),
    (
        r"아파트|공동주택|주거동|주상복합|\b(?:apartments?|housing)\b",
        "공동주택",
        "주거동 사이의 빈틈과 동별 방향을 명확히 한다. 세대 모듈의 축을 맞추고 같은 동의 창 배열은 모서리에서도 같은 층에 이어지게 한다.",
    ),
    (
        r"도서관|열람실|\blibrary\b",
        "도서관",
        "책을 읽는 영역과 지나가는 영역의 밝기 차이가 완만하게 이어지게 한다. 책상 높이에서 시선을 찌르는 반사광을 억제한다.",
    ),
    (
        r"미술관|박물관|갤러리|전시관|\b(?:gallery|museum)\b",
        "전시공간",
        "연속된 전시 벽의 비례와 그 사이로 열리는 다음 공간이 주제가 되게 한다. 작품이나 안내 문구를 임의로 만들어 넣지 않는다.",
    ),
    (
        r"업무시설|사옥|오피스(?!텔)|업무동|\b(?:office|headquarters)\b",
        "업무시설",
        "출입층의 투명한 부분과 상부 업무층의 모듈을 구분한다. 반사 밝기는 각 면의 방향에 연동하고 창마다 무작위로 달라지지 않게 한다.",
    ),
    (
        r"호텔|리조트|숙박|\b(?:hotel|resort)\b",
        "숙박시설",
        "진입하는 시선과 머무는 시선이 갈리는 경계를 포장이나 마감의 연결로 보여 준다. 공간의 깊이를 따라 빛의 세기를 완만하게 이행시킨다.",
    ),
    (
        r"학교|유치원|어린이집|캠퍼스|\b(?:school|kindergarten|campus)\b",
        "교육시설",
        "교실과 공용 공간이 만나는 문턱, 이동 동선, 외부로 열린 틈의 순서를 읽히게 한다. 과도한 원색으로 공간 전체를 구분하지 않는다.",
    ),
    (
        r"단독주택|전원주택|타운하우스|한옥|\b(?:house|townhouse|villa)\b",
        "주택",
        "담장이나 외벽에서 안쪽 생활 영역으로 시선이 들어가는 깊이를 보여 준다. 개구부와 처마의 크기로 주거의 스케일을 지킨다.",
    ),
    (
        r"상가|리테일|상점|쇼룸|\b(?:retail|shopfront|showroom)\b",
        "상업시설",
        "보도와 매장 바닥이 이어지는 기준선과 개별 출입구의 폭이 읽히게 한다. 쇼윈도 안의 밝기와 유리 표면의 반사를 구분한다.",
    ),
    (
        r"역사\s*건물|환승|버스터미널|철도역|지하철역|\b(?:station|terminal)\b",
        "교통시설",
        "진입 동선과 주요 개구부가 가려지지 않게 한다. 긴 지붕 아래 기둥의 반복과 통과 공간의 폭으로 이동 방향을 읽히게 한다.",
    ),
]


def building_use(text, scene):
    for pattern, name, phrase in USES:
        if not hits(pattern, text):
            continue
        if scene in GRAPHIC | {"model", "detail"}:
            return None
        if scene in {"aerial", "tower"} and name not in {"경기장", "공동주택", "업무시설", "교통시설"}:
            return None
        if scene == "interior" and name in {"공동주택", "업무시설", "주택", "상업시설"}:
            return None
        if name == "도서관" and (scene != "interior" or not hits(r"열람|독서|책상|서가|reading", text)):
            return None
        if name == "도서관" and not hits(r"책상", text):
            return "독서 공간과 이동하는 구간의 밝기 차이를 완만하게 잇는다. 읽는 눈높이로 직접 닿는 반사광은 억제한다."
        if name == "전시공간" and scene != "interior":
            return None
        if name == "공동주택" and scene == "tower":
            return None
        return phrase
    return None


INTENT = [
    (
        r"고급스|고급지|하이엔드|프리미엄|럭셔리|\b(?:premium|luxury|upscale)\b",
        "마감이 만나는 모서리의 정렬과 재료마다 다른 반사 폭으로 정교함을 보여 준다. 장식이 주인공을 가리지 않게 한다.",
    ),
    (
        r"아늑|포근|따뜻한\s*느낌|\b(?:cozy|cosy|intimate)\b",
        "머무르는 앞쪽 면에서 부드러운 중간톤이 이어지게 하고, 안쪽으로 감싸는 면은 한 단계 어둡게 눌러 시선이 모이게 한다.",
    ),
    (
        r"차분|고요|절제된|미니멀|\b(?:quiet|calm|minimalist)\b",
        "밝은 곳에서 그늘까지 명암을 길게 잇고 시선이 쉴 넓은 면에는 질감의 대비를 작게 둔다.",
    ),
    (
        r"웅장|장엄|압도적|\b(?:monumental|majestic)\b",
        "진입부의 익숙한 크기와 그 위로 이어지는 큰 면을 같은 화면에 담아 높이 차를 체감하게 한다.",
    ),
    (
        r"탁\s*트인|개방감|시원하게|열린\s*느낌|\b(?:spacious|expansive)\b",
        "가까운 경계 너머로 먼 면까지 시선이 통하게 한다. 화면 끝의 부재를 늘려 보이는 과장된 원근은 피한다.",
    ),
    (
        r"실사|사진\s*같|사실적|포토리얼|\b(?:photoreal|photorealistic|realistic)\b",
        "동일한 빛을 받는 서로 다른 재료를 비교할 수 있게 한다. 가까운 부재의 접점과 먼 면의 대비 차이로 실재감을 만든다.",
    ),
]


def hits(pattern, text):
    """Ignore obvious local negations while leaving the user's wording intact."""
    if not pattern:
        return False
    for match in re.finditer(pattern, text, re.I):
        before, after = text[: match.start()], text[match.end() :]
        if re.search(r"\b(?:no|without|except|avoid|not)\s+(?:a\s+)?$", before, re.I):
            continue
        if re.match(
            r"\s*(?:[은는을를이가도]\s*)?(?:말고|아니|빼고|제외|없이|금지|없[는게]|하지\s*마)", after
        ):
            continue
        return True
    return False


def infer(text):
    shot = next((k for k, v in SHOTS.items() if hits(v.pattern, text)), "street")
    if shot not in {"diagram", "model"}:
        shot = next((k for k in ("plan", "elevation") if hits(SHOTS[k].pattern, text)), shot)
    if shot == "landscape" and hits(r"건물\s*외관|외관\s*투시|가로변\s*외관|\bbuilding exterior\b", text):
        shot = "street"
    if (
        shot == "landscape"
        and hits(SHOTS["tower"].pattern, text)
        and hits(r"타워|아파트\s*외관|고층\s*주거동", text)
    ):
        shot = "tower"
    look = next((k for k, v in LOOKS.items() if hits(v.pattern, text)), "neutral")
    if shot in GRAPHIC and look == "neutral":
        look = "drawing"
    if shot == "model" and "백색" in text:
        look = "white"
    cue = next((k for k, v in CUES.items() if hits(v.pattern, text)), "local")
    return shot, look, cue


def catalog():
    return {
        "shots": {k: v.title for k, v in SHOTS.items()},
        "looks": {k: v.title for k, v in LOOKS.items()},
        "cues": {k: v.title for k, v in CUES.items()},
        "palettes": list(PALETTES.values()),
    }
