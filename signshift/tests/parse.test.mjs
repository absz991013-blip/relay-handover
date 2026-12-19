import test from 'node:test';
import assert from 'node:assert/strict';
import {
  structureNote, findEquipment, classifySeverity, classifyStatus,
  scoreItem, rankItems, firstTenMinutes, readiness, readbackMatch, briefText, keywords,
} from '../js/parse.js';

test('equipment: named stations and word numbers', () => {
  assert.equal(findEquipment('Press 4 light curtain fault'), 'Press 4');
  assert.equal(findEquipment('conveyor two is making a grinding noise'), 'Conveyor 2');
  assert.equal(findEquipment('The OP-210 torque is drifting'), 'OP-210');
  assert.equal(findEquipment('check R2 before the shift'), 'R2');
  assert.equal(findEquipment('Line #3 stopped at 02:10'), 'Line 3');
  assert.equal(findEquipment('the press is down'), 'Press');
  assert.equal(findEquipment('nothing useful here'), 'General floor');
});

test('severity: safety beats quality beats info', () => {
  assert.equal(classifySeverity('the guard is off and lockout is applied'), 'safety');
  assert.equal(classifySeverity('torque readings are drifting out of spec'), 'quality');
  assert.equal(classifySeverity('we ran 412 units tonight'), 'info');
});

test('status: negated fixes stay open', () => {
  assert.equal(classifyStatus('the guard is not fixed yet'), 'open');
  assert.equal(classifyStatus('I replaced the socket and it is fixed'), 'fixed');
  assert.equal(classifyStatus('I greased the bearing, keep watching it for now'), 'watching');
  assert.equal(classifyStatus('conveyor two is noisy'), 'open');
});

test('structureNote: a signed safety handover', () => {
  const s = structureNote(
    'Um, Press 4 light curtain fault. The guard is off and lockout is applied. Maintenance tagged it out at 2:10. Do not run Press 4 until Dana signs off.'
  );
  assert.equal(s.equipment, 'Press 4');
  assert.equal(s.severity, 'safety');
  assert.equal(s.status, 'open');
  assert.match(s.title, /^Press 4/);
  assert.ok(s.keywords.includes('guard'));
  assert.ok(s.keywords.includes('lockout'));
  assert.doesNotMatch(s.text, /^um/i);
});

test('scoring: safety outranks quality, carried-over items rise', () => {
  const a = { severity: 'safety', status: 'open', enteredShift: 2 };
  const b = { severity: 'quality', status: 'open', enteredShift: 2 };
  const old = { severity: 'info', status: 'open', enteredShift: 1 };
  assert.ok(scoreItem(a, 2) > scoreItem(b, 2));
  assert.ok(scoreItem(old, 2) > scoreItem({ ...old, enteredShift: 2 }, 2));
});

test('brief: closed items drop out, top four become the first ten minutes', () => {
  const entries = [
    { id: '1', severity: 'safety', status: 'open', enteredShift: 2, createdAt: '2026-12-19T01:00:00Z', title: 'A' },
    { id: '2', severity: 'quality', status: 'watching', enteredShift: 2, createdAt: '2026-12-19T02:00:00Z', title: 'B' },
    { id: '3', severity: 'info', status: 'open', enteredShift: 2, createdAt: '2026-12-19T03:00:00Z', title: 'C' },
    { id: '4', severity: 'safety', status: 'fixed', enteredShift: 2, createdAt: '2026-12-19T00:00:00Z', title: 'D' },
    { id: '5', severity: 'info', status: 'open', enteredShift: 1, createdAt: '2026-12-18T20:00:00Z', title: 'E' },
  ];
  const ranked = rankItems(entries, 2);
  assert.deepEqual(ranked.map((e) => e.id), ['1', '5', '2', '3']);
  assert.equal(firstTenMinutes(entries, 2).length, 4);
  assert.equal(ranked[1].carriedShifts, 1);
  assert.equal(briefText(firstTenMinutes(entries, 2)).startsWith('First: A'), true);
});

test('readiness falls with open safety items and never leaves 0–100', () => {
  assert.equal(readiness([]), 100);
  const r = readiness([
    { severity: 'safety', status: 'open' },
    { severity: 'quality', status: 'open' },
    { severity: 'safety', status: 'fixed' },
  ]);
  assert.equal(r, 100 - 22 - 8);
  assert.equal(readiness(Array.from({ length: 10 }, () => ({ severity: 'safety', status: 'open' }))), 0);
});

test('read-back: matching key signs confirms, unrelated signs do not', () => {
  const item = structureNote('Press 4 guard is off and lockout is applied. Do not run Press 4.');
  const good = readbackMatch(item, 'Press four guard off, lockout on, press four no run.');
  assert.equal(good.ok, true);
  assert.ok(good.matched.includes('guard'));
  const bad = readbackMatch(item, 'Hello how are you today thanks');
  assert.equal(bad.ok, false);
});

test('keywords skip stop words and short tokens', () => {
  const k = keywords('The guard is off and the lockout is applied to it');
  assert.deepEqual(k.filter((x) => ['the', 'is', 'to', 'it', 'off'].includes(x)), []);
  assert.ok(k.includes('guard') && k.includes('lockout'));
});
