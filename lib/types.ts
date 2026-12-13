export type EntryKind = "issue" | "change" | "safety" | "quality" | "note";
export type EntryStatus = "open" | "monitoring" | "closed";
export type Severity = 1 | 2 | 3;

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
