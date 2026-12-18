"""Checks for explicitly declared architectural edits. No files or image services are opened."""
from __future__ import annotations

from fractions import Fraction
import posixpath
import re
import unicodedata


def norm(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def key(value):
    # Treat punctuation separating a list of attributes like whitespace.
    return " ".join(re.sub(r"[·ㆍ,，、]", " ", norm(value)).split())


def unique_names(items):
    return (isinstance(items, list) and bool(items)
            and all(isinstance(x, str) and norm(x) for x in items)
            and len(set(map(norm, items))) == len(items))


def file_key(name):
    return posixpath.normpath(norm(name).replace("\\", "/"))


# Only explicit attachment numbers, not counts, AR, sizes or the design revision number.
_NUMBER = re.compile(
    r"(?:이미지|\bimage)\s*#?\s*([0-9]{1,6})(?![0-9])"
    r"(?!\s*(?:(?:장|개|컷)(?:을|를|의|이|가|과|와|에|에서|으로|만)?(?![가-힣])"
    r"|번\s*수정|[×x:]\s*\d|px\b|[.]\d))", re.I)
_BASE = re.compile(
    r"이미지\s*#?\s*([0-9]{1,6})\s*(?:을|를|은|는)?\s*"
    r"(?:편집\s*베이스|편집\s*원본|원본)(?:으로|로)\s*"
    r"(?:사용|선택|지정)(?:한다|해|하여|하세요|합니다|하고|하라)(?![가-힣])")
_GEOMETRY = re.compile(r"형[상태]|위치|크기|개수|수량|높이|높낮이|배치|폭|너비|단차|분할|층수|매스|지붕선|"
                       r"시점|화각|투영|구도|프레이밍|\b(?:geometry|layout|position|size|count|camera|framing)\b", re.I)


def image_numbers(text):
    return [int(m) for m in _NUMBER.findall(text)]


def check_images(images, conditions, bodies):
    errors, files = [], set()
    for i, image in enumerate(images, 1):
        roles = {image["role"], *image.get("roles", [])}
        if "original" in image.get("roles", []):
            errors.append(f"images[{i-1}]: original must be the primary role")
        if {"original", "geometry-reference"} <= roles:
            errors.append(f"images[{i-1}]: the edit base cannot also be a prior geometry reference")
        if "file" in image:
            name = image["file"]
            if not isinstance(name, str) or not norm(name) or file_key(name) in {".", ".."}:
                errors.append(f"images[{i-1}].file needs an attachment identifier")
            elif file_key(name) in files:
                errors.append(f"images[{i-1}]: duplicate attachment, combine its roles in one row")
            else:
                files.add(file_key(name))
        nums = image_numbers(image["prompt_text"])
        if nums and i not in nums:
            errors.append(f"images[{i-1}]: instruction does not refer to attachment {i}")
    for target, text in bodies.items():
        bases = set(map(int, _BASE.findall(text)))
        for n in set(image_numbers(text)) | bases:
            if not 1 <= n <= len(images):
                errors.append(f"{target}: no attachment {n}")
            elif n in bases and images[n-1]["role"] != "original":
                errors.append(f"{target}: image {n} is a reference, not the approved edit base")
    for row in conditions:
        if row["decision"] == "preserve":
            continue
        for n in set(image_numbers(row["prompt_text"])):
            if not 1 <= n <= len(images):
                continue
            image = images[n-1]
            roles = {image["role"], *image.get("roles", [])} - {"marking"}
            # References authorize only their declared function. Markings can specify
            # edit location, not appearance. A prohibition can still cite an image.
            if roles == {"geometry-reference"} and row["domain"] in {"material", "lighting", "environment"}:
                errors.append(f"{row['id']}: image {n} supplies geometry only, separate preservation from appearance")
            if (roles and roles <= {"material", "lighting"}
                    and row["domain"] in {"form", "openings", "facade", "viewpoint"}
                    and _GEOMETRY.search(row["attribute"])):
                errors.append(f"{row['id']}: image {n} supplies appearance only, separate appearance from geometry")
    return errors


def check_limits(limits, conditions, images, bodies):
    """An opt-in allowlist for local work, in the same language as confirmed conditions."""
    if (not isinstance(limits, dict) or set(limits) != {"allow", "protect"}
            or not isinstance(limits["allow"], dict) or not unique_names(list(limits["allow"]))
            or not unique_names(limits["protect"])):
        return ["edit_limits requires allow {scope: [attributes]} and protect [scopes]"]
    allow, protected = set(), set(map(key, limits["protect"]))
    if len(protected) != len(limits["protect"]) or "" in protected:
        return ["edit_limits.protect needs distinct named scopes"]
    seen, errors = set(), []
    for scope, attrs in limits["allow"].items():
        s = key(scope)
        if (not s or s in seen or not unique_names(attrs) or not all(map(key, attrs))
                or len(set(map(key, attrs))) != len(attrs)):
            return ["edit_limits.allow needs distinct scopes and nonempty, distinct attribute lists"]
        seen.add(s)
        if s in protected:
            errors.append(f"edit_limits: '{scope}' is both editable and protected")
        allow.update((s, key(a)) for a in attrs)
    kept = [key(row["prompt_text"]) for row in conditions if row["decision"] == "preserve"]
    for scope in sorted(protected):
        if not any(scope in sentence for sentence in kept):
            errors.append(f"edit_limits: include '{scope}' in a preservation instruction")
    for row in conditions:
        if row["decision"] not in {"change", "enhance"}:
            continue
        scope = key(row["scope"])
        if scope in protected:
            errors.append(f"{row['id']}: protected scope '{row['scope']}'")
        elif (scope, key(row["attribute"])) not in allow:
            errors.append(f"{row['id']}: scope or attribute outside confirmed edit_limits")
    # In a bounded edit, an extra sentence outside every approved instruction
    # can silently widen the request on just one of the two output tools.
    fragments = sorted((row["prompt_text"] for row in images+conditions),key=len,reverse=True)
    for target, text in bodies.items():
        for fragment in fragments:
            text = text.replace(fragment," ")
        if re.search(r"\w", text):
            errors.append(f"{target}: text outside approved image and condition instructions in bounded edit")
    return errors


_AR_WORD = r"(?:종횡비|화면\s*비(?:율)?|가로\s*세로\s*비(?:율)?|출력\s*비(?:율)?|\baspect\s*ratio\b)"
_AR = re.compile(r"(?:\bAR\b|" + _AR_WORD + r")\s*(?:는|은|를|을|=|:)?\s*(\d{1,8})\s*:\s*(\d{1,8})(?!\d)", re.I)
_RATIO = re.compile(r"(?<!\d)(\d{1,8})\s*:\s*(\d{1,8})(?!\d)")
_AR_SUFFIX = re.compile(r"(?<!\d)(\d{1,8})\s*:\s*(\d{1,8})\s*(?:"
                        +_AR_WORD+r"|비율로\s*(?:출력|저장|크롭))", re.I)
_FINAL_SIZE = re.compile(
    r"(?:최종\s*(?:해상도|크기|출력(?:\s*크기)?)|출력\s*(?:해상도|크기|사이즈)|\boutput\s*size)"
    r"\s*(?:는|은|를|을|=|:)?\s*(\d{1,8})\s*[×x]\s*(\d{1,8})(?!\d)", re.I)


def size_ratio(size, label, errors):
    if not (isinstance(size, list) and len(size) == 2
            and all(type(n) is int and n > 0 for n in size)):
        errors.append(f"{label}: use two positive integer pixel dimensions")
        return None
    return Fraction(*size)


def check_output(data, conditions, bodies):
    """Compare actual ratios, not model-specific resolution presets."""
    errors, ratios = [], set()
    for target, text in bodies.items():
        for a, b in _AR.findall(text) + _AR_SUFFIX.findall(text):
            if not int(a) or not int(b):
                errors.append(f"{target}: zero in an aspect ratio")
            else:
                ratios.add(Fraction(int(a), int(b)))
        for w, h in _FINAL_SIZE.findall(text):
            pair = [int(w), int(h)]
            measured = size_ratio(pair, target, errors)
            if measured:
                ratios.add(measured)
                out = data.get("output")
                if isinstance(out, dict) and "size" in out and out["size"] != pair:
                    errors.append(f"{target}: pixel dimensions differ from output.size")
    src = None
    for image in data["images"]:
        if "size" in image:
            pair = size_ratio(image["size"], image["id"]+".size", errors)
            if image["role"] == "original":
                src = pair
    out = data.get("output", {})
    if "output" in data and (not isinstance(out, dict) or not out
                             or set(out) - {"aspect_ratio", "size", "ratio_change"}):
        return errors + ["output: use aspect_ratio, size or ratio_change"]
    ratio = out.get("aspect_ratio")
    if "aspect_ratio" in out and ratio != "original":
        m = _RATIO.fullmatch(ratio.strip()) if isinstance(ratio, str) else None
        if not m or not all(map(int, m.groups())):
            errors.append("output.aspect_ratio must be original or a positive W:H")
        else:
            ratios.add(Fraction(*map(int, m.groups())))
    if "size" in out:
        dest = size_ratio(out["size"], "output.size", errors)
        if dest:
            ratios.add(dest)
    if len(ratios) > 1:
        errors.append("output: declared aspect ratio, dimensions or target instructions disagree")
    if not out and not ratios:
        return errors
    locked = any(
        row["domain"] in {"viewpoint", "output"} and row["decision"] == "preserve"
        and re.search(_AR_WORD, row["attribute"]+" "+row["prompt_text"], re.I)
        for row in conditions.values())
    change = out.get("ratio_change")
    if "ratio_change" in out:
        row = conditions.get(change) if isinstance(change, str) else None
        if (not row or row["domain"] not in {"viewpoint", "output"} or row["decision"] != "change"
                or row["status"] != "confirmed" or len(ratios) != 1):
            errors.append("output.ratio_change needs a confirmed ratio change and its target ratio")
        elif locked or ratio == "original":
            errors.append("output.ratio_change conflicts with the protected original ratio")
        else:
            for field in ("confirmed_text","prompt_text"):
                values = {Fraction(int(a),int(b)) for a,b in _RATIO.findall(row[field]) if int(a) and int(b)}
                if not ratios <= values:
                    errors.append(f"{change}: approved ratio missing from {field}")
    elif src and ratios and ratios != {src}:
        errors.append("output changes the original aspect ratio without a confirmed ratio_change")
    return errors
