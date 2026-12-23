import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DriftMeter, driftKind, driftDayText } from '../js/drift.js';
import { Store } from '../js/store.js';

// Follow a path of true sideways positions (mm) while the jaw opens.
function run(path, yaw = 0) {
  const m = new DriftMeter();
  for (let i = 0; i < 10; i++) m.update({ lateral: 0.02, yaw: 5 }, { openMm: 0, ipdMm: 63, resting: true });
  path.forEach((mm) => m.update({ lateral: 0.02 + (mm * 0.6) / 63, yaw: 5 + yaw }, { openMm: 20, ipdMm: 63 }));
  return m;
}
const hold = (v, n = 30) => Array(n).fill(v);

test('tells a straight opening from a drift to one side', () => {
  assert.equal(driftKind(run(hold(1)).summary()), 'straight');
  const left = run(hold(8)).summary();
  assert.equal(driftKind(left), 'left');
  assert.ok(Math.abs(left.end - 8) < 0.2);
  assert.equal(driftKind(run(hold(-8)).summary()), 'right');
});

test('notices a swing that comes back, and movement to both sides', () => {
  assert.equal(driftKind(run([...hold(9, 15), ...hold(0, 30)]).summary()), 'left-back');
  assert.equal(driftKind(run([...hold(9, 15), ...hold(-9, 30)]).summary()), 'both');
});

test('a turned head is not judged, and closing starts a new path', () => {
  assert.equal(run(hold(0), 8).summary(), null);
  const m = run(hold(9));
  m.update({ lateral: 0.02, yaw: 5 }, { openMm: 0, ipdMm: 63 });
  assert.equal(m.summary(), null);
});

test('drift is saved per day, and days from before it existed still load', () => {
  const mem = { v: JSON.stringify({ days: { '2026-12-01': { ex: {}, rom: { open: [20], left: [], right: [] } } } }), getItem: () => mem.v, setItem: (k, v) => (mem.v = v) };
  const s = new Store(mem);
  assert.deepEqual(s.summary('2026-12-01').drift, []);
  s.addDrift({ left: 6, right: 0, end: 5.5 }, '2026-12-02');
  s.addDrift({ left: 1, right: 0, end: 0.5 }, '2026-12-02');
  assert.equal(driftDayText(new Store(mem).summary('2026-12-02').drift), 'Drifted to your left in 1 of 2 openings');
});

test('the second model rests while the jaw is closed or held still', () => {
  const m = run(hold(0));
  assert.ok(m.gapMs(0) >= 1000);
  assert.ok(m.gapMs(20) <= 200); // opening: look often
  assert.ok(m.gapMs(20, 3000) >= 500);
  assert.equal(new DriftMeter().gapMs(0), 0); // still learning rest
});
