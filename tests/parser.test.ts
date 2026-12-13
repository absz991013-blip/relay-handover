import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEntry } from "../lib/parser";

test("reads a torque drift that was re-zeroed and left on watch", () => {
  const parsed = parseEntry(
    "OP-140 bolt runner #3 torque drifting up 5 Nm after lunch. Re-zeroed the transducer, ran 10 OK. Watching.",
  );
  assert.equal(parsed.equipment, "OP-140");
  assert.equal(parsed.station, "OP-140");
  assert.equal(parsed.symptom, "Torque drift");
  assert.equal(parsed.status, "monitoring");
  assert.equal(parsed.severity, 2);
  assert.ok(parsed.tags.includes("torque"));
  assert.ok(parsed.tags.includes("temp-fix"));
});

test("reads Korean shorthand the same way", () => {
  const parsed = parseEntry("밤새 OP-210 링 삽입 불량 간헐 발생. 지그 청소 후 확인 중.");
  assert.equal(parsed.equipment, "OP-210");
  assert.equal(parsed.kind, "quality");
  assert.equal(parsed.status, "monitoring");
  assert.equal(parsed.severity, 2);
});

test("safety wins over the other kinds", () => {
  const parsed = parseEntry("Coolant puddle by the walkway, slipped on it. Marked and wiped.");
  assert.equal(parsed.kind, "safety");
  assert.equal(parsed.severity, 3);
});

test("a cleared jam is closed, not open", () => {
  const parsed = parseEntry("CV-07 conveyor jammed at the transfer. Cleared it, cleaned the photo-eye.");
  assert.equal(parsed.equipment, "CV-07");
  assert.equal(parsed.status, "closed");
  assert.equal(parsed.symptom, "Jam / stuck");
});

test("pulls the action after an arrow", () => {
  const parsed = parseEntry("OP-140 #3 torque 4 Nm high. → recalibrated the transducer");
  assert.equal(parsed.actionTaken, "recalibrated the transducer");
});

test("does not mistake a unit for equipment", () => {
  const parsed = parseEntry("Torque was 12 NM over spec on the bolt runner.");
  assert.equal(parsed.equipment, null);
});

test("Korean equipment words are normalised", () => {
  const parsed = parseEntry("프레스 금형 교체 완료. 다음 교대 확인.");
  assert.equal(parsed.equipment, "Press");
  assert.equal(parsed.kind, "change");
});
