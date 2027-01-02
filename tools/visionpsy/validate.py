"""Validation + normalization for a VisionPsy2 extraction (prompt v1).

Pure Python, no dependencies. The same rules are mirrored in
`lib/vision.ts` on the app side so that a malformed or over-confident model
answer can never reach the ledger without a human confirming it.
"""
from __future__ import annotations

import json
import re

FIELDS = ["equipment", "station", "symptom", "severity", "status"]
CONFIDENCE = {"high", "medium", "low", "none"}
STATUSES = {"open", "monitoring", "closed"}
KINDS = {"issue", "change", "safety", "quality", "note"}

STATUS_ALIASES = {
    "active": "open",
    "발생": "open",
    "미조치": "open",
    "unacknowledged": "open",
    "monitoring": "monitoring",
    "watch": "monitoring",
    "watching": "monitoring",
    "on watch": "monitoring",
    "조치중": "monitoring",
    "재확인": "monitoring",
    "temporary": "monitoring",
    "temp fix": "monitoring",
    "closed": "closed",
    "cleared": "closed",
    "resolved": "closed",
    "fixed": "closed",
    "조치완료": "closed",
    "완료": "closed",
}

_KIND_ALIASES = {
    "defect": "quality",
    "불량": "quality",
    "reject": "quality",
    "hazard": "safety",
    "안전": "safety",
    "변경": "change",
    "메모": "note",
}

_CODE_RE = re.compile(r"^([A-Za-z]{2,4})\s*-?\s*(\d{2,4})([A-Za-z]?)$")


_NULLISH = {"none", "null", "n/a", "na", "-", "없음", "unknown"}


def normalize_code(value) -> str | None:
    """'op 140' -> 'OP-140'; strip a leading label; unknown ids stay trimmed."""
    if value is None:
        return None
    s = str(value).strip().strip(".,;:")
    if not s or s.lower() in _NULLISH:
        return None
    s = re.sub(r"^(?:equipment|station|설비|공정|스테이션)\s*[:：]?\s*", "", s, flags=re.I).strip()
    if not s or s.lower() in _NULLISH:
        return None
    m = _CODE_RE.match(s)
    if m:
        return f"{m.group(1).upper()}-{m.group(2)}{(m.group(3) or '').upper()}"
    return re.sub(r"\s+", " ", s)[:40]


def _as_bool(value) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"true", "yes", "1"}
    return bool(value)


def coerce_severity(value):
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)) and int(value) == value and int(value) in (1, 2, 3):
        return int(value)
    if isinstance(value, str):
        m = re.search(r"[123]", value)
        if m:
            return int(m.group(0))
    return None


def coerce_status(value):
    if value is None:
        return None
    s = str(value).strip().lower()
    if s in STATUSES:
        return s
    return STATUS_ALIASES.get(s)


def coerce_kind(value):
    if value is None:
        return None
    s = str(value).strip().lower()
    if s in KINDS:
        return s
    return _KIND_ALIASES.get(s)


def parse_json_answer(text: str) -> dict | None:
    """Pull the first JSON object out of the model answer; None if it is not JSON."""
    if not text:
        return None
    cleaned = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", text)
    cleaned = cleaned.split("[end of text]")[0]
    cleaned = cleaned.replace("<|im_end|>", "")
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        return None
    blob = cleaned[start : end + 1]
    try:
        obj = json.loads(blob)
    except json.JSONDecodeError:
        # A trailing comma is the one harmless slip we repair.
        try:
            obj = json.loads(re.sub(r",\s*([}\]])", r"\1", blob))
        except json.JSONDecodeError:
            return None
    return obj if isinstance(obj, dict) else None


def validate(raw: dict) -> tuple[dict, list[str]]:
    """Return (normalized_extraction, problems). Never raises on odd model output."""
    problems: list[str] = []
    has_handover = _as_bool(raw.get("has_handover"))

    equipment = normalize_code(raw.get("equipment"))
    station = normalize_code(raw.get("station"))
    sym_raw = raw.get("symptom")
    symptom = re.sub(r"\s+", " ", str(sym_raw)).strip().lower() if sym_raw not in (None, "") else None
    if symptom in _NULLISH or symptom == "":
        symptom = None
    if symptom and len(symptom) > 60:
        symptom = symptom[:60].rstrip()
    severity = coerce_severity(raw.get("severity"))
    if raw.get("severity") not in (None, "") and severity is None:
        problems.append("severity out of range")
    status = coerce_status(raw.get("status"))
    if raw.get("status") not in (None, "") and status is None:
        problems.append("status not in enum")
    kind = coerce_kind(raw.get("kind"))
    if raw.get("kind") not in (None, "") and kind is None:
        problems.append("kind not in enum")

    evidence_in = raw.get("evidence") if isinstance(raw.get("evidence"), dict) else {}
    conf_in = raw.get("confidence") if isinstance(raw.get("confidence"), dict) else {}
    evidence = {f: str(evidence_in.get(f) or "")[:200] for f in FIELDS}
    confidence = {}
    for f in FIELDS:
        c = str(conf_in.get(f) or "none").strip().lower()
        confidence[f] = c if c in CONFIDENCE else "none"

    not_visible = []
    nv_in = raw.get("not_visible")
    if isinstance(nv_in, list):
        for item in nv_in:
            f = str(item).strip().lower()
            if f in FIELDS and f not in not_visible:
                not_visible.append(f)

    if station is not None and station == equipment:
        station = None
        problems.append("station duplicated equipment — dropped")

    values = {
        "equipment": equipment,
        "station": station,
        "symptom": symptom,
        "severity": severity,
        "status": status,
    }

    if not has_handover:
        # Nothing to create: clear every extracted value.
        values = {f: None for f in FIELDS}
        confidence = {f: "none" for f in FIELDS}
        evidence = {f: "" for f in FIELDS}
        not_visible = []
        kind = None
    else:
        for f in FIELDS:
            # A field the model itself says it cannot see is never trusted.
            if f in not_visible:
                values[f] = None
                if confidence[f] in ("high", "medium"):
                    confidence[f] = "low"
                    problems.append(f"{f} listed in not_visible but had value — dropped")
                continue
            # A value with confidence "none" is a guess: drop it and ask the human.
            if values[f] is not None and confidence[f] == "none":
                problems.append(f"{f} had a value but confidence none — dropped")
                values[f] = None
                not_visible.append(f)
                continue
            # No value and no doubt recorded -> canonical "not visible".
            if values[f] is None:
                if confidence[f] in ("high", "medium"):
                    problems.append(f"{f} had confidence {confidence[f]} but no value")
                confidence[f] = "low" if confidence[f] == "low" else "none"
                if f not in not_visible:
                    problems.append(f"{f} missing — recorded as not_visible")
                    not_visible.append(f)
            elif confidence[f] == "low" and f not in not_visible:
                # low confidence is allowed with a value, but the app warns.
                pass

    normalized = {
        "has_handover": has_handover,
        "equipment": values["equipment"],
        "station": values["station"],
        "symptom": values["symptom"],
        "severity": values["severity"],
        "status": values["status"],
        "kind": kind,
        "evidence": evidence,
        "confidence": confidence,
        "not_visible": not_visible,
        "note": str(raw.get("note") or "")[:240],
    }
    return normalized, problems
