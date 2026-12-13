import type { EntryKind, EntryStatus, Severity } from "./types";

export interface ParsedEntry {
  kind: EntryKind;
  equipment: string | null;
  station: string | null;
  symptom: string | null;
  actionTaken: string | null;
  status: EntryStatus;
  severity: Severity;
  tags: string[];
}

interface SymptomRule {
  tag: string;
  label: string;
  re: RegExp;
}

/**
 * Floor vocabulary, English and Korean. Technicians write in shorthand, so the
 * rules match stems ("vibrat", "누유") rather than whole sentences.
 */
const SYMPTOMS: SymptomRule[] = [
  { tag: "torque", label: "Torque drift", re: /torque|토크/i },
  { tag: "oil-leak", label: "Oil leak", re: /oil leak|leaking oil|누유|오일 ?누설/i },
  { tag: "leak-test", label: "Leak test reject", re: /leak test|leak tester|리크 ?테스트|기밀 ?시험/i },
  { tag: "vibration", label: "Vibration", re: /vibrat|진동/i },
  { tag: "noise", label: "Abnormal noise", re: /noise|소음|이음/i },
  { tag: "overheat", label: "Overheating", re: /overheat|과열|온도 ?상승/i },
  { tag: "jam", label: "Jam / stuck", re: /\bjam|jammed|stuck|걸림|끼임/i },
  { tag: "sensor", label: "Sensor fault", re: /sensor|photo ?eye|proximity|센서/i },
  { tag: "air-leak", label: "Air pressure loss", re: /air (?:leak|pressure)|공압|에어 ?누설/i },
  { tag: "spatter", label: "Weld spatter", re: /spatter|스패터|용접/i },
  { tag: "scratch", label: "Scratch / dent", re: /scratch|dent|스크래치|흠집|찍힘/i },
  { tag: "burr", label: "Burr", re: /\bburr|바리|버\(/i },
  { tag: "misalign", label: "Misalignment", re: /misalign|치우침|편심/i },
  { tag: "crack", label: "Crack", re: /\bcrack(?!ed)|균열/i },
  { tag: "alarm", label: "Alarm / error code", re: /alarm|error code|에러|알람/i },
  { tag: "spill", label: "Spill hazard", re: /coolant|coolant puddle|puddle|spill|오일 ?바닥|미끄럼/i },
  { tag: "belt", label: "Belt slip", re: /belt|벨트/i },
];

const KOREAN_EQUIPMENT: { re: RegExp; name: string }[] = [
  { re: /프레스/, name: "Press" },
  { re: /컨베이어/, name: "Conveyor" },
  { re: /로봇/, name: "Robot" },
  { re: /지그/, name: "Fixture" },
  { re: /금형/, name: "Die" },
  { re: /도장/, name: "Paint booth" },
  { re: /용접기/, name: "Welder" },
  { re: /비전/, name: "Vision gate" },
];

const SAFETY_RE =
  /safety|near ?miss|위험|안전|화상|미끄러|넘어질|끼임 사고|감전|화재|\b(?:slip|slipped|trip|tripped|fall|fell)\b/i;
const QUALITY_RE =
  /defect|불량|치수|out of spec|규격|scratch|스크래치|burr|바리|crack|균열|weld|용접|spatter|스패터|dent|찍힘/i;
const CHANGE_RE =
  /chang(?:e|ed)|replac|swap|교체|설정 ?변경|parameter|setpoint|new (?:part|socket|jig)|개선|조정했|셋업/i;
const NOTE_RE = /note|공유|참고|meeting|회의|audit|감사/i;

const CLOSED_RE =
  /\b(?:fixed|resolved|replaced|repaired|restored|cleared|closed)\b|조치 ?완료|교체 ?완료|복구|정상화/i;
const MONITOR_RE =
  /\b(?:monitor|monitoring|watching|watch|temporary|temp(?:orary)? fix|bypass(?:ed)?)\b|확인 ?중|지켜보|재확인|임시/i;

const ACTION_RE = /(?:→|->|=>|조치\s*[:：]|action\s*[:：])\s*(.+)$/i;

const EQUIPMENT_RE = /\b([A-Z]{2,4})-?(\d{2,4})([A-Z]?)\b/;
const STATION_RE = /\b(?:op|st|stn|station|공정)\s*-?\s*(\d{1,4})\b/i;

const SEVERITY_3_RE =
  /\b(?:stop|stopped|line down|line stop|shutdown|shut down|e-?stop|라인 ?정지|정지|위험|화상)\b/i;
const SEVERITY_2_RE =
  /\b(?:intermittent|again|repeat|recurring|drift\w*|간헐|가끔|재발|불량)\b|불량|간헐|가끔|재발|드리프트/i;

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function detectEquipment(text: string): string | null {
  const upper = text.match(EQUIPMENT_RE);
  if (upper) {
    const [, prefix, digits, suffix] = upper;
    // Ignore units and speeds that look like codes (e.g. "12 NM", "4 EA").
    if (!/^(?:NM|EA|MM|CM|KG|SEC|MIN|OK|NG|PM|QC|IT)$/i.test(prefix)) {
      return `${prefix}-${digits}${suffix ?? ""}`;
    }
  }
  for (const item of KOREAN_EQUIPMENT) {
    if (item.re.test(text)) return item.name;
  }
  return null;
}

function detectStation(text: string): string | null {
  const match = text.match(STATION_RE);
  if (!match) return null;
  return `OP-${match[1].padStart(3, "0")}`;
}

function detectStatus(text: string): EntryStatus {
  if (MONITOR_RE.test(text)) return "monitoring";
  if (CLOSED_RE.test(text)) return "closed";
  return "open";
}

function detectKind(text: string, tags: string[]): EntryKind {
  if (SAFETY_RE.test(text)) return "safety";
  if (QUALITY_RE.test(text)) return "quality";
  // If a defect word was found, the note is about that defect, not about the change.
  if (tags.length > 0) return "issue";
  if (CHANGE_RE.test(text)) return "change";
  if (NOTE_RE.test(text)) return "note";
  return "issue";
}

function detectSeverity(
  text: string,
  kind: EntryKind,
  status: EntryStatus,
): Severity {
  if (kind === "safety" || SEVERITY_3_RE.test(text)) return 3;
  if (SEVERITY_2_RE.test(text) || (kind === "quality" && status !== "closed")) return 2;
  return 1;
}

/**
 * Turns a raw handover note into the fields the brief, the carry-over ledger and
 * the recurrence radar work from. Deliberately deterministic: a plant floor has
 * patchy connectivity, so capture must never depend on a network round trip.
 */
export function parseEntry(raw: string): ParsedEntry {
  const text = clean(raw);
  const tags: string[] = [];
  let symptom: string | null = null;

  for (const rule of SYMPTOMS) {
    if (rule.re.test(text)) {
      tags.push(rule.tag);
      if (!symptom) symptom = rule.label;
    }
  }

  const equipment = detectEquipment(text);
  const station = detectStation(text);
  const actionMatch = text.match(ACTION_RE);
  const actionTaken = actionMatch ? clean(actionMatch[1]) : null;
  const status = detectStatus(text);
  const kind = detectKind(text, tags);
  const severity = detectSeverity(text, kind, status);

  if (/again|repeat|recurring|또|재발/i.test(text)) tags.push("repeat");
  if (status === "monitoring") tags.push("temp-fix");

  return {
    kind,
    equipment,
    station,
    symptom,
    actionTaken,
    status,
    severity,
    tags: Array.from(new Set(tags)),
  };
}

/** A short human title for a row: symptom first, then where it happened. */
export function entryTitle(input: {
  symptom: string | null;
  equipment: string | null;
  station: string | null;
  body: string;
}): string {
  const where = input.equipment ?? input.station ?? "";
  if (input.symptom && where) return `${input.symptom} · ${where}`;
  if (input.symptom) return input.symptom;
  const body = clean(input.body);
  const short = body.length > 44 ? `${body.slice(0, 44)}…` : body;
  return short;
}
