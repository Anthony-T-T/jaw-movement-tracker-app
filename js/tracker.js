// Camera + MediaPipe Face Landmarker, turned into the handful of numbers the
// exercises need (smile, pucker, jaw opening in mm, lateral shift in mm...).
import { FilesetResolver, FaceLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

const VENDOR = new URL('../vendor/mediapipe/', import.meta.url).href;

// Face mesh landmark indices.
const L = {
  irisR: 468, // subject's right iris centre
  irisL: 473,
  irisREdge: [469, 471, 470, 472], // left/right, top/bottom edge of the iris
  irisLEdge: [474, 476, 475, 477],
  eyeOuterR: 33,
  eyeOuterL: 263,
  forehead: 10,
  noseBridge: 168,
  subnasale: 2,
  chin: 152,
  lipInnerTop: 13,
  lipInnerBottom: 14,
  mouthCornerR: 61,
  mouthCornerL: 291,
};

// Average human iris diameter (horizontal visible iris), used to estimate scale
// when you haven't entered your pupil distance. Varies about ±0.5 mm between people.
export const IRIS_MM = 11.7;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dist = (a, b) => len(sub(a, b));

/**
 * Pure geometry: landmarks (normalised MediaPipe output) + blendshapes -> raw
 * measurements in "face units" (multiples of the distance between the pupils),
 * which don't change as you move closer to or further from the camera.
 */
export function rawMetrics(landmarks, blendshapes, width, height) {
  const P = (i) => {
    const p = landmarks[i];
    return [p.x * width, p.y * height, p.z * width];
  };
  const ipd = dist(P(L.irisR), P(L.irisL));
  const irisDiam =
    (dist(P(L.irisREdge[0]), P(L.irisREdge[1])) +
      dist(P(L.irisREdge[2]), P(L.irisREdge[3])) +
      dist(P(L.irisLEdge[0]), P(L.irisLEdge[1])) +
      dist(P(L.irisLEdge[2]), P(L.irisLEdge[3]))) /
    4;

  // Face axes from the rigid upper face, so they don't move with the jaw.
  // ux points toward the subject's own left (independent of camera mirroring).
  const ux = unit(sub(P(L.eyeOuterL), P(L.eyeOuterR)));
  let down = sub(P(L.noseBridge), P(L.forehead));
  down = unit(sub(down, ux.map((v) => v * dot(down, ux))));

  const chin = P(L.chin);
  const open = dot(sub(chin, P(L.subnasale)), down) / ipd;
  const lateral = dot(sub(chin, P(L.noseBridge)), ux) / ipd;
  const lipGap = dist(P(L.lipInnerTop), P(L.lipInnerBottom)) / ipd;
  const mouthWidth = dist(P(L.mouthCornerR), P(L.mouthCornerL)) / ipd;

  const b = {};
  for (const c of blendshapes || []) b[c.categoryName] = c.score;
  const avg = (...k) => k.reduce((a, n) => a + (b[n] || 0), 0) / k.length;

  return {
    ipdPx: ipd,
    irisRatio: irisDiam / ipd, // iris diameter / pupil distance
    open,
    lateral,
    lipGap,
    mouthWidth,
    smile: avg('mouthSmileLeft', 'mouthSmileRight'),
    pucker: b.mouthPucker || 0,
    jawOpen: b.jawOpen || 0,
    jawSide: Math.max(b.jawLeft || 0, b.jawRight || 0),
    teethShow: (avg('mouthUpperUpLeft', 'mouthUpperUpRight') + avg('mouthLowerDownLeft', 'mouthLowerDownRight')) / 2,
  };
}

/**
 * Keeps a running "at rest" baseline for jaw position (mouth closed, jaw
 * centred) and converts the raw numbers into mm.
 */
export class Measurer {
  constructor() {
    this.restOpen = null;
    this.restLateral = null;
    this.restFrames = 0;
    this.irisRatios = [];
  }

  /** Forget the resting position; it is re-learned from the next relaxed frames. */
  reset() {
    this.restOpen = this.restLateral = null;
    this.restFrames = 0;
  }

  get calibrated() {
    return this.restFrames >= 15;
  }

  /** Pupil distance estimated from iris size (needs ~2 s of frames). */
  get autoIpdMm() {
    if (this.irisRatios.length < 60) return null;
    const s = [...this.irisRatios].sort((a, b) => a - b);
    const median = s[Math.floor(s.length / 2)];
    return IRIS_MM / median;
  }

  /**
   * `freeze` stops the resting baseline from being updated (used while a hold
   * is in progress so a slow, steady shift isn't mistaken for "rest").
   */
  update(r, { ipdMm, openFactor = 1, freeze = false }) {
    // Iris landmarks are only reliable when looking roughly at the camera.
    if (this.irisRatios.length < 300) this.irisRatios.push(r.irisRatio);

    let atRest = !freeze && r.jawOpen < 0.06 && r.lipGap < 0.05 && r.jawSide < 0.12 && r.pucker < 0.4;
    if (atRest && this.calibrated) {
      // Once we have a baseline, only nudge it with frames that are already close
      // to it (about 1.5 mm), so a held shift can never become the new "rest".
      atRest = Math.abs(r.lateral - this.restLateral) < 0.024 && Math.abs(r.open - this.restOpen) < 0.03;
    }
    if (atRest) {
      const a = this.restFrames < 15 ? 0.3 : 0.03;
      this.restOpen = this.restOpen == null ? r.open : this.restOpen + a * (r.open - this.restOpen);
      this.restLateral = this.restLateral == null ? r.lateral : this.restLateral + a * (r.lateral - this.restLateral);
      this.restFrames++;
    }
    const ok = this.calibrated;
    return {
      ...r,
      lipsClosed: r.lipGap < 0.06 && r.jawOpen < 0.2,
      lipsApart: r.lipGap >= 0.06,
      openMm: ok ? Math.max(0, (r.open - this.restOpen) * ipdMm * openFactor) : null,
      // Positive = chin moved toward your left.
      shiftMm: ok ? (r.lateral - this.restLateral) * ipdMm : null,
    };
  }
}

export class Tracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.lastTime = -1;
  }

  async init(onStatus = () => {}) {
    onStatus('Loading face tracking…');
    const fileset = await FilesetResolver.forVisionTasks(VENDOR + 'wasm');
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: VENDOR + 'face_landmarker.task', delegate },
      outputFaceBlendshapes: true,
      runningMode: 'VIDEO',
      numFaces: 1,
    });
    // iPhone/iPad Safari's WebGL path is unreliable for MediaPipe, and the CPU
    // path is fast enough there, so use it directly.
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    try {
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, opts(ios ? 'CPU' : 'GPU'));
    } catch {
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, opts('CPU'));
    }
  }

  async startCamera(onStatus = () => {}) {
    onStatus('Starting camera…');
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  stopCamera() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  /** Returns {landmarks, raw} for the newest video frame, null if no face, undefined if no new frame. */
  detect(now) {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.currentTime === this.lastTime) return undefined;
    this.lastTime = v.currentTime;
    const res = this.landmarker.detectForVideo(v, now);
    const lm = res.faceLandmarks?.[0];
    if (!lm) return null;
    return {
      landmarks: lm,
      raw: rawMetrics(lm, res.faceBlendshapes?.[0]?.categories, v.videoWidth, v.videoHeight),
    };
  }
}
