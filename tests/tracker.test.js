import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faceInView, visibleBox } from '../js/tracker.js';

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
