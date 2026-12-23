// Exercise definitions and the rep/hold state machine.
// Everything here is pure (no DOM, no camera) so it can be unit tested in Node.

// Each exercise turns the per-frame face metrics into a "score". A hold starts
// when the score rises above `start` and keeps going while it stays above `stop`
// (hysteresis, so small wobbles don't break a hold).
export const EXERCISES = [
  {
    id: 'smileClosed',
    name: 'Closed-mouth smile',
    cue: 'Smile as wide as you can with your lips together.',
    unit: '',
    start: 0.45,
    stop: 0.25,
    score: (m) => (m.lipsClosed ? m.smile : 0),
  },
  {
    id: 'smileTeeth',
    name: 'Smile with teeth',
    cue: 'Smile as big as you can, showing your teeth.',
    unit: '',
    start: 0.45,
    stop: 0.25,
    score: (m) => (m.lipsApart ? m.smile : 0),
  },
  {
    id: 'showTeeth',
    name: 'Show teeth',
    cue: 'Pull your lips back and show as much of your teeth as you can.',
    unit: '',
    // Either the model's teeth score, or lips parted by about 3.5 mm with the jaw
    // not wide open, because the model ignores small lip movements.
    start: 0.16,
    stop: 0.09,
    score: (m) => Math.max(m.teethShow, m.jawOpen < 0.25 ? m.lipPart * 3 : 0),
  },
  {
    id: 'pucker',
    name: 'Pucker',
    cue: 'Pucker your lips forward as far as you can.',
    unit: '',
    start: 0.5,
    stop: 0.3,
    score: (m) => m.pucker,
  },
  {
    id: 'jawOpen',
    name: 'Jaw open',
    cue: 'Open your mouth as wide as you comfortably can.',
    unit: 'mm',
    // Scored on the measured opening (mm from rest), because the frame is
    // squashed for this exercise and the model's jawOpen value reads low then.
    start: 3,
    stop: 1.5,
    squash: true,
    score: (m) => (m.openMm == null ? 0 : m.openMm),
    measure: (m) => m.openMm,
  },
  {
    id: 'lateral',
    name: 'Jaw shift left / right',
    cue: 'Slide your lower jaw to the left and hold, then to the right and hold.',
    unit: 'mm',
    // Scored in mm of sideways jaw movement, after lip and head movement are removed.
    start: 2.3,
    stop: 1.2,
    sides: ['left', 'right'],
    score: (m) => ({ left: m.shiftScore, right: -m.shiftScore }),
    measure: (m) => (m.shiftMm == null ? null : Math.abs(m.shiftMm)),
  },
];

export const EXERCISE_IDS = EXERCISES.map((e) => e.id);
export const byId = (id) => EXERCISES.find((e) => e.id === id);

/**
 * Counts held repetitions.
 *
 * States:
 *   ready    waiting for the movement to start
 *   arming   movement detected, confirming it isn't a flicker
 *   holding  timer running
 *   release  hold finished; waiting for you to relax before the next rep
 *   done     all reps finished
 *
 * For exercises with `sides` (left then right), one rep is a full hold on each
 * side in order.
 */
export class RepCounter {
  constructor({
    holdMs = 5000,
    reps = 10,
    start,
    stop,
    sides = null,
    armMs = 200,
    graceMs = 500,
  }) {
    Object.assign(this, { holdMs, reps, start, stop, sides, armMs, graceMs });
    this.repsDone = 0;
    this.sideIdx = 0;
    this.state = 'ready';
    this.since = 0; // when the current state (or arming / grace window) began
    this.holdStart = 0;
    this.lowSince = null; // when the score last dropped below `stop` while holding
  }

  get side() {
    return this.sides ? this.sides[this.sideIdx] : null;
  }

  /** Fraction of the current hold completed, 0..1. */
  progress(t) {
    if (this.state !== 'holding') return this.state === 'release' ? 1 : 0;
    return Math.min(1, (t - this.holdStart) / this.holdMs);
  }

  pick(scores) {
    if (typeof scores === 'number') return scores;
    return scores?.[this.side] ?? 0;
  }

  /**
   * Feed one frame. `scores` is a number, or {left, right} for sided exercises.
   * Pass `null` when no face is visible. Returns a list of event objects.
   */
  update(t, scores) {
    const ev = [];
    if (this.state === 'done') return ev;
    const s = scores == null ? null : this.pick(scores);

    switch (this.state) {
      case 'ready':
        if (s != null && s >= this.start) {
          this.state = 'arming';
          this.since = t;
        }
        break;

      case 'arming':
        if (s == null || s < this.start) {
          this.state = 'ready';
        } else if (t - this.since >= this.armMs) {
          this.state = 'holding';
          this.holdStart = t;
          this.lowSince = null;
          ev.push({ type: 'holdStart', side: this.side });
        }
        break;

      case 'holding': {
        const low = s == null || s < this.stop;
        if (low) {
          if (this.lowSince == null) this.lowSince = t;
          if (t - this.lowSince >= this.graceMs) {
            this.state = 'ready';
            ev.push({ type: 'holdBroken', side: this.side, heldMs: t - this.holdStart });
            break;
          }
        } else {
          this.lowSince = null;
        }
        if (t - this.holdStart >= this.holdMs) {
          const side = this.side;
          ev.push({ type: 'holdComplete', side });
          let repDone = true;
          if (this.sides) {
            this.sideIdx++;
            repDone = this.sideIdx >= this.sides.length;
            if (repDone) this.sideIdx = 0;
          }
          if (repDone) {
            this.repsDone++;
            ev.push({ type: 'repComplete', reps: this.repsDone });
          }
          if (this.repsDone >= this.reps) {
            this.state = 'done';
            ev.push({ type: 'done' });
          } else {
            this.state = 'release';
            this.releaseSide = side;
          }
        }
        break;
      }

      case 'release': {
        // Wait until the movement that was just held has been let go.
        const prev = scores == null ? null : typeof scores === 'number' ? scores : scores[this.releaseSide] ?? 0;
        if (prev == null || prev < this.stop) {
          this.state = 'ready';
          ev.push({ type: 'released' });
        }
        break;
      }
    }
    return ev;
  }
}
