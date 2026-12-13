import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBrief } from "../lib/brief";
import { entrySimilarity, findPatterns, isTemporaryClose } from "../lib/recurrence";
import { buildDemoDataset } from "../lib/seed";
import type { Entry } from "../lib/types";

function entry(overrides: Partial<Entry>): Entry {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    shiftId: overrides.shiftId ?? "s1",
    body: overrides.body ?? "",
    kind: overrides.kind ?? "issue",
    equipment: overrides.equipment ?? null,
    station: overrides.station ?? null,
    symptom: overrides.symptom ?? null,
    actionTaken: overrides.actionTaken ?? null,
    status: overrides.status ?? "open",
    severity: overrides.severity ?? 1,
    tags: overrides.tags ?? [],
    resolution: overrides.resolution ?? null,
    occurredAt: overrides.occurredAt ?? "2026-12-01T08:00:00.000Z",
    createdAt: overrides.createdAt ?? "2026-12-01T08:00:00.000Z",
  };
}

test("same failure in different words clusters together", () => {
  const a = entry({ body: "OP-140 torque drifting 4 Nm, re-zeroed", equipment: "OP-140", symptom: "Torque drift", status: "monitoring" });
  const b = entry({ body: "OP-140 #3 torque drift again, recalibrated", equipment: "OP-140", symptom: "Torque drift", status: "monitoring" });
  assert.ok(entrySimilarity(a, b) >= 0.5);
  const patterns = findPatterns([a, b]);
  assert.equal(patterns.length, 1);
  assert.equal(patterns[0].count, 2);
});

test("a different station with a different symptom stays separate", () => {
  const a = entry({ body: "LK-03 leak test rejected two units", equipment: "LK-03", symptom: "Leak test reject", kind: "quality" });
  const b = entry({ body: "PR-210 die change ran long", equipment: "PR-210", symptom: null, kind: "change" });
  assert.ok(entrySimilarity(a, b) < 0.5);
  assert.equal(findPatterns([a, b]).length, 0);
});

test("a monitoring entry counts as a temporary close", () => {
  const a = entry({ body: "CV-07 jam again, bypassed the photo-eye to keep running", status: "monitoring" });
  assert.equal(isTemporaryClose(a), true);
});

test("the demo floor produces the brief the app shows", () => {
  const dataset = buildDemoDataset(new Date("2026-12-13T16:40:00+09:00"));
  const current = dataset.shifts[dataset.shifts.length - 1];
  const brief = buildBrief(dataset, current.id);

  assert.equal(dataset.shifts.length, 12);
  assert.ok(brief.open.length >= 5, "carry-over should not be empty");
  assert.equal(brief.firstTen.length, 4);
  assert.ok(brief.stats.patterns >= 3, "radar should find the recurring failures");
  assert.ok(brief.stats.readiness < 100);
  assert.match(brief.narrative, /FIRST 10 MINUTES/);
  assert.ok(brief.watch.some((pattern) => pattern.temporaryCloseCount > 0));
});

test("an item raised three shifts ago is aged, not forgotten", () => {
  const dataset = buildDemoDataset(new Date("2026-12-13T16:40:00+09:00"));
  const current = dataset.shifts[dataset.shifts.length - 1];
  const brief = buildBrief(dataset, current.id);
  assert.ok(brief.open.some((item) => item.age >= 3));
  assert.ok(brief.firstTen.some((item) => item.age >= 2));
});
