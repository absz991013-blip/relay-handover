#!/usr/bin/env python3
"""Unit tests for tools/visionpsy/validate.py —  python3 -m unittest tools/visionpsy/test_validate.py"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from validate import normalize_code, parse_json_answer, validate  # noqa: E402


def base(**over):
    raw = {
        "has_handover": True,
        "equipment": "OP-140",
        "station": None,
        "symptom": "servo overheat",
        "severity": 2,
        "status": "open",
        "kind": "issue",
        "evidence": {"equipment": "OP-140", "station": "", "symptom": "SERVO OVERHEAT", "severity": "2", "status": "ACTIVE"},
        "confidence": {"equipment": "high", "station": "none", "symptom": "high", "severity": "high", "status": "high"},
        "not_visible": ["station"],
        "note": "",
    }
    raw.update(over)
    return raw


class ValidateTests(unittest.TestCase):
    def test_parse_json_from_chatty_output(self):
        text = "\n```json\n{\"has_handover\": true, \"equipment\": \"OP-140\"}\n```\n<|im_end|>"
        self.assertEqual(parse_json_answer(text)["equipment"], "OP-140")
        self.assertIsNone(parse_json_answer("I cannot read this image."))

    def test_not_visible_forces_null_and_never_trusts_the_value(self):
        data, problems = validate(base(equipment="OP-140", not_visible=["equipment", "station"]))
        self.assertIsNone(data["equipment"])
        self.assertEqual(data["confidence"]["equipment"], "low")
        self.assertTrue(any("not_visible" in p for p in problems))

    def test_value_with_confidence_none_is_dropped(self):
        data, problems = validate(base(severity=3, confidence={**base()["confidence"], "severity": "none"}))
        self.assertIsNone(data["severity"])
        self.assertIn("severity", data["not_visible"])
        self.assertTrue(any("confidence none" in p for p in problems))

    def test_has_handover_false_clears_everything(self):
        data, _ = validate(base(has_handover=False))
        self.assertFalse(data["has_handover"])
        for f in ("equipment", "station", "symptom", "severity", "status", "kind"):
            self.assertIsNone(data[f])
        self.assertEqual(data["not_visible"], [])

    def test_enums_and_aliases(self):
        data, _ = validate(base(status="조치중", kind="불량", severity="3점"))
        self.assertEqual(data["status"], "monitoring")
        self.assertEqual(data["kind"], "quality")
        self.assertEqual(data["severity"], 3)
        data, problems = validate(base(status="maybe?", kind="weird", severity=9))
        self.assertIsNone(data["status"])
        self.assertIsNone(data["kind"])
        self.assertIsNone(data["severity"])
        self.assertGreaterEqual(len(problems), 3)

    def test_nullish_strings_and_code_normalisation(self):
        self.assertIsNone(normalize_code("none"))
        self.assertEqual(normalize_code("op 140"), "OP-140")
        self.assertEqual(normalize_code("STATION: OP-210"), "OP-210")
        data, _ = validate(base(symptom="none", equipment="op-210", station="STATION: OP-210"))
        self.assertIsNone(data["symptom"])
        self.assertEqual(data["equipment"], "OP-210")
        self.assertIsNone(data["station"])  # duplicate of equipment is dropped
        data, _ = validate(base(symptom="N/A", station=None, not_visible=["station", "symptom"]))
        self.assertIsNone(data["symptom"])

    def test_missing_value_without_doubt_is_canonical_not_visible(self):
        data, problems = validate(base(station=None, not_visible=[]))
        self.assertIn("station", data["not_visible"])
        self.assertEqual(data["confidence"]["station"], "none")
        self.assertTrue(any("station" in p for p in problems))


if __name__ == "__main__":
    unittest.main()
