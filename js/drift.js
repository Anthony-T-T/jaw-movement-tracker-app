// Does the jaw open straight? Follows how far the chin moves sideways while the
// mouth opens. Pure (no DOM, no camera) so it can be unit tested in Node.

/**
 * Fitted on test photos of two faces opened 10-40 mm with a known sideways drift:
 * the tracked chin follows about 0.6 of the real movement, and turning the head
 * moves it by about half a mm per degree. Straight
 * openings read up to about 4 mm off, hence the 5 mm note threshold below.
 */
const FOLLOW = 0.6;
const YAW_MM_PER_DEG = 0.5;
const MAX_YAW = 3.5; // degrees from rest; further than this the frame is skipped

/** Below this many mm a drift can't be told apart from tracking error. */
export const DRIFT_NOTE_MM = 5;

const MIN_OPEN_MM = 3; // the path starts once the jaw is open this far
const MIN_SAMPLES = 5;

export class DriftMeter {
  constructor() {
    this.reset();
  }

  /** Forget the resting position and the current path. */
  reset() {
    this.rest = null;
    this.restFrames = 0;
    this.clearPath();
  }

  clearPath() {
    this.smooth = null;
    this.path = [];
  }

  /**
   * How long (ms) to wait before the next drift frame, so the second model only
   * works when there is something to see: often while the jaw is moving down,
   * seldom while it is held still or closed.
   */
  gapMs(openMm, holdingMs = 0) {
    if (!this.ready) return 0;
    if (openMm == null || openMm < MIN_OPEN_MM) return 2000;
    return holdingMs > 1500 ? 700 : 150;
  }

  /** The jaw closed again: the next opening is a new path. */
  closed(openMm) {
    if (openMm != null && openMm < MIN_OPEN_MM) this.clearPath();
  }

  get ready() {
    return this.restFrames >= 5;
  }

  /**
   * Feed one normal (not squashed) frame: `r` from rawMetrics, `openMm` from the
   * Measurer. `resting` frames set the zero point. Returns the drift in mm
   * (positive = toward your left), or null when it can't be judged.
   */
  update(r, { openMm, ipdMm, resting }) {
    if (resting) {
      this.rest ??= { lateral: r.lateral, yaw: r.yaw };
      const a = this.ready ? 0.1 : 0.3;
      this.rest.lateral += a * (r.lateral - this.rest.lateral);
      this.rest.yaw += a * (r.yaw - this.rest.yaw);
      this.restFrames++;
    }
    if (!this.ready || openMm == null) return null;
    if (openMm < MIN_OPEN_MM) {
      this.clearPath(); // closed again: the next opening is a new path
      return null;
    }
    const yaw = r.yaw - this.rest.yaw;
    if (Math.abs(yaw) > MAX_YAW) return null;
    const mm = ((r.lateral - this.rest.lateral) * ipdMm + YAW_MM_PER_DEG * yaw) / FOLLOW;
    this.smooth = this.smooth == null ? mm : this.smooth + 0.35 * (mm - this.smooth);
    this.path.push(this.smooth);
    return this.smooth;
  }

  /** The path so far as {left, right, end} in mm, or null if too little was seen. */
  summary() {
    if (this.path.length < MIN_SAMPLES) return null;
    const tail = this.path.slice(-Math.max(3, Math.floor(this.path.length / 3))).sort((a, b) => a - b);
    const r1 = (v) => Math.round(v * 10) / 10 + 0;
    return {
      left: r1(Math.max(0, ...this.path)),
      right: r1(Math.max(0, ...this.path.map((v) => -v))),
      end: r1(tail[Math.floor(tail.length / 2)]),
    };
  }
}

/** 'straight' | 'left' | 'right' (ends off to that side) | 'left-back' | 'right-back' (returns to the middle) | 'both'. */
export function driftKind({ left, right, end }) {
  const l = left >= DRIFT_NOTE_MM;
  const r = right >= DRIFT_NOTE_MM;
  if (l && r) return 'both';
  if (!l && !r) return 'straight';
  const side = l ? 'left' : 'right';
  return (l ? end : -end) >= (l ? left : right) / 2 ? side : `${side}-back`;
}

export function driftText(d) {
  const mm = Math.round(Math.max(d.left, d.right));
  return {
    straight: 'No clear sideways drift',
    left: `Drifted to your left, about ${mm} mm`,
    right: `Drifted to your right, about ${mm} mm`,
    'left-back': `Swung to your left (about ${mm} mm), then came back`,
    'right-back': `Swung to your right (about ${mm} mm), then came back`,
    both: 'Moved to both sides while opening',
  }[driftKind(d)];
}

/** One line for a day's openings. */
export function driftDayText(list) {
  if (!list.length) return '–';
  const n = { left: 0, right: 0, both: 0 };
  for (const d of list) {
    const k = driftKind(d).replace('-back', '');
    if (k in n) n[k]++;
  }
  const parts = [
    n.left && `to your left in ${n.left}`,
    n.right && `to your right in ${n.right}`,
    n.both && `to both sides in ${n.both}`,
  ].filter(Boolean);
  return parts.length ? `Drifted ${parts.join(', ')} of ${list.length} openings` : `No clear drift in ${list.length} opening${list.length > 1 ? 's' : ''}`;
}
