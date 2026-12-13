import type { Dataset, Entry, Pattern, Severity, Shift } from "./types";

const STOP_WORDS = new Set([
  "the","a","an","and","or","but","at","on","in","of","to","for","with","from","by","is","was","were","be","been",
  "it","its","this","that","then","than","so","we","i","he","she","they","again","also","just","still","after",
  "before","next","last","same","new","old","ok","okay","up","down","out","not","no","yes","one","two","three",
  "on","off","per","about","into","over","under","again","today","tomorrow","yesterday","shift","line",
  "했","함","그","이","저","및","후","전","중","또","다시","그리고","에서","으로","까지","확인",
]);

function tokens(entry: Entry): string[] {
  return Array.from(
    new Set(
      entry.body
        .toLowerCase()
        .replace(/[^a-z0-9가-힣\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length > 2 && !STOP_WORDS.has(t)),
    ),
  );
}

function jaccard(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  let shared = 0;
  for (const token of a) if (setB.has(token)) shared += 1;
  return shared / (a.length + b.length - shared);
}

/** How likely two notes describe the same underlying problem. */
export function entrySimilarity(a: Entry, b: Entry): number {
  let score = jaccard(tokens(a), tokens(b)) * 0.55;
  if (a.equipment && a.equipment === b.equipment) score += 0.22;
  if (a.station && a.station === b.station) score += 0.1;
  if (a.symptom && a.symptom === b.symptom) score += 0.2;
  return Math.min(1, score);
}

const TEMPORARY_RE =
  /\b(?:temp|temporary|monitor|monitoring|watch|watching|again|bypass|reset|re-?zero|recalibrat|임시|확인 중|지켜보|또)\b/i;

export function isTemporaryClose(entry: Entry): boolean {
  if (entry.status === "closed") return TEMPORARY_RE.test(`${entry.body} ${entry.resolution ?? ""}`);
  return entry.status === "monitoring" && TEMPORARY_RE.test(entry.body);
}

function patternTitle(cluster: Entry[]): string {
  const symptom = mostCommon(cluster.map((e) => e.symptom).filter(Boolean) as string[]);
  const equipment = mostCommon(cluster.map((e) => e.equipment).filter(Boolean) as string[]);
  const station = mostCommon(cluster.map((e) => e.station).filter(Boolean) as string[]);
  const where = equipment ?? station ?? "";
  if (symptom && where) return `${symptom} · ${where}`;
  if (symptom) return symptom;
  if (where) return `Repeat issue · ${where}`;
  return "Repeat issue";
}

function mostCommon(values: string[]): string | null {
  if (values.length === 0) return null;
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * Groups entries that describe the same failure, so a handover can say
 * "seen 5 times, closed as temporary 3 times" instead of "new issue".
 */
export function findPatterns(entries: Entry[]): Pattern[] {
  const candidates = entries
    .filter((e) => e.equipment || e.symptom)
    .slice()
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  const clusters: Entry[][] = [];
  for (const entry of candidates) {
    let best: { cluster: Entry[]; score: number } | null = null;
    for (const cluster of clusters) {
      const score = Math.max(...cluster.map((member) => entrySimilarity(entry, member)));
      if (score >= 0.5 && (!best || score > best.score)) best = { cluster, score };
    }
    if (best) best.cluster.push(entry);
    else clusters.push([entry]);
  }

  return clusters
    .filter((cluster) => cluster.length >= 2)
    .map((cluster, index) => {
      const sorted = cluster.slice().sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
      const entryIds = sorted.map((e) => e.id);
      const shiftIds = Array.from(new Set(sorted.map((e) => e.shiftId)));
      return {
        id: `pattern-${index + 1}`,
        title: patternTitle(sorted),
        equipment: mostCommon(sorted.map((e) => e.equipment).filter(Boolean) as string[]),
        station: mostCommon(sorted.map((e) => e.station).filter(Boolean) as string[]),
        symptom: mostCommon(sorted.map((e) => e.symptom).filter(Boolean) as string[]),
        entryIds,
        count: sorted.length,
        shiftIds,
        firstSeen: sorted[0].occurredAt,
        lastSeen: sorted[sorted.length - 1].occurredAt,
        openCount: sorted.filter((e) => e.status !== "closed").length,
        temporaryCloseCount: sorted.filter(isTemporaryClose).length,
        maxSeverity: sorted.reduce<Severity>((max, e) => (e.severity > max ? e.severity : max), 1),
      };
    })
    .sort((a, b) => b.count - a.count || b.lastSeen.localeCompare(a.lastSeen));
}

export function patternsForShift(patterns: Pattern[], entries: Entry[], shiftId: string): Pattern[] {
  const current = new Set(entries.filter((e) => e.shiftId === shiftId).map((e) => e.id));
  return patterns.filter((p) => p.entryIds.some((id) => current.has(id)));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86_400_000);
}

export function shiftIndex(shifts: Shift[], shiftId: string): number {
  const ordered = shifts.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  return ordered.findIndex((s) => s.id === shiftId);
}

/** How many shift changes an item has survived without being closed. */
export function ageInShifts(dataset: Dataset, entry: Entry, currentShiftId: string): number {
  const ordered = dataset.shifts.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const from = ordered.findIndex((s) => s.id === entry.shiftId);
  const to = ordered.findIndex((s) => s.id === currentShiftId);
  if (from < 0 || to < 0) return 0;
  return Math.max(0, to - from);
}
