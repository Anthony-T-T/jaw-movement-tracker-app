import { EXERCISES, RepCounter, byId } from './exercises.js';
import { Store, dayKey } from './store.js';
import { Tracker, Measurer, OPEN_SQUASH, POSE_LIMITS, faceInView, visibleBox, poseTooFar } from './tracker.js';
import { DriftMeter, driftText, driftDayText } from './drift.js';
import { renderHeatmap, renderLineChart, prettyDate } from './charts.js';

const $ = (id) => document.getElementById(id);
const store = new Store();
const measurer = new Measurer();
const drift = new DriftMeter();
let tracker = null;

/* ---------------- Navigation ---------------- */

let currentView = 'home';
function show(view) {
  currentView = view;
  for (const v of ['home', 'session', 'progress', 'settings']) $(`view-${v}`).hidden = v !== view;
  document.body.classList.toggle('in-session', view === 'session');
  for (const b of $('tabs').querySelectorAll('button')) b.classList.toggle('active', b.dataset.view === view);
  if (view === 'home') renderHome();
  if (view === 'progress') renderProgress();
  if (view === 'settings') renderSettings();
  window.scrollTo(0, 0);
}
$('tabs').addEventListener('click', (e) => {
  const v = e.target.closest('button')?.dataset.view;
  if (v) show(v);
});

/* ---------------- Home ---------------- */

const fmtMm = (v) => (v == null ? '–' : `${v.toFixed(1)} mm`);

function renderHome() {
  $('today-label').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const s = store.summary();
  const { reps } = store.settings;
  $('today-sets').textContent = `${s.fullSets} of ${s.target} sets`;
  const startedNext = s.perEx.some((e) => e.reps > s.fullSets * reps);
  $('today-pips').innerHTML = Array.from({ length: s.target }, (_, i) => {
    const cls = i < s.fullSets ? 'on' : i === s.fullSets && startedNext ? 'part' : '';
    return `<span class="pip ${cls}"></span>`;
  }).join('');
  const next = s.fullSets + 1;
  $('btn-start-set').textContent = s.fullSets >= s.target ? `All done today · start set ${next}` : `Start set ${next}`;

  $('exercise-list').innerHTML = s.perEx
    .map((e) => {
      const ex = byId(e.id);
      const inSet = e.reps % reps;
      const sub = `${e.sets}/${s.target} sets` + (inSet ? ` · ${inSet}/${reps} reps into the next` : '');
      return `<li><button data-ex="${e.id}"><span class="ex-name">${ex.name}<div class="ex-sub">${sub}</div></span><span class="chev">›</span></button></li>`;
    })
    .join('');

  $('rom-today').innerHTML = [
    ['Opening', s.rom.open],
    ['Left', s.rom.left],
    ['Right', s.rom.right],
  ]
    .map(([l, v]) => `<div><div class="v">${v == null ? '–' : v.toFixed(1)}</div><div class="l">${l} best today (mm)</div></div>`)
    .join('');
}

$('exercise-list').addEventListener('click', (e) => {
  const id = e.target.closest('button')?.dataset.ex;
  if (id) startSession([id]);
});

$('btn-start-set').addEventListener('click', () => {
  // A guided set: every exercise that hasn't reached the next set number yet.
  const target = store.summary().fullSets + 1;
  const queue = EXERCISES.filter((ex) => store.setsFor(ex.id) < target).map((ex) => ex.id);
  startSession(queue.length ? queue : EXERCISES.map((e) => e.id));
});

/* ---------------- Session ---------------- */

let session = null;
let raf = 0;
let wakeLock = null;

async function startSession(queue) {
  session = { queue, idx: 0, counter: null, peak: null };
  show('session');
  $('stage-msg').textContent = 'Loading…';
  try {
    if (!tracker) {
      tracker = new Tracker($('video'));
      await tracker.init((m) => ($('stage-msg').textContent = m));
    }
    await tracker.startCamera((m) => ($('stage-msg').textContent = m));
  } catch (err) {
    console.error(err);
    $('stage-msg').textContent =
      err?.name === 'NotAllowedError'
        ? 'Camera access was blocked. Allow the camera for this site in your browser settings, then try again.'
        : `Couldn't start: ${err?.message || err}`;
    return;
  }
  if (!session) return; // ended while loading
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    /* not supported; fine */
  }
  beginExercise();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);
}

function beginExercise() {
  const id = session.queue[session.idx];
  const ex = byId(id);
  const st = store.settings;
  const doneInSet = store.day().ex[id].reps % st.reps;
  const sens = st.sensitivity;
  session.ex = ex;
  session.counter = new RepCounter({
    holdMs: st.holdSec * 1000,
    reps: st.reps - doneInSet,
    start: ex.start * sens,
    stop: ex.stop * sens,
    sides: ex.sides || null,
  });
  session.offset = doneInSet;
  session.peak = null;
  session.lastStatus = '';
  measurer.reset();
  drift.reset();
  session.drift = id === 'jawOpen' && st.trackDrift;
  session.driftAt = 0;
  if (session.drift) tracker.loadDrift();
  $('s-drift').hidden = !session.drift;
  $('s-drift').textContent = 'Sideways drift shows here after each opening.';

  $('s-step').textContent = session.queue.length > 1 ? `Exercise ${session.idx + 1} of ${session.queue.length}` : 'Exercise';
  $('s-name').textContent = ex.name;
  $('s-cue').textContent = ex.cue;
  $('s-reps-total').textContent = st.reps;
  $('s-measure').hidden = !ex.measure;
  $('btn-rezero').hidden = !ex.measure;
  $('btn-skip').textContent = session.idx < session.queue.length - 1 ? 'Next exercise ›' : 'Finish ✓';
  // Jaw opening is measured on a vertically squashed frame (see tracker.js).
  tracker.squash = ex.squash ? OPEN_SQUASH : 1;
  updateRepsLabel();
  updateBest();
  setRing(0, '');
}

function updateRepsLabel() {
  $('s-reps').textContent = session.offset + session.counter.repsDone;
}

function romKind(ex, side) {
  return ex.id === 'jawOpen' ? 'open' : side;
}

function updateBest() {
  const ex = session.ex;
  if (!ex.measure) return;
  const r = store.summary().rom;
  $('m-best').textContent =
    ex.id === 'jawOpen' ? fmtMm(r.open) : `L ${r.left == null ? '–' : r.left.toFixed(1)} · R ${r.right == null ? '–' : r.right.toFixed(1)}`;
}

function setRing(frac, text, done = false) {
  $('ring-fg').style.strokeDashoffset = String(326.7 * (1 - frac));
  $('ring-text').textContent = text;
  $('ring-fg').parentElement.parentElement.classList.toggle('done', done);
}

function loop(now) {
  if (!session) return;
  raf = requestAnimationFrame(loop);
  const det = tracker.detect(now);
  if (det === undefined) return; // no new frame
  const ex = session.ex;
  const c = session.counter;

  // Frames with part of the face off screen are ignored: they can't start or
  // continue a hold, and don't affect the resting position.
  const v = $('video');
  const inView = !!det && faceInView(det.landmarks, visibleBox(v.videoWidth, v.videoHeight, v.clientWidth, v.clientHeight));

  let metrics = null;
  if (inView) {
    metrics = measurer.update(det.raw, {
      ipdMm: store.ipdMm,
      openFactor: store.settings.openFactor,
      freeze: c.state !== 'ready',
      squashed: tracker.squash !== 1,
      limits: ex.sides ? POSE_LIMITS.shift : POSE_LIMITS.opening,
      t: now,
    });
    const auto = measurer.autoIpdMm;
    if (auto && !store.settings.autoIpdMm) store.setSetting('autoIpdMm', Math.round(auto * 10) / 10);
  }
  // Sideways drift while opening, on as few frames as it needs (see gapMs).
  if (session.drift && metrics && !metrics.offPose && c.state !== 'release') {
    drift.closed(metrics.openMm);
    const gap = drift.gapMs(metrics.openMm, c.state === 'holding' ? now - c.holdStart : 0);
    if (now - session.driftAt >= gap) {
      const raw = tracker.detectDrift(now);
      if (raw) {
        session.driftAt = now;
        drift.update(raw, { openMm: metrics.openMm, ipdMm: store.ipdMm, resting: metrics.resting });
      }
    }
  }
  drawOverlay(det?.landmarks);

  // Measured exercises need a resting position first.
  const needsRest = ex.measure && !measurer.calibrated;
  // Head turned or tilted: nothing counts until you face the camera again.
  const badPose = !!metrics && (poseTooFar(metrics) || (!!ex.measure && metrics.offPose));
  const scores =
    !metrics || badPose ? null : needsRest ? (ex.sides ? { left: 0, right: 0 } : 0) : ex.score(metrics);

  // Live measurement readout.
  if (ex.measure && metrics && badPose) $('m-now').textContent = '–';
  else if (ex.measure && metrics) {
    const v = ex.id === 'jawOpen' ? metrics.openMm : metrics.shiftMm;
    $('m-now').textContent =
      v == null ? '–' : ex.id === 'jawOpen' ? fmtMm(v) : `${Math.abs(v).toFixed(1)} mm ${v > 0.5 ? 'L' : v < -0.5 ? 'R' : ''}`;
  }

  const events = c.update(now, scores);
  const side = c.side;

  // Track the peak measurement during the hold.
  if (c.state === 'holding' && ex.measure && metrics && scores != null) {
    const v = ex.id === 'jawOpen' ? metrics.openMm : side === 'right' ? -metrics.shiftMm : metrics.shiftMm;
    if (v != null) session.peak = session.peak == null ? v : Math.max(session.peak, v);
    $('m-peak').textContent = fmtMm(session.peak);
  }

  for (const e of events) {
    if (e.type === 'holdStart') {
      session.peak = null;
      cue('start');
    } else if (e.type === 'holdBroken') {
      cue('broken');
      flash(`Hold lost at ${(e.heldMs / 1000).toFixed(1)} s. Try again.`);
    } else if (e.type === 'holdComplete') {
      cue('complete');
      if (ex.measure && session.peak != null) store.addRom(romKind(ex, e.side), session.peak);
      if (ex.id === 'jawOpen' && session.peak != null) lastOpenReading = session.peak;
      if (session.drift) {
        const d = drift.summary();
        if (d) store.addDrift(d);
        $('s-drift').textContent = d ? `${driftText(d)}.` : "Couldn't judge sideways drift that time. Keep your head still.";
      }
      updateBest();
    } else if (e.type === 'repComplete') {
      store.addRep(ex.id);
      updateRepsLabel();
    } else if (e.type === 'done') {
      cue('done');
      setTimeout(() => session?.counter === c && nextExercise(), 900);
    }
  }

  // Meter, ring, side arrow and status text.
  const s = scores == null ? 0 : typeof scores === 'number' ? scores : scores[side] ?? 0;
  $('meter-fill').style.width = `${Math.max(0, Math.min(100, (s / c.start) * 75))}%`;

  const arrow = $('side-arrow');
  arrow.hidden = !ex.sides || c.state === 'done';
  if (ex.sides) {
    // The video is mirrored, so your left is on the left of the screen.
    arrow.className = `side-arrow ${side}`;
    arrow.textContent = side === 'left' ? '← Your left' : 'Your right →';
  }

  const holdSec = store.settings.holdSec;
  let status;
  if (!inView) {
    setRing(0, '');
    status = 'Move so your whole face is in view.';
  } else if (badPose) {
    setRing(0, '');
    status = ex.measure ? 'Keep your head still, facing the camera.' : 'Turn to face the camera.';
  } else if (needsRest) status = 'Relax with your teeth together for a moment…';
  else if (c.state === 'holding') {
    const left = Math.max(0, holdSec - (now - c.holdStart) / 1000);
    setRing(c.progress(now), Math.ceil(left).toString());
    status = 'Hold it…';
  } else if (c.state === 'release') {
    setRing(1, '✓', true);
    status = ex.sides ? 'Good. Now the other side.' : 'Good. Relax, then go again.';
  } else if (c.state === 'done') {
    setRing(1, '✓', true);
    status = 'Exercise complete!';
  } else {
    setRing(0, '');
    status = ex.sides ? `Shift your jaw to your ${side}.` : 'Ready. Start the movement.';
  }
  if (Date.now() < flashUntil) status = flashText;
  if (status !== session.lastStatus) {
    $('s-status').textContent = status;
    session.lastStatus = status;
  }
  $('stage-msg').textContent = !det ? 'No face detected' : inView ? '' : 'Part of your face is off screen';
  if (DEBUG && metrics) {
    const r = (v) => (v == null ? '–' : v.toFixed(3));
    $('s-debug').hidden = false;
    $('s-debug').textContent =
      `state ${c.state} side ${side ?? '-'} score ${r(s)} (start ${r(c.start)} stop ${r(c.stop)})\n` +
      `smile ${r(metrics.smile)} pucker ${r(metrics.pucker)} jawOpen ${r(metrics.jawOpen)} teeth ${r(metrics.teethShow)}\n` +
      `lipGap ${r(metrics.lipGap)} openMm ${r(metrics.openMm)} shiftMm ${r(metrics.shiftMm)} shiftScore ${r(metrics.shiftScore)} ipd ${store.ipdMm} rest ${measurer.calibrated}\n` +
      `yaw ${r(metrics.yaw)} pitch ${r(metrics.pitch)} offPose ${metrics.offPose}`;
  }
}

// Add #debug to the URL to see the raw detection numbers during an exercise.
const DEBUG = location.hash.includes('debug');

let flashText = '',
  flashUntil = 0;
function flash(text) {
  flashText = text;
  flashUntil = Date.now() + 2000;
}

function nextExercise() {
  if (!session) return;
  session.idx++;
  if (session.idx >= session.queue.length) {
    endSession(true);
  } else {
    beginExercise();
  }
}

function endSession(completed = false) {
  cancelAnimationFrame(raf);
  tracker?.stopCamera();
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
  const wasGuided = session && session.queue.length > 1;
  session = null;
  show('home');
  if (completed && wasGuided) {
    const s = store.summary();
    $('today-sets').textContent = `${s.fullSets} of ${s.target} sets · nice work!`;
  }
}

$('btn-skip').addEventListener('click', nextExercise);
$('btn-end').addEventListener('click', () => endSession());
$('btn-rezero').addEventListener('click', () => {
  measurer.reset();
  drift.reset();
  flash('Relax with your teeth together to set the zero point.');
});
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && session && !wakeLock) {
    try {
      wakeLock = await navigator.wakeLock?.request('screen');
    } catch {}
  }
});

/* Face overlay: a few points so you can see tracking is working. */
const OVERLAY_POINTS = [61, 291, 13, 14, 0, 17, 152, 2, 168, 468, 473];
function drawOverlay(lm) {
  const cv = $('overlay');
  const v = $('video');
  if (cv.width !== v.videoWidth) {
    cv.width = v.videoWidth;
    cv.height = v.videoHeight;
  }
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (!lm) return;
  ctx.fillStyle = '#2dd4bf';
  for (const i of OVERLAY_POINTS) {
    const p = lm[i];
    ctx.beginPath();
    ctx.arc(p.x * cv.width, p.y * cv.height, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* Sounds: short beeps via WebAudio, plus vibration where supported. */
let audio = null;
function tone(freq, ms, when = 0) {
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.value = freq;
  o.connect(g).connect(audio.destination);
  const t = audio.currentTime + when;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
  o.start(t);
  o.stop(t + ms / 1000 + 0.02);
}
function cue(kind) {
  if (!store.settings.sound) return;
  try {
    if (kind === 'start') tone(660, 120);
    if (kind === 'complete') (tone(880, 120), tone(1175, 160, 0.13));
    if (kind === 'broken') tone(220, 250);
    if (kind === 'done') (tone(880, 120), tone(1175, 120, 0.13), tone(1568, 220, 0.26));
    navigator.vibrate?.(kind === 'broken' ? [80, 60, 80] : 60);
  } catch {}
}
// iPhone Safari only allows sound from an audio context created or resumed
// during a tap, so set it up on the first tap (e.g. the Start button).
document.addEventListener(
  'pointerdown',
  () => {
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      audio.resume?.();
    } catch {}
  },
  { passive: true }
);

/* ---------------- Progress ---------------- */

let selectedDay = dayKey();
function renderProgress() {
  renderHeatmap($('heatmap'), (k) => store.summary(k), (k) => {
    selectedDay = k;
    renderProgress();
  }, { selected: selectedDay });

  // Streak of days with all sets done (today counts if done, otherwise starts from yesterday).
  let streak = 0;
  const d = new Date();
  if (store.summary(dayKey(d)).level !== 'full') d.setDate(d.getDate() - 1);
  while (store.summary(dayKey(d)).level === 'full') {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  $('streak').textContent = streak ? `${streak}-day streak of all sets done` : 'Tap a day to see its details.';

  const s = store.summary(selectedDay);
  $('day-detail').innerHTML =
    `<strong>${prettyDate(selectedDay)}</strong> · ${s.fullSets} of ${s.target} full sets` +
    '<table>' +
    s.perEx.map((e) => `<tr><td>${byId(e.id).name}</td><td>${e.sets} sets · ${e.reps} reps</td></tr>`).join('') +
    `<tr><td>Best jaw opening</td><td>${fmtMm(s.rom.open)}</td></tr>` +
    `<tr><td>Drift while opening</td><td>${driftDayText(s.drift)}</td></tr>` +
    `<tr><td>Best shift left / right</td><td>${fmtMm(s.rom.left)} / ${fmtMm(s.rom.right)}</td></tr>` +
    '</table>';

  const css = getComputedStyle(document.documentElement);
  const c1 = css.getPropertyValue('--series-1').trim();
  const c2 = css.getPropertyValue('--series-2').trim();
  const days = store.dayKeys().map((k) => store.summary(k));
  const pts = (f) => days.filter((x) => x.rom[f] != null).map((x) => ({ key: x.key, v: x.rom[f] }));
  renderLineChart($('chart-open'), [{ name: 'Opening', color: c1, points: pts('open') }]);
  // A typical (median) opening each day, so one odd rep doesn't set the trend.
  const median = (a) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];
  const driftPts = (side) => days.filter((x) => x.drift.length).map((x) => ({ key: x.key, v: median(x.drift.map((d) => d[side])) }));
  renderLineChart($('chart-drift'), [
    { name: 'To your left', color: c1, points: driftPts('left') },
    { name: 'To your right', color: c2, points: driftPts('right') },
  ]);
  renderLineChart($('chart-lateral'), [
    { name: 'Left', color: c1, points: pts('left') },
    { name: 'Right', color: c2, points: pts('right') },
  ]);
}

/* ---------------- Settings ---------------- */

let lastOpenReading = null;
function renderSettings() {
  const s = store.settings;
  $('set-ipd').value = s.ipdMm ?? '';
  $('auto-ipd').textContent = s.autoIpdMm ? `estimated ${s.autoIpdMm} mm` : 'not measured yet; do an exercise first';
  $('set-hold').value = s.holdSec;
  $('set-reps').value = s.reps;
  $('set-sets').value = s.setsPerDay;
  $('set-sens').value = 2 - s.sensitivity; // slider right = more sensitive
  $('set-sound').checked = s.sound;
  $('set-drift').checked = s.trackDrift;
  $('open-factor').textContent = s.openFactor.toFixed(2);
  const best = store.summary().rom.open;
  $('last-open').textContent = lastOpenReading != null ? fmtMm(lastOpenReading) : best != null ? `${fmtMm(best)} (best today)` : 'none yet';
}

const num = (el, min, max) => {
  const v = parseFloat(el.value);
  return isFinite(v) ? Math.min(max, Math.max(min, v)) : null;
};
$('set-ipd').addEventListener('change', (e) => store.setSetting('ipdMm', num(e.target, 45, 80)));
$('set-hold').addEventListener('change', (e) => store.setSetting('holdSec', num(e.target, 1, 30) ?? 5));
$('set-reps').addEventListener('change', (e) => store.setSetting('reps', Math.round(num(e.target, 1, 50) ?? 10)));
$('set-sets').addEventListener('change', (e) => store.setSetting('setsPerDay', Math.round(num(e.target, 1, 10) ?? 3)));
$('set-sens').addEventListener('change', (e) => store.setSetting('sensitivity', +(2 - parseFloat(e.target.value)).toFixed(2)));
$('set-sound').addEventListener('change', (e) => store.setSetting('sound', e.target.checked));

$('set-drift').addEventListener('change', (e) => store.setSetting('trackDrift', e.target.checked));

$('btn-ruler').addEventListener('click', () => {
  const ruler = num($('ruler-mm'), 5, 80);
  const shown = lastOpenReading ?? store.summary().rom.open;
  if (!ruler || !shown) return alert('Do a jaw-open hold first, then enter your ruler measurement.');
  // The reading already includes the current factor, so scale relative to it.
  store.setSetting('openFactor', +((store.settings.openFactor * ruler) / shown).toFixed(3));
  lastOpenReading = ruler;
  renderSettings();
});
$('btn-ruler-reset').addEventListener('click', () => {
  store.setSetting('openFactor', 1);
  renderSettings();
});

$('btn-export').addEventListener('click', () => {
  const blob = new Blob([store.exportJson()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `jaw-tracker-backup-${dayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('file-import').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    store.importJson(await f.text());
    alert('Backup restored.');
    renderSettings();
  } catch (err) {
    alert(`Couldn't import: ${err.message}`);
  }
  e.target.value = '';
});
$('btn-reset').addEventListener('click', () => {
  if (confirm('Erase all progress and settings on this device? This cannot be undone.')) {
    store.reset();
    renderSettings();
  }
});

/* ---------------- Start ---------------- */

show('home');
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// Refresh "today" if the app stays open past midnight.
setInterval(() => currentView === 'home' && renderHome(), 60000);
