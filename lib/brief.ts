import { ageInShifts, daysBetween, findPatterns } from "./recurrence";
import { entryTitle } from "./parser";
import type { Dataset, Entry, Pattern, Shift } from "./types";

export interface BriefItem {
  entry: Entry;
  pattern: Pattern | null;
  reason: string;
  age: number;
}

export interface Brief {
  shift: Shift;
  firstTen: BriefItem[];
  open: BriefItem[];
  watch: Pattern[];
  changes: Entry[];
  stats: {
    open: number;
    severity3: number;
    patterns: number;
    oldest: number;
    readiness: number;
  };
  narrative: string;
}

function orderedShifts(shifts: Shift[]): Shift[] {
  return shifts.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function formatShiftWindow(shift: Shift): string {
  const end = shift.endedAt ? formatClock(shift.endedAt) : "now";
  return `${formatClock(shift.startedAt)}–${end}`;
}

export function titleOf(entry: Entry): string {
  return entryTitle(entry);
}

function reasonFor(entry: Entry, pattern: Pattern | null, age: number): string {
  if (pattern) {
    const days = Math.max(1, daysBetween(pattern.firstSeen, pattern.lastSeen));
    if (pattern.temporaryCloseCount > 0) {
      return `Seen ${pattern.count}× across ${pattern.shiftIds.length} shifts in ${days} days — closed as temporary ${pattern.temporaryCloseCount}×`;
    }
    return `Seen ${pattern.count}× across ${pattern.shiftIds.length} shifts in ${days} days`;
  }
  if (entry.severity === 3) return "Risks stopping the line";
  if (age >= 2) return `Carried over ${age} shift changes`;
  if (entry.status === "monitoring") return "Left on watch by a previous shift";
  return "Still open at handover";
}

export function buildBrief(dataset: Dataset, currentShiftId: string): Brief {
  const shifts = orderedShifts(dataset.shifts);
  const shift = shifts.find((s) => s.id === currentShiftId) ?? shifts[shifts.length - 1];
  const patterns = findPatterns(dataset.entries);
  const patternById = new Map<string, Pattern>();
  for (const pattern of patterns) for (const id of pattern.entryIds) patternById.set(id, pattern);

  const currentIndex = shifts.findIndex((s) => s.id === shift.id);

  // Everything that was not closed and still needs someone to act on it.
  const carry = dataset.entries
    .filter((entry) => entry.status !== "closed")
    .filter((entry) => entry.kind !== "note" && entry.kind !== "change")
    .filter((entry) => {
      const idx = shifts.findIndex((s) => s.id === entry.shiftId);
      return idx >= 0 && idx <= currentIndex;
    })
    .map<BriefItem>((entry) => {
      const pattern = patternById.get(entry.id) ?? null;
      const age = ageInShifts(dataset, entry, shift.id);
      return { entry, pattern, age, reason: reasonFor(entry, pattern, age) };
    })
    .sort((a, b) => {
      const score = (item: BriefItem) =>
        item.entry.severity * 10 + (item.pattern ? Math.min(20, item.pattern.count * 3) : 0) + Math.min(15, item.age * 4);
      return score(b) - score(a) || b.entry.occurredAt.localeCompare(a.entry.occurredAt);
    });

  const firstTen: BriefItem[] = [];
  const used = new Set<string>();
  const usedPatterns = new Set<string>();
  const push = (item: BriefItem) => {
    if (used.has(item.entry.id) || firstTen.length >= 4) return;
    if (item.pattern && usedPatterns.has(item.pattern.id)) return;
    used.add(item.entry.id);
    if (item.pattern) usedPatterns.add(item.pattern.id);
    firstTen.push(item);
  };
  for (const item of carry) if (item.entry.severity === 3) push(item);
  for (const item of carry) if (item.pattern && item.pattern.count >= 3) push(item);
  for (const item of carry) if (item.age >= 2) push(item);
  for (const item of carry) push(item);

  const watch = patterns
    .filter((pattern) => pattern.openCount > 0)
    .filter((pattern) => !pattern.entryIds.every((id) => used.has(id)))
    .slice(0, 4);

  const changes = dataset.entries
    .filter((entry) => entry.kind === "change")
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 3);

  const open = carry.length;
  const severity3 = carry.filter((item) => item.entry.severity === 3).length;
  const oldest = carry.reduce((max, item) => Math.max(max, item.age), 0);
  const repeatOpen = watch.filter((p) => p.count >= 3).length;

  const penalty =
    Math.min(32, open * 4) +
    Math.min(15, repeatOpen * 5) +
    Math.min(10, Math.max(0, oldest - 1) * 2) +
    Math.min(8, severity3 * 4);
  const readiness = Math.max(0, Math.min(100, 100 - penalty));

  const brief: Brief = {
    shift,
    firstTen,
    open: carry,
    watch,
    changes,
    stats: { open, severity3, patterns: patterns.filter((p) => p.count >= 3).length, oldest, readiness },
    narrative: "",
  };
  brief.narrative = briefToText(brief);
  return brief;
}

/** Plain text for the group chat the incoming shift actually reads. */
export function briefToText(brief: Brief): string {
  const { shift } = brief;
  const lines: string[] = [];
  lines.push(`RELAY — ${shift.area} · Shift ${shift.shiftLabel} (${formatShiftWindow(shift)})`);
  lines.push(`Handover by ${shift.technician}, ${formatDay(shift.startedAt)}`);
  lines.push("");

  lines.push(`FIRST 10 MINUTES (${brief.firstTen.length})`);
  brief.firstTen.forEach((item, index) => {
    lines.push(`${index + 1}. ${titleOf(item.entry)} — ${item.reason}`);
    lines.push(`   ${item.entry.body}`);
  });
  if (brief.firstTen.length === 0) lines.push("Nothing critical carried over.");

  lines.push("");
  const others = brief.open.filter((item) => !brief.firstTen.some((f) => f.entry.id === item.entry.id));
  const seenPatterns = new Set<string>();
  const uniqueOthers = others.filter((item) => {
    const key = item.pattern?.id ?? item.entry.id;
    if (seenPatterns.has(key)) return false;
    seenPatterns.add(key);
    return true;
  });
  lines.push(`OPEN CARRY-OVER (${others.length})`);
  if (others.length === 0) lines.push("None.");
  for (const item of uniqueOthers) {
    const more = item.pattern && item.pattern.count > 1 ? ` (${item.pattern.count} notes in this pattern)` : "";
    lines.push(`- ${titleOf(item.entry)} [${item.entry.status}] — ${item.reason}${more}`);
  }

  lines.push("");
  lines.push(`WATCH LIST (${brief.watch.length})`);
  if (brief.watch.length === 0) lines.push("No repeat pattern open.");
  for (const pattern of brief.watch) {
    lines.push(`- ${pattern.title}: ${pattern.count}× in ${pattern.shiftIds.length} shifts, last ${formatDay(pattern.lastSeen)}`);
  }

  if (brief.changes.length > 0) {
    lines.push("");
    lines.push("CHANGES TO CARRY FORWARD");
    for (const entry of brief.changes) lines.push(`- ${entry.body}`);
  }

  lines.push("");
  lines.push(`Handover readiness ${brief.stats.readiness}% · ${brief.stats.open} open · oldest carry-over ${brief.stats.oldest} shift${brief.stats.oldest === 1 ? "" : "s"}`);
  return lines.join("\n");
}

export function shiftSummary(dataset: Dataset, shiftId: string): { open: number; total: number; worst: number } {
  const entries = dataset.entries.filter((entry) => entry.shiftId === shiftId);
  return {
    total: entries.length,
    open: entries.filter((entry) => entry.status !== "closed").length,
    worst: entries.reduce((max, entry) => Math.max(max, entry.severity), 0),
  };
}
