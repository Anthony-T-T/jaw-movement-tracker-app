import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faceInView, visibleBox, Measurer, POSE_LIMITS } from '../js/tracker.js';
import { EXERCISES } from '../js/exercises.js';

const face = (dx = 0, dy = 0) => Array.from({ length: 478 }, () => ({ x: 0.5 + dx, y: 0.5 + dy, z: 0 }));

test('a face with any needed point off screen does not count', () => {
  assert.equal(faceInView(face()), true);
  const chinOff = face();
  chinOff[152].y = 1.05;
  assert.equal(faceInView(chinOff), false);
  const cheekOff = face();
  cheekOff[454].x = 0.995;
  assert.equal(faceInView(cheekOff), false);
});

test('points hidden by the on-screen crop count as off screen', () => {
  const box = visibleBox(480, 640, 360, 360); // a square view of a tall video
  assert.ok(Math.abs(box.y0 - 0.125) < 1e-9 && Math.abs(box.y1 - 0.875) < 1e-9);
  assert.equal(faceInView(face(0, 0.4), box), false);
  assert.equal(faceInView(face(0, 0.3), box), true);
});

// A relaxed face in the units rawMetrics returns (multiples of pupil distance).
const REST = { open: 1, lateral: 0, upperLip: 0, lipGap: 0, yaw: 5, pitch: 10, jawOpen: 0, jawSide: 0, pucker: 0, irisRatio: 0.186 };
const mm = (v) => v / 63;
function settled(limits) {
  const m = new Measurer();
  for (let i = 0; i < 40; i++) m.update(REST, { ipdMm: 63, limits, t: i * 33 });
  return (change, opts = {}) => {
    let out;
    for (let i = 0; i < 30; i++) out = m.update({ ...REST, ...change }, { ipdMm: 63, limits, freeze: true, t: 2000 + i * 33, ...opts });
    return out;
  };
}

test('camera angle alone does not read as an open jaw', () => {
  const at = settled(POSE_LIMITS.opening);
  assert.equal(at({ open: 1 + mm(12) }).openMm, 0); // chin lower in the picture, lips still shut
  assert.ok(Math.abs(at({ open: 1 + mm(20), lipGap: mm(20) }).openMm - 20) < 0.01);
});

test('turning or tilting the head away from rest is flagged', () => {
  const at = settled(POSE_LIMITS.shift);
  assert.equal(at({}).offPose, false);
  assert.equal(at({ yaw: 15 }).offPose, true);
  assert.equal(at({ pitch: 0 }).offPose, true);
});

test('settling into a new position re-learns rest instead of blocking forever', () => {
  const m = new Measurer();
  let t = 0;
  for (; t < 1500; t += 33) m.update(REST, { ipdMm: 63, limits: POSE_LIMITS.shift, t });
  const moved = { ...REST, yaw: 15 };
  assert.equal(m.update(moved, { ipdMm: 63, limits: POSE_LIMITS.shift, t }).offPose, true);
  let out;
  for (const end = t + 8000; t < end; t += 33) out = m.update(moved, { ipdMm: 63, limits: POSE_LIMITS.shift, t });
  assert.equal(out.offPose, false);
  assert.equal(m.calibrated, true);
});

test('moving only the lips sideways is not a jaw shift', () => {
  const at = settled(POSE_LIMITS.shift);
  // The model drags the chin along about 0.6 mm for each mm the lips move.
  const lips = at({ upperLip: mm(3), lateral: mm(3.3) });
  assert.equal(lips.shiftScore, 0);
  assert.equal(lips.shiftMm, 0);
  // In a real shift the chin leads the upper lip.
  assert.ok(at({ upperLip: mm(1.5), lateral: mm(3.5) }).shiftMm > 5);
  assert.ok(at({ upperLip: -mm(1.8), lateral: -mm(3.9) }).shiftMm < -5);
});

test('a small head turn is not a jaw shift', () => {
  const at = settled(POSE_LIMITS.shift);
  const out = at({ yaw: 8, lateral: -mm(1.5) });
  assert.equal(out.offPose, false);
  assert.ok(Math.abs(out.shiftScore) < 1);
});

test('small movements early in recovery are enough to start a hold', () => {
  const start = (id, m) => EXERCISES.find((e) => e.id === id).score(m);
  const need = (id) => EXERCISES.find((e) => e.id === id).start;
  const open = settled(POSE_LIMITS.opening)({ open: 1 + mm(4), lipGap: mm(4) });
  assert.ok(start('jawOpen', open) >= need('jawOpen'));
  const shift = settled(POSE_LIMITS.shift)({ upperLip: mm(0.5), lateral: mm(1.5) });
  assert.ok(start('lateral', shift).left >= need('lateral'));
  const teeth = settled(POSE_LIMITS.opening)({ lipGap: mm(4), teethShow: 0.02 });
  assert.ok(start('showTeeth', teeth) >= need('showTeeth'));
  const relaxed = settled(POSE_LIMITS.opening)({ teethShow: 0 });
  assert.equal(start('showTeeth', relaxed), 0);
});

test('rest is learned when the lips do not meet or the jaw sits to one side', () => {
  const uneven = { ...REST, lipGap: 0.1, jawOpen: 0.1, jawSide: 0.2, lateral: mm(2) };
  const m = new Measurer();
  const opts = { ipdMm: 63, limits: POSE_LIMITS.shift };
  let out;
  let t = 0;
  for (; t < 1500; t += 80) out = m.update(uneven, { ...opts, t });
  assert.equal(m.calibrated, true);
  assert.equal(out.shiftScore, 0);
  for (; t < 3500; t += 80) out = m.update({ ...uneven, lateral: mm(5) }, { ...opts, t });
  assert.ok(out.shiftScore > 3);
});

test('rest is learned within a few seconds even if you keep moving, but never from a wide-open mouth', () => {
  const run = (frame) => {
    const m = new Measurer();
    for (let t = 0; t < 7000; t += 80) m.update(frame(t), { ipdMm: 63, t });
    return m.calibrated;
  };
  assert.equal(run((t) => ({ ...REST, lipGap: 0.1, lateral: Math.sin(t / 200) * 0.05 })), true);
  assert.equal(run(() => ({ ...REST, lipGap: 0.6, open: 1.5, jawOpen: 0.6 })), false);
});

test('rest learned with the mouth partly open is corrected once it closes', () => {
  const m = new Measurer();
  let t = 0;
  for (; t < 2000; t += 80) m.update({ ...REST, open: 1 + mm(12), lipGap: mm(12), jawOpen: 0.1 }, { ipdMm: 63, t });
  assert.equal(m.calibrated, true);
  for (; t < 5000; t += 80) m.update(REST, { ipdMm: 63, t });
  const out = m.update({ ...REST, open: 1 + mm(20), lipGap: mm(20) }, { ipdMm: 63, t, freeze: true });
  assert.ok(Math.abs(out.openMm - 20) < 0.5);
});
