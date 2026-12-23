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
  upperLip: 0,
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
 * Head turn (yaw) and tilt (pitch) in degrees from MediaPipe's 4x4 face matrix
 * (column-major). Only changes from your resting pose are used, so the sign and
 * any constant offset don't matter.
 */
export function headPose(m) {
  if (!m) return { yaw: 0, pitch: 0 };
  const deg = 180 / Math.PI;
  const s = Math.hypot(m[0], m[1], m[2]) || 1;
  return { yaw: Math.asin(Math.max(-1, Math.min(1, -m[2] / s))) * deg, pitch: Math.atan2(m[6], m[10]) * deg };
}

/** True when the head is turned or tilted too far for any exercise to be judged. */
export const poseTooFar = (r) => Math.abs(r.yaw) > 25 || r.pitch < -25 || r.pitch > 40;

/**
 * How far (degrees) the head may move from its resting pose while the jaw is
 * being measured. A side shift is only a few mm, so it gets the tighter limit.
 */
export const POSE_LIMITS = { opening: { yaw: 12, pitch: 15 }, shift: { yaw: 6, pitch: 6 } };

/** Opening the jaw also nudges the model's pitch by about this much per mm. */
const PITCH_PER_OPEN_MM = 0.36;

/**
 * Side shift. All constants come from test photos of two faces warped by known
 * amounts. The model drags the chin along when only the lips move, and turning
 * the head moves the chin in the picture, so both are taken out:
 *   chin     = chin movement + YAW_MM_PER_DEG * head turn
 *   reading  = (chin - READ.lip * upper lip) / READ.follow     best mm estimate
 *   evidence = (chin - DETECT.lip * upper lip) / DETECT.follow  strict, for counting
 * `follow` is the part of a real shift that is left after the subtraction.
 */
const YAW_MM_PER_DEG = 0.3;
const READ = { lip: 0.7, follow: 0.37 };
const DETECT = { lip: 1.1, follow: 0.25 };
/**
 * How much a head turn moves the chin differs from face to face, so the evidence
 * must also beat this many mm per degree away from rest (past a small wobble).
 */
const POSE_DOUBT = { yaw: 1, pitch: 0.8, wobble: 1.5 };

/**
 * Hold a new pose, relaxed, for this long and it becomes the resting pose. Longer
 * than a hold, so trying a side shift with the head turned isn't taken for rest.
 */
const REREST_MS = 6000;

/**
 * Not every relaxed face looks relaxed to the model: lips may not quite meet and
 * the jaw may sit to one side, above all after surgery. So if the usual limits
 * aren't met, a mouth kept still for STILL_MS becomes the resting position, and
 * after GIVE_UP_MS the latest position does, still or not, so nobody gets stuck.
 */
const STILL_MS = 1000;
const GIVE_UP_MS = 5000;
/** Most movement (face units; degrees for the head) that still counts as still. */
const STILL = { open: 0.04, lateral: 0.03, lipGap: 0.04, yaw: 4, pitch: 5 };
/** A mouth open this far (about 20 mm) is never taken as rest. */
const REST_MAX_GAP = 0.32;

/**
 * Pure geometry: landmarks (normalised MediaPipe output) + blendshapes -> raw
 * measurements in "face units" (multiples of the distance between the pupils),
 * which don't change as you move closer to or further from the camera.
 */
export function rawMetrics(landmarks, blendshapes, width, height, matrix) {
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

  // Jaw movement is measured in the image plane, along axes taken from the eye
  // line, which doesn't move with the jaw. The model's depth (z) estimate is
  // left out: when the mouth opens it pushes the chin backwards in depth, and
  // projecting that onto a tilted "down" axis cancelled about half of the
  // real opening. You face the camera for these exercises, so the image plane
  // is the face plane.
  const Q = (i) => [landmarks[i].x * width, landmarks[i].y * height, 0];
  const ipd2 = dist(Q(L.irisR), Q(L.irisL));
  // ux points toward the subject's own left (independent of camera mirroring).
  const ux = unit(sub(Q(L.eyeOuterL), Q(L.eyeOuterR)));
  let down = [-ux[1], ux[0], 0];
  if (dot(down, sub(Q(L.chin), Q(L.noseBridge))) < 0) down = down.map((v) => -v);

  const chin = Q(L.chin);
  const open = dot(sub(chin, Q(L.subnasale)), down) / ipd2;
  const lateral = dot(sub(chin, Q(L.noseBridge)), ux) / ipd2;
  const upperLip = dot(sub(Q(L.upperLip), Q(L.noseBridge)), ux) / ipd2;
  const lipGap = dist(P(L.lipInnerTop), P(L.lipInnerBottom)) / ipd;
  const mouthWidth = dist(P(L.mouthCornerR), P(L.mouthCornerL)) / ipd;

  const b = {};
  for (const c of blendshapes || []) b[c.categoryName] = c.score;
  const avg = (...k) => k.reduce((a, n) => a + (b[n] || 0), 0) / k.length;

  return {
    ...headPose(matrix),
    ipdPx: ipd,
    irisRatio: irisDiam / ipd, // iris diameter / pupil distance
    open,
    lateral,
    upperLip,
    lipGap,
    mouthWidth,
    smile: avg('mouthSmileLeft', 'mouthSmileRight'),
    pucker: b.mouthPucker || 0,
    jawOpen: b.jawOpen || 0,
    jawSide: Math.max(b.jawLeft || 0, b.jawRight || 0),
    teethShow: (avg('mouthUpperUpLeft', 'mouthUpperUpRight') + avg('mouthLowerDownLeft', 'mouthLowerDownRight')) / 2,
  };
}

// Points that must all be on screen for a frame to count: brow, both sides of
// the face, eyes, nose, mouth corners, lips, jaw corners and chin. The model
// guesses positions for parts of the face it can't see, so those are not to be
// trusted. The top of the forehead may be cut off; nothing is measured there.
const MUST_SEE = [9, 234, 454, 33, 263, 468, 473, 1, 61, 291, 0, 17, 172, 397, 148, 377, 152];

/**
 * True when every needed face point is inside the part of the frame you can see.
 * `box` is that part as fractions of the frame (the video is cropped to fit the
 * screen); `margin` keeps points off the very edge, where the model squeezes a
 * cut-off face to fit.
 */
export function faceInView(landmarks, box = { x0: 0, y0: 0, x1: 1, y1: 1 }, margin = 0.015) {
  return MUST_SEE.every((i) => {
    const p = landmarks[i];
    return p.x > box.x0 + margin && p.x < box.x1 - margin && p.y > box.y0 + margin && p.y < box.y1 - margin;
  });
}

/** The part of a video frame left visible by `object-fit: cover`. */
export function visibleBox(videoW, videoH, boxW, boxH) {
  if (!videoW || !videoH || !boxW || !boxH) return { x0: 0, y0: 0, x1: 1, y1: 1 };
  const scale = Math.max(boxW / videoW, boxH / videoH);
  const fx = boxW / (videoW * scale);
  const fy = boxH / (videoH * scale);
  return { x0: (1 - fx) / 2, y0: (1 - fy) / 2, x1: (1 + fx) / 2, y1: (1 + fy) / 2 };
}

/** What is remembered about your resting position. */
const REST_KEYS = ['open', 'lateral', 'upperLip', 'lipGap', 'yaw', 'pitch', 'jawOpen', 'jawSide', 'pucker'];

const median = (a) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];

/**
 * Keeps a running "at rest" baseline for jaw position (mouth closed, jaw
 * centred) and converts the raw numbers into mm.
 */
export class Measurer {
  constructor() {
    this.irisRatios = [];
    this.reset();
  }

  /** Forget the resting position; it is re-learned from the next relaxed frames. */
  reset() {
    this.rest = null;
    this.restFrames = 0;
    this.movedPose = null;
    this.smooth = null;
    this.recent = [];
    this.learningSince = null;
    this.closedFrames = 0;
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
   * `limits` is one of POSE_LIMITS; `offPose` in the result means the head has
   * moved too far from its resting pose for the mm values to be trusted.
   */
  update(r, { ipdMm, openFactor = 1, freeze = false, squashed = false, limits = POSE_LIMITS.opening, t = 0 }) {
    // Iris size sets the mm scale; skip squashed frames, where it is distorted.
    if (!squashed && this.irisRatios.length < 300) this.irisRatios.push(r.irisRatio);

    // Rest was learned with the mouth partly open and it has since closed: start over.
    const closed = this.calibrated && !freeze && r.lipGap < this.rest.lipGap - 0.04 && r.open < this.rest.open - 0.02;
    this.closedFrames = closed ? this.closedFrames + 1 : 0;
    if (this.closedFrames >= 6) this.reset();

    if (!this.calibrated && !freeze) this.#settle(r, t);
    // Relaxed by the usual limits, or no further from them than your own rest is.
    const own = this.calibrated ? this.rest : { jawOpen: 0, lipGap: 0, jawSide: 0, pucker: 0 };
    const relaxed =
      !freeze &&
      r.jawOpen < Math.max(0.06, own.jawOpen + 0.04) &&
      r.lipGap < Math.max(0.05, own.lipGap + 0.03) &&
      r.jawSide < Math.max(0.12, own.jawSide + 0.06) &&
      r.pucker < Math.max(0.4, own.pucker + 0.1);
    const offPose = this.#checkPose(r, { ipdMm, limits, relaxed, t });

    let atRest = relaxed && !offPose && Math.abs(r.yaw) < 20;
    if (atRest && this.calibrated) {
      // Once we have a baseline, only nudge it with frames that are already close
      // to it (0.5 mm sideways, 2 mm down), so a held movement can never become
      // the new "rest".
      atRest = Math.abs(r.lateral - this.rest.lateral) < 0.008 && Math.abs(r.open - this.rest.open) < 0.03;
    }
    if (atRest) {
      const a = this.restFrames < 15 ? 0.3 : 0.03;
      this.rest ??= Object.fromEntries(REST_KEYS.map((k) => [k, r[k]]));
      for (const k of REST_KEYS) this.rest[k] += a * (r[k] - this.rest[k]);
      this.restFrames++;
    }

    const out = {
      ...r,
      offPose,
      resting: atRest,
      // Lips parted compared with rest, for people whose lips don't quite meet.
      lipPart: Math.max(0, r.lipGap - (this.rest?.lipGap ?? 0)),
      lipsClosed: r.lipGap < 0.06 && r.jawOpen < 0.2,
      lipsApart: r.lipGap >= 0.06,
      openMm: null,
      shiftMm: null,
      shiftScore: 0,
    };
    if (this.calibrated) {
      out.openMm = this.#opening(r, ipdMm) * openFactor;
      // Positive = chin moved toward your left.
      const shift = this.#shift(r, ipdMm);
      out.shiftMm = shift.mm;
      out.shiftScore = shift.score;
    }
    return out;
  }

  /** Learn rest from a steady mouth when the usual "relaxed" limits aren't met. */
  #settle(r, t) {
    this.learningSince ??= t;
    this.recent.push({ r, t });
    while (this.recent[0].t < t - STILL_MS) this.recent.shift();
    if (t - this.learningSince < STILL_MS || this.recent.length < 4) return;
    const values = (k) => this.recent.map((f) => f.r[k]);
    if (median(values('lipGap')) > REST_MAX_GAP || Math.abs(median(values('yaw'))) > 25) return;
    const still = Object.entries(STILL).every(([k, most]) => Math.max(...values(k)) - Math.min(...values(k)) < most);
    if (!still && t - this.learningSince < GIVE_UP_MS) return;
    this.rest = Object.fromEntries(REST_KEYS.map((k) => [k, median(values(k))]));
    this.restFrames = 15;
    this.recent = [];
  }

  /**
   * Jaw opening in mm: the chin's drop from rest, but never much more than the
   * gap that opened between the lips. Tilting the head or lowering the camera
   * moves the chin in the picture without parting the lips.
   */
  #opening(r, ipdMm) {
    const drop = (r.open - this.rest.open) * ipdMm;
    const gap = (r.lipGap - this.rest.lipGap) * ipdMm;
    return Math.max(0, Math.min(drop, gap * 1.3));
  }

  /** Sideways jaw shift with lip movement and small head turns removed. */
  #shift(r, ipdMm) {
    // Averaged over several frames, because the correction amplifies jitter.
    const now = { lateral: r.lateral, upperLip: r.upperLip, yaw: r.yaw, pitch: r.pitch };
    this.smooth ??= now;
    for (const k in now) this.smooth[k] += 0.25 * (now[k] - this.smooth[k]);
    const s = this.smooth;
    const yaw = s.yaw - this.rest.yaw;
    const pitch = s.pitch - this.rest.pitch;
    const chin = (s.lateral - this.rest.lateral) * ipdMm + YAW_MM_PER_DEG * yaw;
    const lip = (s.upperLip - this.rest.upperLip) * ipdMm;

    const past = (deg) => Math.max(0, Math.abs(deg) - POSE_DOUBT.wobble);
    const doubt = POSE_DOUBT.yaw * past(yaw) + POSE_DOUBT.pitch * past(pitch);
    const evidence = (chin - DETECT.lip * lip) / DETECT.follow;
    const score = evidence * chin > 0 ? Math.sign(chin) * Math.max(0, Math.abs(evidence) - doubt) : 0;
    return { score, mm: Math.abs(score) < 0.5 ? 0 : (chin - READ.lip * lip) / READ.follow };
  }

  #checkPose(r, { ipdMm, limits, relaxed, t }) {
    if (!this.calibrated) return false;
    const pitch = r.pitch + PITCH_PER_OPEN_MM * this.#opening(r, ipdMm);
    const off = Math.abs(r.yaw - this.rest.yaw) > limits.yaw || Math.abs(pitch - this.rest.pitch) > limits.pitch;
    // If you have settled into a new position (moved the phone, sat back), start
    // over from there instead of asking you to find the old one.
    const m = this.movedPose;
    if (!off || !relaxed) this.movedPose = null;
    else if (!m || Math.abs(r.yaw - m.yaw) > 3 || Math.abs(r.pitch - m.pitch) > 3) this.movedPose = { yaw: r.yaw, pitch: r.pitch, t };
    else if (t - m.t > REREST_MS) {
      this.reset();
      return false;
    }
    return off;
  }
}

/**
 * How much to squash the camera frame vertically while measuring jaw opening.
 *
 * The face landmark model was trained mostly on ordinary expressions, so with a
 * wide-open mouth it stops following the chin. In tests with a face whose jaw
 * was opened by a known amount, the chin landmark stopped moving at about 27 mm
 * of real opening. Squashing the frame makes a wide-open face look like a
 * moderately open one, which the model follows further; the landmarks are
 * stretched back to true proportions afterwards.
 */
export const OPEN_SQUASH = 0.6;

/**
 * Time between tracked frames, in ms. Running the model on every camera frame
 * makes a phone hot; about 12 times a second is plenty for a 5-second hold.
 * On a slower phone the gap grows so the model rests at least half of the time.
 */
const FRAME_GAP_MS = 80;
const MAX_FRAME_GAP_MS = 160;
export const frameGap = (costMs) => Math.min(MAX_FRAME_GAP_MS, Math.max(FRAME_GAP_MS, costMs * 2));

export class Tracker {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.lastTime = -1;
    this.nextAt = 0; // earliest time for the next tracked frame
    /** Vertical scale applied to frames before detection (1 = none). */
    this.squash = 1;
    this.canvas = document.createElement('canvas');
  }

  async init(onStatus = () => {}) {
    onStatus('Loading face tracking…');
    const fileset = await FilesetResolver.forVisionTasks(VENDOR + 'wasm');
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: VENDOR + 'face_landmarker.task', delegate },
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      runningMode: 'VIDEO',
      numFaces: 1,
    });
    // iPhone/iPad Safari's WebGL path is unreliable for MediaPipe, and the CPU
    // path is fast enough there, so use it directly.
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    this.create = async () => {
      try {
        return await FaceLandmarker.createFromOptions(fileset, opts(ios ? 'CPU' : 'GPU'));
      } catch {
        return await FaceLandmarker.createFromOptions(fileset, opts('CPU'));
      }
    };
    this.landmarker = await this.create();
  }

  /**
   * A second model for sideways drift. It sees the normal frame: squashing it
   * helps with how far the jaw opens but throws off the sideways position.
   * Drift is an extra, so if this fails the exercise carries on without it.
   */
  loadDrift() {
    this.driftLoad ??= this.create()
      .then((m) => (this.driftLandmarker = m))
      .catch((err) => console.warn('Drift tracking unavailable', err));
    return this.driftLoad;
  }

  /** Raw metrics from the normal frame, or null. */
  detectDrift(now) {
    const v = this.video;
    if (!this.driftLandmarker || v.readyState < 2) return null;
    const res = this.driftLandmarker.detectForVideo(v, now);
    const lm = res.faceLandmarks?.[0];
    return lm ? rawMetrics(lm, [], v.videoWidth, v.videoHeight, res.facialTransformationMatrixes?.[0]?.data) : null;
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

  /** Returns {landmarks, raw} for the newest video frame, null if no face, undefined if it isn't time for one yet. */
  detect(now) {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.currentTime === this.lastTime || now < this.nextAt) return undefined;
    this.lastTime = v.currentTime;
    let src = v;
    if (this.squash !== 1) {
      // Landmarks come back as fractions of the frame, so reading them against
      // the real video size below undoes the squash.
      const c = this.canvas;
      const w = v.videoWidth;
      const h = Math.round(v.videoHeight * this.squash);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      c.getContext('2d').drawImage(v, 0, 0, w, h);
      src = c;
    }
    const began = performance.now();
    const res = this.landmarker.detectForVideo(src, now);
    this.nextAt = now + frameGap(performance.now() - began) - 8; // 8 ms: half a screen refresh
    const lm = res.faceLandmarks?.[0];
    if (!lm) return null;
    return {
      landmarks: lm,
      raw: rawMetrics(lm, res.faceBlendshapes?.[0]?.categories, v.videoWidth, v.videoHeight, res.facialTransformationMatrixes?.[0]?.data),
    };
  }
}
