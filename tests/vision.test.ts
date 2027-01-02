import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBrief } from "../lib/brief";
import { buildDemoDataset } from "../lib/seed";
import {
  buildCorrections,
  buildVisionEntry,
  confirmAllProposed,
  confirmRow,
  createReview,
  gateReview,
  normalizeVisionCode,
  setRowValue,
  type VisionExtraction,
} from "../lib/vision";

function extraction(overrides: Partial<VisionExtraction> = {}): VisionExtraction {
  return {
    has_handover: true,
    equipment: "OP-140",
    station: null,
    symptom: "servo overheat",
    severity: 2,
    status: "open",
    kind: "issue",
    evidence: { equipment: "OP-140", station: "", symptom: "SERVO OVERHEAT", severity: "9", status: "ACTIVE" },
    confidence: { equipment: "high", station: "none", symptom: "high", severity: "high", status: "high" },
    not_visible: ["station"],
    note: "HMI alarm record",
    ...overrides,
  };
}

const META = { model: "VisionPsy2-850M", promptVersion: "v1", latencyS: 21.4 };

test("a fresh review holds the model answer but is locked until a person confirms", () => {
  const review = createReview(extraction(), META);
  assert.equal(review.rows.equipment.value, "OP-140");
  assert.equal(review.rows.station.notVisible, true);
  assert.equal(review.rows.station.value, "");
  assert.equal(review.rows.equipment.confirmed, false);

  const gate = gateReview(review);
  assert.equal(gate.canSave, false);
  assert.equal(gate.blockers.length, 6, "all six fields start unconfirmed");
  assert.throws(() => buildVisionEntry(review, { shiftId: "s1", occurredAt: "2026-01-02T09:00:00.000Z" }), /gate is locked/i);
});

test("confirming every field as shown unlocks the save gate", () => {
  let review = createReview(extraction(), META);
  review = confirmAllProposed(review);
  // station is not_visible, so it was not swept up by confirm-all
  assert.equal(review.rows.station.confirmed, false);
  assert.equal(gateReview(review).canSave, false);

  review = confirmRow(review, "station");
  assert.equal(review.rows.station.confirmed, true);
  const gate = gateReview(review);
  assert.equal(gate.canSave, true);
  assert.deepEqual(gate.blockers, []);
});

test("editing a confirmed field un-confirms it and records the correction", () => {
  let review = createReview(extraction(), META);
  review = confirmAllProposed(review);
  review = confirmRow(review, "station");
  assert.equal(gateReview(review).canSave, true);

  // The technician fixes the severity the model got wrong (S2 -> S3)
  review = setRowValue(review, "severity", "3");
  assert.equal(review.rows.severity.confirmed, false);
  assert.equal(gateReview(review).canSave, false);

  review = confirmRow(review, "severity");
  assert.equal(gateReview(review).canSave, true);

  const corrections = buildCorrections(review, "2026-01-02T09:00:00.000Z");
  assert.equal(corrections.length, 1);
  assert.deepEqual(corrections[0], {
    field: "severity",
    modelValue: "2",
    humanValue: "3",
    reason: "corrected",
    at: "2026-01-02T09:00:00.000Z",
  });

  const entry = buildVisionEntry(review, { shiftId: "s1", occurredAt: "2026-01-02T09:00:00.000Z", imageRef: "E1.png" });
  assert.equal(entry.severity, 3);
  assert.equal(entry.equipment, "OP-140");
  assert.equal(entry.status, "open");
  assert.equal(entry.kind, "issue");
  assert.equal(entry.symptom, "servo overheat");
  assert.equal(entry.vision?.model, "VisionPsy2-850M");
  assert.equal(entry.vision?.hasImage, true);
  assert.equal(entry.vision?.imageRef, "E1.png");
  assert.deepEqual(entry.vision?.corrections.map((c) => c.field), ["severity"]);
  assert.ok(entry.tags.includes("from-photo"));
});

test("a field the model abstained on must be typed by a human — no silent save", () => {
  // H1-like: blurry note, equipment unreadable, no station at all
  const review0 = createReview(
    extraction({
      equipment: null,
      station: null,
      symptom: "leak test reject",
      severity: 2,
      status: "monitoring",
      kind: "quality",
      not_visible: ["equipment", "station"],
      evidence: { equipment: "", station: "", symptom: "리크테스트 불량", severity: "", status: "조치중" },
      confidence: { equipment: "none", station: "none", symptom: "medium", severity: "medium", status: "medium" },
    }),
    META,
  );
  let review = confirmAllProposed(review0);
  review = confirmRow(review, "equipment");
  review = confirmRow(review, "station");
  // Every row is confirmed, yet there is nowhere to file the issue.
  const blocked = gateReview(review);
  assert.equal(blocked.canSave, false);
  assert.ok(blocked.blockers.includes("Enter at least one of Equipment or Station"));

  review = setRowValue(review, "equipment", "op-210");
  assert.equal(review.rows.equipment.value, "OP-210");
  review = confirmRow(review, "equipment");
  assert.equal(gateReview(review).canSave, true);

  const corrections = buildCorrections(review, "2026-01-02T09:00:00.000Z");
  assert.deepEqual(corrections.map((c) => [c.field, c.modelValue, c.humanValue, c.reason]), [
    ["equipment", null, "OP-210", "filled_blank"],
  ]);
});

test("an unrelated photo can never become an entry", () => {
  const review = createReview(
    extraction({
      has_handover: false,
      equipment: null,
      station: null,
      symptom: null,
      severity: null,
      status: null,
      kind: null,
      evidence: { equipment: "", station: "", symptom: "", severity: "", status: "" },
      confidence: { equipment: "none", station: "none", symptom: "none", severity: "none", status: "none" },
      not_visible: [],
      note: "pressure gauge close-up",
    }),
    META,
  );
  assert.equal(review.hasHandover, false);
  const gate = gateReview(review);
  assert.equal(gate.canSave, false);
  assert.match(gate.blockers[0], /No handover content/);
  assert.throws(() => buildVisionEntry(review, { shiftId: "s1", occurredAt: "2026-01-02T09:00:00.000Z" }));
});

test("invalid select values are refused before confirmation", () => {
  const review = createReview(extraction({ severity: null, status: null, kind: null }), META);
  const same = confirmRow(review, "severity");
  assert.equal(same.rows.severity.confirmed, false);
  const typed = setRowValue(same, "status", "open");
  assert.equal(confirmRow(typed, "status").rows.status.confirmed, true);
  const bad = setRowValue(typed, "severity", "5");
  assert.equal(confirmRow(bad, "severity").rows.severity.confirmed, false);
});

test("codes are normalised the way the ledger stores them", () => {
  assert.equal(normalizeVisionCode("op 140"), "OP-140");
  assert.equal(normalizeVisionCode(" cv-07 "), "CV-07");
  assert.equal(normalizeVisionCode("OP-210."), "OP-210");
  assert.equal(normalizeVisionCode("Line B"), "Line B");
});

test("a confirmed photo entry flows into the brief and the recurrence radar", () => {
  const dataset = buildDemoDataset(new Date("2026-01-02T16:00:00+09:00"));
  const current = dataset.shifts[dataset.shifts.length - 1];
  const before = buildBrief(dataset, current.id);

  let review = createReview(extraction({ equipment: "OP-140", symptom: "servo overheat", severity: 3, status: "open" }), META);
  review = confirmAllProposed(review);
  review = confirmRow(review, "station");
  assert.equal(gateReview(review).canSave, true);
  const input = buildVisionEntry(review, { shiftId: current.id, occurredAt: new Date().toISOString() });
  const entry = { ...input, id: "vision-1", createdAt: new Date().toISOString() };
  const after = buildBrief({ shifts: dataset.shifts, entries: [...dataset.entries, entry] }, current.id);

  assert.equal(after.stats.open, before.stats.open + 1);
  assert.equal(after.stats.severity3, before.stats.severity3 + 1);
  assert.ok(after.firstTen.some((item) => item.entry.id === "vision-1"), "S3 open item ranks in the first ten minutes");
  assert.ok(after.stats.readiness < before.stats.readiness);
  assert.match(after.narrative, /OP-140/);
});
