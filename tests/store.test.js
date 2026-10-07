import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../js/store.js';
import { EXERCISE_IDS } from '../js/exercises.js';

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

test('day level is none, partial, then full after 3 full sets', () => {
  const s = new Store(mem());
  const k = '2026-10-07';
  assert.equal(s.summary(k).level, 'none');
  for (let i = 0; i < 10; i++) for (const id of EXERCISE_IDS) s.addRep(id, k);
  assert.equal(s.summary(k).fullSets, 1);
  assert.equal(s.summary(k).level, 'partial');
  for (let i = 0; i < 20; i++) for (const id of EXERCISE_IDS) s.addRep(id, k);
  assert.equal(s.summary(k).fullSets, 3);
  assert.equal(s.summary(k).level, 'full');
});

test('a set only counts when every exercise is done', () => {
  const s = new Store(mem());
  const k = '2026-10-07';
  for (let i = 0; i < 30; i++) s.addRep('jawOpen', k);
  assert.equal(s.setsFor('jawOpen', k), 3);
  assert.equal(s.summary(k).fullSets, 0);
  assert.equal(s.summary(k).level, 'partial');
});

test('range of motion keeps the best value per day and survives reload', () => {
  const storage = mem();
  const s = new Store(storage);
  s.addRom('open', 31.24, '2026-10-07');
  s.addRom('open', 35.0, '2026-10-07');
  s.addRom('left', 6.1, '2026-10-07');
  const s2 = new Store(storage);
  assert.deepEqual(s2.summary('2026-10-07').rom, { open: 35, left: 6.1, right: null });
});

test('export and import round trip', () => {
  const a = new Store(mem());
  a.addRep('pucker', '2026-10-01');
  const b = new Store(mem());
  b.importJson(a.exportJson());
  assert.equal(b.day('2026-10-01').ex.pucker.reps, 1);
  assert.throws(() => b.importJson('{"nope":1}'));
});
