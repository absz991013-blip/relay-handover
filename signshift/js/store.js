// store.js — SignShift keeps everything in this browser (localStorage). No account, no server
// of our own: the ledger never leaves the device, and only the clip or signing you send for
// recognition goes to Sign-Speak.

import { buildSampleLedger } from './fixtures.js';
import { structureNote } from './parse.js';

const NS = 'signshift.v1.';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(NS + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try { localStorage.setItem(NS + key, JSON.stringify(value)); } catch { /* private mode / full */ }
}

export const DEFAULT_SETTINGS = {
  apiKey: '',            // overrides window.SIGNSHIFT_CONFIG.apiKey when set
  model: 'iris.5.glance',
  interimModel: 'iris.5.glimpse',
  continuous: true,
  avatar: 'v2-subject-1',
  voice: 'default-male',
  asr: true,
};

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...read('settings', {}) };
}

export function saveSettings(settings) {
  write('settings', settings);
}

/** Add the deterministic fields (title, equipment, severity, status, action, keywords) to an entry. */
export function decorate(entry) {
  return { ...entry, ...structureNote(entry.text), ...(entry.edited || {}) };
}

export function loadLedger() {
  let ledger = read('ledger', null);
  if (!ledger || !Array.isArray(ledger.entries)) {
    ledger = buildSampleLedger();
    write('ledger', ledger);
  }
  return { ...ledger, entries: ledger.entries.map(decorate) };
}

export function saveLedger(ledger) {
  write('ledger', { currentShift: ledger.currentShift, shiftName: ledger.shiftName, entries: ledger.entries });
}

export function resetLedger() {
  const fresh = buildSampleLedger();
  write('ledger', fresh);
  return { ...fresh, entries: fresh.entries.map(decorate) };
}

export function clearLedger() {
  const empty = { currentShift: 1, shiftName: 'Line 3 · Assembly', entries: [] };
  write('ledger', empty);
  return empty;
}

// ---- ASL avatar video cache (job ids per text) ----------------------------------------

export function hashText(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function loadAslCache() {
  return read('asl', {});
}

export function saveAslCache(cache) {
  write('asl', cache);
}
