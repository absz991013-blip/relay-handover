// parse.js — SignShift's deterministic handover structurer.
//
// IRIS 5 turns a signed handover into English text. This module does the next step with no
// network and no model: it pulls the equipment, the kind of issue (safety / quality / info),
// the status (open / watching / fixed), the action line and the key signs out of that text.
// Everything is plain rules so a technician can see *why* an item ranked first, and so the
// same code runs in the browser, in Node tests and offline.

const NUMBER_WORDS = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8',
  nine: '9', ten: '10', eleven: '11', twelve: '12',
};

const EQUIP_WORDS = [
  'line', 'lane', 'bay', 'dock', 'press', 'conveyor', 'machine', 'station', 'cell', 'robot',
  'forklift', 'crane', 'pump', 'compressor', 'oven', 'dryer', 'mill', 'lathe', 'saw', 'welder',
  'palletizer', 'sealer', 'wrapper', 'sorter', 'chiller', 'boiler', 'tank', 'rack', 'aisle',
  'extruder', 'feeder', 'baler', 'charger', 'hoist',
];

const SAFETY_RE = /\b(safety|unsafe|injur\w*|hurt|burn\w*|smoke|smoking|fire|sparks?|leak\w*|spill\w*|slip\w*|fall|fell|guard\w*|lock[\s-]?out|loto|e-?stop|emergency|danger\w*|exposed|shock\w*|pinch\w*|caught|trapped|hazard\w*|hot surface|ppe|helmet|goggle\w*|glove\w*|voltage|live wire|interlock|light curtain|tagged out|tag(?:ged)? it out)\b/i;

const QUALITY_RE = /\b(defect\w*|scratch\w*|dent\w*|burr\w*|torque|tolerance|dimension\w*|spec\w*|reject\w*|scrap|rework|quality|weld\w*|crack\w*|chip\w*|paint|coating|misalign\w*|drifting|undersized|oversized|returns?)\b/i;

const NEG_FIXED_RE = /\b(not|isn'?t|wasn'?t|hasn'?t|haven'?t|never|don'?t|still)\s+(fixed|resolved|repaired|replaced|cleared|done|closed|sorted|swapped)\b/i;
const FIXED_RE = /\b(fixed|resolved|repaired|replaced|cleared|sorted|swapped|closed out|completed|back to normal|all good now)\b/i;
const WATCHING_RE = /\b(watch\w*|monitor\w*|keep an eye|for now|temporary|temp fix|workaround|bypass\w*|reset|quieten\w*|quieter)\b/i;

const STOP = new Set(('a an the and or but if so to of in on at for with from by is are was were be been being it its this that these those ' +
  'i we you he she they me my our your his her their them there here then than as not no do does did done have has had will would can could ' +
  'should may might must just very really about after before over under again also too only own same such into out up down off it\'s that\'s ' +
  'what when where which who how why say said sign signed tell told').split(' '));

export function normalizeText(raw) {
  return String(raw || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/^(?:(?:um+|uh+|er+|so|and|yeah|okay|well)[,\s]+)+/i, '')
    .trim();
}

function capitalize(word) {
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

function num(token) {
  const t = String(token).toLowerCase();
  return NUMBER_WORDS[t] || token;
}

/** Find the equipment a note talks about: "press 4", "line three", "OP-210", "R2". */
export function findEquipment(text) {
  // 1. Named station codes: OP-210, OP 210, M12, R2 (uppercase letters followed by digits).
  let m = text.match(/\bOP[\s-]?(\d{2,4})\b/i);
  if (m) return `OP-${m[1]}`;
  m = text.match(/\b([A-Z]{1,2})-?(\d{1,3})\b/);
  if (m) return `${m[1]}${m[2]}`;

  // 2. "<machine> <number>": Press 4, conveyor two, Line #3, dock 3.
  const wordAlt = EQUIP_WORDS.join('|');
  const re = new RegExp(`\\b(${wordAlt})\\s*(?:number|no\\.?|#)?\\s*(\\d{1,3}[a-z]?|${Object.keys(NUMBER_WORDS).join('|')})(?![a-z0-9])`, 'i');
  m = text.match(re);
  if (m) return `${capitalize(m[1].toLowerCase())} ${num(m[2])}`;

  // 3. Lone machine word ("the press is down") — keep it, without a number.
  const lone = new RegExp(`\\b(${wordAlt})\\b`, 'i').exec(text);
  if (lone) return capitalize(lone[1].toLowerCase());

  return 'General floor';
}

export function classifySeverity(text) {
  if (SAFETY_RE.test(text)) return 'safety';
  if (QUALITY_RE.test(text)) return 'quality';
  return 'info';
}

export function classifyStatus(text) {
  if (NEG_FIXED_RE.test(text)) return 'open';
  if (FIXED_RE.test(text)) return 'fixed';
  if (WATCHING_RE.test(text)) return 'watching';
  return 'open';
}

export function findAction(text) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const actor = sentences.find((s) => /\b(i|we|he|she|they|maintenance|supervisor|lead)\b/i.test(s) && /\b(tag|tagged|check|checked|grease|greased|replace|replaced|swap|swapped|apply|applied|call|called|move|moved|shut|stopped|lock|locked|reset|clean|cleaned|told|report|reported|signed|sign)\w*\b/i.test(s));
  return actor ? actor.trim() : '';
}

export function keywords(text) {
  const seen = new Set();
  const out = [];
  for (const w of String(text || '').toLowerCase().match(/[a-z0-9]+/g) || []) {
    if (w.length < 3 || STOP.has(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

export function makeTitle(text, equipment) {
  const first = text.split(/(?<=[.!?])\s+/)[0] || text;
  let t = first.trim();
  if (equipment && equipment !== 'General floor' && !t.toLowerCase().includes(equipment.toLowerCase())) {
    t = `${equipment}: ${t}`;
  }
  t = capitalize(t);
  if (t.length > 96) t = `${t.slice(0, 93).replace(/\s+\S*$/, '')}…`;
  return t || 'Untitled note';
}

/** Turn one English transcript (from IRIS 5, or typed) into the fields of a ledger item. */
export function structureNote(rawText) {
  const text = normalizeText(rawText);
  const equipment = findEquipment(text);
  const severity = classifySeverity(text);
  const status = classifyStatus(text);
  return {
    text,
    title: makeTitle(text, equipment),
    equipment,
    severity,
    status,
    action: findAction(text),
    keywords: keywords(text),
  };
}

// ---- Ranking and brief --------------------------------------------------------------

export const SEVERITY_WEIGHT = { safety: 100, quality: 50, info: 20 };
export const SEVERITY_LABEL = { safety: 'Safety', quality: 'Quality', info: 'Info' };
export const STATUS_LABEL = { open: 'Open', watching: 'Watching', fixed: 'Fixed' };

/** Higher score = comes first in the handover brief. Visible, deterministic, no magic. */
export function scoreItem(item, currentShift) {
  const base = SEVERITY_WEIGHT[item.severity] ?? 20;
  const carried = Math.max(0, (item.enteredShift != null ? currentShift - item.enteredShift : 0));
  const state = item.status === 'watching' ? 0.6 : 1; // fixed items are filtered out before scoring
  return Math.round((base + carried * 15) * state * 10) / 10;
}

/** Items that still matter on the floor, best candidate for "first 10 minutes" first. */
export function rankItems(entries, currentShift) {
  return entries
    .filter((e) => e.status !== 'fixed')
    .map((e) => ({ ...e, score: scoreItem(e, currentShift), carriedShifts: Math.max(0, currentShift - (e.enteredShift ?? currentShift)) }))
    .sort((a, b) => b.score - a.score || String(a.createdAt).localeCompare(String(b.createdAt)));
}

export function firstTenMinutes(entries, currentShift, limit = 4) {
  return rankItems(entries, currentShift).slice(0, limit);
}

/** 0–100: how clean the handover is for the incoming shift. */
export function readiness(entries) {
  let score = 100;
  for (const e of entries) {
    if (e.status === 'fixed') continue;
    const open = e.status === 'open';
    if (e.severity === 'safety') score -= open ? 22 : 10;
    else if (e.severity === 'quality') score -= open ? 8 : 4;
    else score -= open ? 2 : 1;
  }
  return Math.max(0, Math.min(100, score));
}

/** One plain-text brief for the avatar (and for the group chat). */
export function briefText(items) {
  if (!items.length) return 'No open items on the board. The line is clear.';
  return items.map((it, i) => `${i === 0 ? 'First' : 'Next'}: ${String(it.title || '').replace(/\.+$/, '')}`).join('. ') + '.';
}

// ---- Safety read-back -----------------------------------------------------------------

function stemMatch(a, b) {
  if (a === b) return true;
  const n = Math.min(a.length, b.length, 6);
  return n >= 4 && a.slice(0, n) === b.slice(0, n);
}

/**
 * Compare what the worker signed back with the safety item they were shown.
 * Returns which key signs were heard and the share covered (0–1).
 */
export function readbackMatch(item, heardText) {
  const key = (item.keywords || keywords(item.text || '')).slice(0, 8);
  const heard = keywords(heardText);
  const matched = key.filter((k) => heard.some((h) => stemMatch(k, h)));
  const missing = key.filter((k) => !matched.includes(k));
  const ratio = key.length ? matched.length / key.length : 0;
  return { matched, missing, ratio, ok: matched.length >= Math.min(2, key.length) && ratio >= 0.4 };
}
