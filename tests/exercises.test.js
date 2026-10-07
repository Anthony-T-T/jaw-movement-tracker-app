import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RepCounter } from '../js/exercises.js';

// Feed a constant score for `ms` at 30 fps starting at time t; returns [events, endTime].
function run(c, t, ms, score) {
  const ev = [];
  for (let end = t + ms; t < end; t += 33) ev.push(...c.update(t, score));
  return [ev, t];
}
const types = (ev) => ev.map((e) => e.type);

test('counts a rep after a full 5 s hold and waits for release', () => {
  const c = new RepCounter({ holdMs: 5000, reps: 10, start: 0.5, stop: 0.3 });
  let [ev, t] = run(c, 0, 1000, 0.1);
  assert.deepEqual(ev, []);
  [ev, t] = run(c, t, 5400, 0.8);
  assert.deepEqual(types(ev), ['holdStart', 'holdComplete', 'repComplete']);
  assert.equal(c.repsDone, 1);
  // Still holding after the timer: no new rep until you relax.
  [ev, t] = run(c, t, 6000, 0.8);
  assert.deepEqual(ev, []);
  assert.equal(c.state, 'release');
  [ev, t] = run(c, t, 200, 0.1);
  assert.deepEqual(types(ev), ['released']);
  [ev, t] = run(c, t, 5400, 0.8);
  assert.equal(c.repsDone, 2);
});

test('a brief flicker does not start a hold', () => {
  const c = new RepCounter({ holdMs: 5000, reps: 10, start: 0.5, stop: 0.3 });
  let [ev, t] = run(c, 0, 100, 0.8);
  [ev] = run(c, t, 500, 0.1);
  assert.deepEqual(ev, []);
  assert.equal(c.state, 'ready');
});

test('letting go mid-hold breaks it; short dips are forgiven', () => {
  const c = new RepCounter({ holdMs: 5000, reps: 10, start: 0.5, stop: 0.3 });
  let [ev, t] = run(c, 0, 2000, 0.8);
  assert.deepEqual(types(ev), ['holdStart']);
  [ev, t] = run(c, t, 300, 0.1); // 300 ms dip < 500 ms grace
  assert.deepEqual(ev, []);
  [ev, t] = run(c, t, 500, 0.4); // between stop and start: still holding
  assert.equal(c.state, 'holding');
  [ev, t] = run(c, t, 800, 0.1);
  assert.deepEqual(types(ev), ['holdBroken']);
  assert.equal(c.repsDone, 0);
});

test('losing the face counts as letting go', () => {
  const c = new RepCounter({ holdMs: 5000, reps: 10, start: 0.5, stop: 0.3 });
  let [, t] = run(c, 0, 1000, 0.8);
  const [ev] = run(c, t, 1000, null);
  assert.deepEqual(types(ev), ['holdBroken']);
});

test('left then right make one rep', () => {
  const c = new RepCounter({ holdMs: 5000, reps: 2, start: 3, stop: 1.5, sides: ['left', 'right'] });
  // Shifting right first does nothing: left comes first.
  let [ev, t] = run(c, 0, 1000, { left: -4, right: 4 });
  assert.deepEqual(ev, []);
  [ev, t] = run(c, t, 5400, { left: 4, right: -4 });
  assert.deepEqual(types(ev), ['holdStart', 'holdComplete']);
  assert.equal(c.side, 'right');
  // Sliding straight across to the right releases the left and starts the right hold.
  [ev, t] = run(c, t, 5600, { left: -4, right: 4 });
  assert.deepEqual(types(ev), ['released', 'holdStart', 'holdComplete', 'repComplete']);
  assert.equal(c.repsDone, 1);
  [ev, t] = run(c, t, 300, { left: 0, right: 0 });
  [ev, t] = run(c, t, 5400, { left: 4, right: -4 });
  [ev, t] = run(c, t, 5600, { left: -4, right: 4 });
  assert.ok(types(ev).includes('done'));
  assert.equal(c.state, 'done');
});
