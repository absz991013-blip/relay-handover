export type EntryKind = "issue" | "change" | "safety" | "quality" | "note";
export type EntryStatus = "open" | "monitoring" | "closed";
export type Severity = 1 | 2 | 3;

/**
 * Provenance for an entry that was read from a photo by VisionPsy2 (Relay
 * Vision Intake). Optional: every older entry simply has no `vision` field.
 */
export interface EntryVision {
  model: string;
  promptVersion: string;
  confidence: Record<string, string>;
  evidence: Record<string, string>;
  notVisible: string[];
  corrections: { field: string; modelValue: string | null; humanValue: string; reason: string; at: string }[];
  latencyS: number | null;
  hasImage: true;
  imageRef: string | null;
  note: string;
}

export interface Shift {
  id: string;
  area: string;
  shiftLabel: string; // A, B, C
  technician: string;
  startedAt: string; // ISO
  endedAt: string | null;
}

export interface Entry {
  id: string;
  shiftId: string;
  body: string;
  kind: EntryKind;
  equipment: string | null;
  station: string | null;
  symptom: string | null;
  actionTaken: string | null;
  status: EntryStatus;
  severity: Severity;
  tags: string[];
  resolution: string | null;
  occurredAt: string; // ISO
  createdAt: string; // ISO
  vision?: EntryVision;
}

export interface Dataset {
  shifts: Shift[];
  entries: Entry[];
}

export interface Pattern {
  id: string;
  title: string;
  equipment: string | null;
  station: string | null;
  symptom: string | null;
  entryIds: string[];
  count: number;
  shiftIds: string[];
  firstSeen: string;
  lastSeen: string;
  openCount: number;
  temporaryCloseCount: number;
  maxSeverity: Severity;
}

export const KIND_LABEL: Record<EntryKind, string> = {
  issue: "Issue",
  change: "Change",
  safety: "Safety",
  quality: "Quality",
  note: "Note",
};

export const STATUS_LABEL: Record<EntryStatus, string> = {
  open: "Open",
  monitoring: "Monitoring",
  closed: "Closed",
};
