import type { Entry, EntryKind, EntryStatus, EntryVision, Severity } from "./types";
import { parseEntry } from "./parser";

export type { EntryVision };

/** Core fields the model extracts, with an evidence quote and confidence. */
export type VisionCoreField = "equipment" | "station" | "symptom" | "severity" | "status";
/** Every field a technician reviews before the entry is saved. */
export type VisionField = VisionCoreField | "kind";
export type VisionConfidence = "high" | "medium" | "low" | "none";

export const VISION_CORE_FIELDS: VisionCoreField[] = ["equipment", "station", "symptom", "severity", "status"];
export const VISION_FIELDS: VisionField[] = [...VISION_CORE_FIELDS, "kind"];

export const FIELD_LABEL: Record<VisionField, string> = {
  equipment: "Equipment",
  station: "Station",
  symptom: "Symptom",
  severity: "Severity",
  status: "Status",
  kind: "Kind",
};

/** The JSON shape defined in tools/visionpsy/schema.json (prompt v1). */
export interface VisionExtraction {
  has_handover: boolean;
  equipment: string | null;
  station: string | null;
  symptom: string | null;
  severity: Severity | null;
  status: EntryStatus | null;
  kind: EntryKind | null;
  evidence: Record<VisionCoreField, string>;
  confidence: Record<VisionCoreField, VisionConfidence>;
  not_visible: VisionCoreField[];
  note: string;
}

export interface VisionCorrection {
  field: VisionField;
  modelValue: string | null;
  humanValue: string;
  reason: "corrected" | "filled_blank";
  at: string; // ISO
}

export interface ReviewRow {
  field: VisionField;
  /** What the model proposed (null when it abstained). */
  modelValue: string | null;
  /** Current value shown in the input — what the technician will save. */
  value: string;
  confidence: VisionConfidence;
  evidence: string;
  notVisible: boolean;
  confirmed: boolean;
}

export interface VisionReview {
  hasHandover: boolean;
  rows: Record<VisionField, ReviewRow>;
  note: string;
  model: string;
  promptVersion: string;
  latencyS: number | null;
  notVisible: VisionCoreField[];
  evidence: Record<VisionCoreField, string>;
  confidence: Record<VisionCoreField, VisionConfidence>;
}

export interface ReviewMeta {
  model: string;
  promptVersion: string;
  latencyS?: number | null;
}

const CODE_RE = /^([A-Za-z]{2,4})\s*-?\s*(\d{2,4})([A-Za-z]?)$/;

export function normalizeVisionCode(value: string): string {
  const raw = value.trim().replace(/^[,.;:]+|[,.;:]+$/g, "");
  const m = raw.match(CODE_RE);
  if (m) return `${m[1].toUpperCase()}-${m[2]}${(m[3] ?? "").toUpperCase()}`;
  return raw.replace(/\s+/g, " ").slice(0, 40);
}

function modelValueOf(extraction: VisionExtraction, field: VisionField): string | null {
  if (field === "kind") return extraction.kind ?? null;
  const value = extraction[field];
  if (value === null || value === undefined) return null;
  return String(value);
}

/** Turn a model answer into an editable, locked review — nothing is saved yet. */
export function createReview(extraction: VisionExtraction, meta: ReviewMeta): VisionReview {
  const notVisible = new Set<VisionCoreField>(extraction.not_visible ?? []);
  const rows = {} as Record<VisionField, ReviewRow>;
  for (const field of VISION_FIELDS) {
    const isCore = field !== "kind";
    const modelValue = extraction.has_handover ? modelValueOf(extraction, field) : null;
    rows[field] = {
      field,
      modelValue,
      value: modelValue ?? "",
      confidence: isCore ? extraction.confidence?.[field as VisionCoreField] ?? "none" : modelValue ? "medium" : "none",
      evidence: isCore ? extraction.evidence?.[field as VisionCoreField] ?? "" : "",
      notVisible: isCore && notVisible.has(field as VisionCoreField),
      confirmed: false,
    };
  }
  return {
    hasHandover: extraction.has_handover,
    rows,
    note: extraction.note ?? "",
    model: meta.model,
    promptVersion: meta.promptVersion,
    latencyS: meta.latencyS ?? null,
    notVisible: extraction.not_visible ?? [],
    evidence: extraction.evidence ?? ({} as Record<VisionCoreField, string>),
    confidence: extraction.confidence ?? ({} as Record<VisionCoreField, VisionConfidence>),
  };
}

/** Whether a typed value is acceptable for a given field. Blank is fine only for optional fields. */
export function isRowValueValid(field: VisionField, raw: string): boolean {
  const value = raw.trim();
  switch (field) {
    case "equipment":
    case "station":
      return value.length <= 30;
    case "symptom":
      return value.length <= 60;
    case "severity":
      return value === "1" || value === "2" || value === "3";
    case "status":
      return value === "open" || value === "monitoring" || value === "closed";
    case "kind":
      return value === "issue" || value === "change" || value === "safety" || value === "quality" || value === "note";
  }
}

export function setRowValue(review: VisionReview, field: VisionField, rawValue: string): VisionReview {
  const row = review.rows[field];
  const value = field === "equipment" || field === "station" ? rawValue.toUpperCase() : rawValue;
  return {
    ...review,
    rows: { ...review.rows, [field]: { ...row, value, confirmed: false } },
  };
}

/** Confirm the value as shown. A row only locks once its value is valid. */
export function confirmRow(review: VisionReview, field: VisionField): VisionReview {
  const row = review.rows[field];
  if (!isRowValueValid(field, row.value)) return review;
  return {
    ...review,
    rows: { ...review.rows, [field]: { ...row, confirmed: true } },
  };
}

export function unconfirmRow(review: VisionReview, field: VisionField): VisionReview {
  const row = review.rows[field];
  return { ...review, rows: { ...review.rows, [field]: { ...row, confirmed: false } } };
}

/** Confirm every row the model actually proposed and that is still untouched. */
export function confirmAllProposed(review: VisionReview): VisionReview {
  if (!review.hasHandover) return review;
  const rows = { ...review.rows };
  for (const field of VISION_FIELDS) {
    const row = rows[field];
    if (row.notVisible) continue;
    if (row.modelValue === null) continue;
    if (row.value === row.modelValue && isRowValueValid(field, row.value)) {
      rows[field] = { ...row, confirmed: true };
    }
  }
  return { ...review, rows };
}

export interface GateResult {
  canSave: boolean;
  blockers: string[];
}

/**
 * The save gate: every field must be confirmed by a person, at least one of
 * equipment/station must be filled, and severity/status/kind must be valid.
 */
export function gateReview(review: VisionReview): GateResult {
  const blockers: string[] = [];
  if (!review.hasHandover) {
    return { canSave: false, blockers: ["No handover content in this photo — nothing to save."] };
  }
  for (const field of VISION_FIELDS) {
    const row = review.rows[field];
    if (!isRowValueValid(field, row.value)) {
      blockers.push(`${FIELD_LABEL[field]}: value is not valid`);
      continue;
    }
    if (!row.confirmed) blockers.push(`${FIELD_LABEL[field]}: not confirmed yet`);
  }
  const equipment = review.rows.equipment.value.trim();
  const station = review.rows.station.value.trim();
  if (!equipment && !station) blockers.push("Enter at least one of Equipment or Station");
  return { canSave: blockers.length === 0, blockers };
}

/** Field-by-field difference between the model answer and the saved value. */
export function buildCorrections(review: VisionReview, at: string): VisionCorrection[] {
  const corrections: VisionCorrection[] = [];
  for (const field of VISION_FIELDS) {
    const row = review.rows[field];
    const human = row.value.trim();
    const model = row.modelValue === null ? null : row.modelValue.trim();
    if (model === null && human === "") continue;
    const same = model !== null && model.toLowerCase() === human.toLowerCase();
    if (same) continue;
    corrections.push({
      field,
      modelValue: model,
      humanValue: human,
      reason: model === null ? "filled_blank" : "corrected",
      at,
    });
  }
  return corrections;
}

function defaultWhat(kind: EntryKind): string {
  if (kind === "change") return "part change";
  if (kind === "note") return "note";
  if (kind === "safety") return "safety note";
  return "issue";
}

export interface BuildEntryOptions {
  shiftId: string;
  occurredAt: string;
  at?: string;
  imageRef?: string | null;
}

/**
 * Build the ledger entry from a confirmed review. Throws if the gate is still
 * locked — callers must not be able to bypass the human confirmation step.
 */
export function buildVisionEntry(review: VisionReview, options: BuildEntryOptions): Omit<Entry, "id" | "createdAt"> {
  const gate = gateReview(review);
  if (!gate.canSave) throw new Error(`Vision gate is locked: ${gate.blockers.join("; ")}`);
  const at = options.at ?? new Date().toISOString();
  const equipment = review.rows.equipment.value.trim() || null;
  const station = review.rows.station.value.trim() || null;
  const symptom = review.rows.symptom.value.trim().toLowerCase() || null;
  const severity = Number(review.rows.severity.value) as Severity;
  const status = review.rows.status.value as EntryStatus;
  const kind = review.rows.kind.value as EntryKind;

  const where = equipment ?? station ?? "Line";
  const what = symptom ?? defaultWhat(kind);
  const body = `${where} — ${what}${kind === "change" ? " (change)" : ""}. Read from a photo, confirmed on screen.`;
  const parsed = parseEntry(body);
  const tags = Array.from(new Set([...parsed.tags, "from-photo"]));

  const vision: EntryVision = {
    model: review.model,
    promptVersion: review.promptVersion,
    confidence: review.confidence,
    evidence: review.evidence,
    notVisible: review.notVisible,
    corrections: buildCorrections(review, at),
    latencyS: review.latencyS,
    hasImage: true,
    imageRef: options.imageRef ?? null,
    note: review.note,
  };

  return {
    shiftId: options.shiftId,
    body,
    kind,
    equipment,
    station,
    symptom,
    actionTaken: null,
    status,
    severity,
    tags,
    resolution: null,
    occurredAt: options.occurredAt,
    vision,
  };
}
