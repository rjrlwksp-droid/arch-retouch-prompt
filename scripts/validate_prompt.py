#!/usr/bin/env python3
"""Validate an arch-retouch prompt manifest using only the standard library."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any


TARGETS = {"generic", "chatgpt-image", "antigravity-nanobanana"}
IMAGE_ROLES = {
    "original",
    "storyboard",
    "material",
    "lighting",
    "marking",
    "geometry-reference",
}
DECISIONS = {"preserve", "change", "enhance"}
REQUIRED_DOMAINS = {"form", "openings", "facade", "viewpoint"}
ALL_DOMAINS = REQUIRED_DOMAINS | {
    "material",
    "lighting",
    "environment",
    "contact",
    "local",
    "multiview",
    "output",
}
PLACEHOLDERS = (
    re.compile(r"\{\{[^{}]+\}\}"),
    re.compile(r"<[^<>]+>"),
    re.compile(r"\b(?:TODO|TBD|FIXME)\b", re.IGNORECASE),
    re.compile(r"\[(?:입력|미정|작성|PLACEHOLDER)[^\]]*\]", re.IGNORECASE),
    re.compile(r"\[[A-Z][A-Z0-9_]*\]"),
)


def nonempty_string(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def normalized(value: str) -> str:
    return " ".join(value.casefold().split())


def load_json(path_text: str) -> Any:
    if path_text == "-":
        return json.load(sys.stdin)
    with Path(path_text).open("r", encoding="utf-8-sig") as stream:
        return json.load(stream)


# Which user-authorized edits can carry a particular appearance cue.
CUES = {
    "form_light": {"lighting", "material", "local"},
    "contact": {"lighting", "contact", "local"},
    "indirect": {"lighting", "contact", "material", "local"},
    "reflection": {"lighting", "material", "environment", "local"},
    "depth": {"environment", "lighting", "local"},
    "finish": {"material", "local"},
    "weather": {"material", "local"},
    "clean": {"material", "local"},
    "vegetation": {"environment", "material", "local"},
}


def check_realism(data, conditions):
    """Check links to a visible instruction, never claim to judge an image."""
    notes = data.get("realism")
    if not isinstance(notes, list) or not notes:
        return ["realism needs at least one scoped correction"]
    errors = []
    checks = data.get("visual_checks")
    if not checks or not isinstance(checks, list) or not all(nonempty_string(c) for c in checks):
        errors.append("realism requires visual_checks")
    else:
        anchors = [row["anchor"] for row in notes
                   if isinstance(row, dict) and nonempty_string(row.get("anchor"))]
        if len(set(map(normalized, checks))) != 3 or not any(
                anchor in check for anchor in anchors for check in checks):
            errors.append("realism requires three distinct checks including the main visible subject")
    active = {}
    for i, row in enumerate(notes):
        where = f"realism[{i}]"
        if not isinstance(row, dict) or not all(nonempty_string(row.get(k)) for k in
                ("cue", "scale", "condition", "protect", "anchor", "reference")):
            errors.append(f"{where}: specify cue, scale, condition, protect, anchor and reference")
            continue
        cue, scale = row["cue"], row["scale"]
        if scale not in ("scene", "module", "surface") or cue not in CUES:
            errors.append(f"{where}: unknown cue or scale")
            continue
        change = conditions.get(row["condition"], {})
        keep = conditions.get(row["protect"], {})
        if (change.get("decision") not in ("change", "enhance")
                or not isinstance(change.get("domain"), str)
                or change["domain"] not in CUES[cue]):
            errors.append(f"{where}: correction must refer to an allowed change for {cue}")
        if keep.get("decision") != "preserve":
            errors.append(f"{where}: protect must refer to a preservation condition")
        text = change.get("prompt_text")
        if not isinstance(text, str) or not all(row[k] in text for k in ("anchor", "reference")):
            errors.append(f"{where}: include the visible subject and its reference in the editing sentence")
        if normalized(row["anchor"]) == normalized(row["reference"]):
            errors.append(f"{where}: use distinct subject and reference")
        if cue in ("weather", "clean"):
            key = normalized(str(change.get("scope", "")))
            if active.setdefault(key, cue) != cue:
                errors.append(f"{where}: separate adding and removing wear by area")
    return errors


def validate(data: Any, *, realism: bool = False) -> list[str]:
    errors: list[str] = []
    if not isinstance(data, dict):
        return ["root must be a JSON object"]

    if type(data.get("version")) is not int or data.get("version") != 1:
        errors.append("version must be 1")
    if data.get("stage") != "ready":
        errors.append("stage must be ready (draft or missing-original work is not deliverable)")

    targets_value = data.get("targets")
    if not isinstance(targets_value, list) or not targets_value:
        errors.append("targets must be a non-empty array")
        targets = []
    else:
        targets = [item for item in targets_value if isinstance(item, str)]
        if len(targets) != len(targets_value):
            errors.append("targets entries must be strings")
        bad_targets = sorted({item for item in targets if item not in TARGETS})
        if bad_targets:
            errors.append(f"unsupported targets: {', '.join(bad_targets)}")
        if len(targets) != len(set(targets)):
            errors.append("targets must not contain duplicates")

    images = data.get("images")
    if not isinstance(images, list) or not images:
        errors.append("images must be a non-empty array")
        images = []
    image_by_id: dict[str, dict[str, Any]] = {}
    image_ids_in_order: list[str] = []
    original_count = 0
    for index, image in enumerate(images):
        label = f"images[{index}]"
        if not isinstance(image, dict):
            errors.append(f"{label} must be an object")
            continue
        image_id = image.get("id")
        if not nonempty_string(image_id):
            errors.append(f"{label}.id must be a non-empty string")
        elif image_id in image_by_id:
            errors.append(f"duplicate image id: {image_id}")
        else:
            image_by_id[image_id] = image
            image_ids_in_order.append(image_id)
        role = image.get("role")
        if not isinstance(role, str) or role not in IMAGE_ROLES:
            errors.append(f"{label}.role must be one of {sorted(IMAGE_ROLES)}")
            role = None
        roles_value = image.get("roles", [])
        if not isinstance(roles_value, list) or any(
            not isinstance(item, str) or item not in IMAGE_ROLES for item in roles_value
        ):
            errors.append(f"{label}.roles must be an array using {sorted(IMAGE_ROLES)}")
            roles: list[str] = []
        else:
            roles = roles_value
            if len(roles) != len(set(roles)):
                errors.append(f"{label}.roles must not contain duplicates")
            if role in roles:
                errors.append(f"{label}.roles must not repeat the primary role")
        if role == "original" or "original" in roles:
            original_count += 1
        for field in ("confirmed_text", "prompt_text"):
            if not nonempty_string(image.get(field)):
                errors.append(f"{label}.{field} must be a non-empty string")
    if original_count == 0:
        errors.append("at least one image with role original is required")

    conditions = data.get("conditions")
    if not isinstance(conditions, list) or not conditions:
        errors.append("conditions must be a non-empty array")
        conditions = []
    condition_by_id: dict[str, dict[str, Any]] = {}
    domains: set[str] = set()
    decisions_by_key: dict[tuple[str, str], set[str]] = {}
    for index, condition in enumerate(conditions):
        label = f"conditions[{index}]"
        if not isinstance(condition, dict):
            errors.append(f"{label} must be an object")
            continue
        condition_id = condition.get("id")
        if not nonempty_string(condition_id):
            errors.append(f"{label}.id must be a non-empty string")
        elif condition_id in condition_by_id:
            errors.append(f"duplicate condition id: {condition_id}")
        else:
            condition_by_id[condition_id] = condition
        domain = condition.get("domain")
        if not isinstance(domain, str) or domain not in ALL_DOMAINS:
            errors.append(f"{label}.domain must be one of {sorted(ALL_DOMAINS)}")
        else:
            domains.add(domain)
        decision = condition.get("decision")
        if not isinstance(decision, str) or decision not in DECISIONS:
            errors.append(f"{label}.decision must be one of {sorted(DECISIONS)}")
        if condition.get("status") != "confirmed":
            errors.append(f"{label}.status must be confirmed")
        for field in ("scope", "attribute", "confirmed_text", "prompt_text"):
            if not nonempty_string(condition.get(field)):
                errors.append(f"{label}.{field} must be a non-empty string")
        if (isinstance(decision, str) and decision in DECISIONS
                and all(nonempty_string(condition.get(field)) for field in ("scope", "attribute"))):
            key = (normalized(condition["scope"]), normalized(condition["attribute"]))
            decisions_by_key.setdefault(key, set()).add(decision)

    for domain in sorted(REQUIRED_DOMAINS - domains):
        errors.append(f"required condition domain missing: {domain}")
    if original_count > 1 and "multiview" not in domains:
        errors.append("multiple original images require a multiview condition")
    for (scope, attribute), decisions in decisions_by_key.items():
        if "preserve" in decisions and decisions & {"change", "enhance"}:
            errors.append(
                "condition conflict for normalized scope/attribute "
                f"'{scope}'/'{attribute}': {', '.join(sorted(decisions))}"
            )

    for field in ("unresolved", "remaining_slots"):
        value = data.get(field)
        if not isinstance(value, list):
            errors.append(f"{field} must be an array")
        elif value:
            errors.append(f"{field} must be empty for a ready prompt")

    prompts = data.get("prompts")
    if not isinstance(prompts, dict):
        errors.append("prompts must be an object")
        prompts = {}
    if set(prompts) != set(targets):
        missing = sorted(set(targets) - set(prompts))
        extra = sorted(set(prompts) - set(targets))
        if missing:
            errors.append(f"prompts missing target keys: {', '.join(missing)}")
        if extra:
            errors.append(f"prompts contain unrequested target keys: {', '.join(extra)}")

    expected_condition_ids = set(condition_by_id)
    expected_image_ids = set(image_by_id)
    for target in targets:
        prompt = prompts.get(target)
        label = f"prompts.{target}"
        if not isinstance(prompt, dict):
            errors.append(f"{label} must be an object")
            continue
        condition_ids = prompt.get("condition_ids")
        image_ids = prompt.get("image_ids")
        body = prompt.get("body")
        if not isinstance(condition_ids, list) or any(not nonempty_string(item) for item in condition_ids):
            errors.append(f"{label}.condition_ids must be an array of non-empty strings")
            condition_ids = []
        if not isinstance(image_ids, list) or any(not nonempty_string(item) for item in image_ids):
            errors.append(f"{label}.image_ids must be an array of non-empty strings")
            image_ids = []
        if set(condition_ids) != expected_condition_ids:
            errors.append(f"{label}.condition_ids must reference every condition exactly")
        if len(condition_ids) != len(set(condition_ids)):
            errors.append(f"{label}.condition_ids must not contain duplicates")
        if set(image_ids) != expected_image_ids:
            errors.append(f"{label}.image_ids must reference every image exactly")
        if len(image_ids) != len(set(image_ids)):
            errors.append(f"{label}.image_ids must not contain duplicates")
        if image_ids != image_ids_in_order:
            errors.append(f"{label}.image_ids order must match images order")
        if not nonempty_string(body):
            errors.append(f"{label}.body must be a non-empty string")
            continue
        for placeholder in PLACEHOLDERS:
            if placeholder.search(body):
                errors.append(f"{label}.body contains an unresolved placeholder: {placeholder.pattern}")
        for condition_id, condition in condition_by_id.items():
            text = condition.get("prompt_text")
            if nonempty_string(text) and text not in body:
                errors.append(f"{label}.body missing prompt_text for condition {condition_id}")
        for image_id, image in image_by_id.items():
            text = image.get("prompt_text")
            if nonempty_string(text) and text not in body:
                errors.append(f"{label}.body missing prompt_text for image {image_id}")

    visual_checks = data.get("visual_checks")
    if visual_checks is not None and (
        not isinstance(visual_checks, list)
        or len(visual_checks) != 3
        or any(not nonempty_string(item) for item in visual_checks)
    ):
        errors.append("visual_checks must contain exactly three non-empty strings")

    if realism or "realism" in data:
        errors.extend(check_realism(data, condition_by_id))
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", help="UTF-8 JSON file, or - for stdin")
    parser.add_argument("--realism", action="store_true", help="require grounded appearance edits with a protected condition")
    parser.add_argument("--emit", choices=sorted(TARGETS), help="print only the validated body for one requested target")
    args = parser.parse_args()
    try:
        data = load_json(args.manifest)
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        print(f"ERROR: cannot read valid UTF-8 JSON: {exc}", file=sys.stderr)
        return 2

    errors = validate(data, realism=args.realism)
    if errors:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
        return 1

    if args.emit:
        if args.emit not in data["prompts"]:
            parser.error("selected target is absent from this manifest")
        print(data["prompts"][args.emit]["body"])
        return 0
    print(
        "PASS: "
        f"{len(data['conditions'])} conditions, "
        f"{len(data['images'])} images, "
        f"{len(data['targets'])} targets"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
