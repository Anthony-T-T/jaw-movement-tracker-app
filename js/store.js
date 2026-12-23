// Progress and settings, saved in the browser's localStorage on this device.
import { EXERCISE_IDS } from './exercises.js';

const KEY = 'jawtracker:v1';

export const DEFAULT_SETTINGS = {
  ipdMm: null, // pupil distance you entered (from a glasses prescription), mm
  autoIpdMm: null, // estimate from iris size, used when ipdMm is not set
  openFactor: 1, // correction from a ruler check of jaw opening
  sensitivity: 1, // multiplies detection thresholds; lower = easier to trigger
  holdSec: 5,
  reps: 10,
  setsPerDay: 3,
  trackDrift: true, // note sideways drift while the jaw opens
  sound: true,
};

export function dayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function emptyDay() {
  const ex = {};
  for (const id of EXERCISE_IDS) ex[id] = { reps: 0 };
  return { ex, rom: { open: [], left: [], right: [] }, drift: [] };
}

export class Store {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.data = { settings: { ...DEFAULT_SETTINGS }, days: {} };
    try {
      const raw = storage?.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.data.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
        this.data.days = parsed.days || {};
      }
    } catch {
      /* start fresh if storage is unavailable or corrupt */
    }
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or blocked; keep working in memory */
    }
  }

  get settings() {
    return this.data.settings;
  }

  setSetting(k, v) {
    this.data.settings[k] = v;
    this.save();
  }

  /** Pupil distance in mm used for converting measurements. */
  get ipdMm() {
    return this.settings.ipdMm || this.settings.autoIpdMm || 63;
  }

  day(key = dayKey()) {
    const d = this.data.days[key];
    if (!d) return emptyDay();
    // Fill in any exercises added after the day was recorded.
    for (const id of EXERCISE_IDS) d.ex[id] ??= { reps: 0 };
    d.rom ??= { open: [], left: [], right: [] };
    d.drift ??= [];
    return d;
  }

  #mutDay(key) {
    this.data.days[key] = this.day(key);
    return this.data.days[key];
  }

  addRep(id, key = dayKey()) {
    this.#mutDay(key).ex[id].reps++;
    this.save();
  }

  /** Record the peak measurement (mm) of one completed hold. */
  addRom(kind, mm, key = dayKey()) {
    if (mm == null || !isFinite(mm)) return;
    this.#mutDay(key).rom[kind].push(Math.round(mm * 10) / 10);
    this.save();
  }

  /** Record how the jaw moved sideways during one completed opening (mm). */
  addDrift({ left, right, end }, key = dayKey()) {
    this.#mutDay(key).drift.push({ left, right, end });
    this.save();
  }

  /** Completed sets of one exercise on a day. */
  setsFor(id, key = dayKey()) {
    return Math.floor(this.day(key).ex[id].reps / this.settings.reps);
  }

  /** Summary used by the calendar and the home screen. */
  summary(key = dayKey()) {
    const d = this.day(key);
    const target = this.settings.setsPerDay;
    const perEx = EXERCISE_IDS.map((id) => ({ id, reps: d.ex[id].reps, sets: this.setsFor(id, key) }));
    const totalReps = perEx.reduce((a, e) => a + e.reps, 0);
    // A full set means every exercise got its reps in. The day's count is the
    // number of full sets, i.e. the exercise with the fewest sets.
    const fullSets = Math.min(...perEx.map((e) => e.sets));
    const level = totalReps === 0 ? 'none' : fullSets >= target ? 'full' : 'partial';
    const max = (a) => (a.length ? Math.max(...a) : null);
    return {
      key,
      perEx,
      totalReps,
      fullSets,
      target,
      level,
      rom: { open: max(d.rom.open), left: max(d.rom.left), right: max(d.rom.right) },
      drift: d.drift,
    };
  }

  /** Days that have any data, oldest first. */
  dayKeys() {
    return Object.keys(this.data.days).sort();
  }

  exportJson() {
    return JSON.stringify(this.data, null, 2);
  }

  importJson(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed.days !== 'object') throw new Error('Not a Jaw Tracker backup file');
    this.data = { settings: { ...DEFAULT_SETTINGS, ...parsed.settings }, days: parsed.days };
    this.save();
  }

  reset() {
    this.data = { settings: { ...DEFAULT_SETTINGS }, days: {} };
    this.save();
  }
}
