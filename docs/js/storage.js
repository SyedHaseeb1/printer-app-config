/**
 * Persistence (replaces SQLite): localStorage-backed stores for settings,
 * print jobs, error log and temperature history, with age-based retention.
 * Falls back to memory when localStorage is unavailable (e.g. blocked).
 */
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings.js';

const PREFIX = 'tpc.';
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_JOBS = 1000;
export const MAX_ERRORS = 500;
export const MAX_TEMPS = 25000; // 7 days at one sample / 30 s is 20160

class MemoryBackend {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

function defaultBackend() {
  try {
    const ls = globalThis.localStorage;
    if (ls) {
      ls.setItem(PREFIX + 'probe', '1');
      ls.removeItem(PREFIX + 'probe');
      return { backend: ls, persistent: true };
    }
  } catch {
    /* fall through */
  }
  return { backend: new MemoryBackend(), persistent: false };
}

export class Storage {
  constructor(backend) {
    if (backend) {
      this.backend = backend;
      this.persistent = true;
    } else {
      const d = defaultBackend();
      this.backend = d.backend;
      this.persistent = d.persistent;
    }
    this.cache = {};
  }

  _read(key, fallback) {
    if (key in this.cache) return this.cache[key];
    let value = fallback;
    try {
      const text = this.backend.getItem(PREFIX + key);
      if (text !== null) value = JSON.parse(text);
    } catch {
      value = fallback;
    }
    this.cache[key] = value;
    return value;
  }

  _write(key, value) {
    this.cache[key] = value;
    const text = JSON.stringify(value);
    try {
      this.backend.setItem(PREFIX + key, text);
    } catch {
      // Quota exceeded: drop the oldest half of list data and retry once.
      if (Array.isArray(value) && value.length > 10) {
        value.splice(0, Math.floor(value.length / 2));
        try {
          this.backend.setItem(PREFIX + key, JSON.stringify(value));
        } catch {
          /* give up; data stays in memory for this session */
        }
      }
    }
  }

  _nextId() {
    const id = Number(this._read('seq', 0)) + 1;
    this._write('seq', id);
    return id;
  }

  // -- settings -------------------------------------------------------------
  getSettings() {
    return sanitizeSettings(this._read('settings', DEFAULT_SETTINGS));
  }

  /** True once the user has saved settings in this browser (as opposed to running on defaults). */
  hasSavedSettings() {
    if (this.cache.__saved === true) return true;
    try {
      return this.backend.getItem(PREFIX + 'settings') !== null;
    } catch {
      return false;
    }
  }

  saveSettings(settings) {
    const clean = sanitizeSettings(settings);
    this._write('settings', clean);
    this.cache.__saved = true; // also true for the in-memory fallback backend
    return clean;
  }

  // -- print jobs -----------------------------------------------------------
  addJob(job) {
    const jobs = this._read('jobs', []);
    const entry = { id: this._nextId(), timestamp: Date.now(), status: 'pending', durationMs: 0, pages: 0, ...job };
    jobs.push(entry);
    if (jobs.length > MAX_JOBS) jobs.splice(0, jobs.length - MAX_JOBS);
    this._write('jobs', jobs);
    return { ...entry };
  }

  updateJob(id, patch) {
    const jobs = this._read('jobs', []);
    const job = jobs.find((j) => j.id === id);
    if (!job) return null;
    Object.assign(job, patch);
    this._write('jobs', jobs);
    return { ...job };
  }

  /** Newest first. */
  listJobs(limit = 100) {
    return this._read('jobs', []).slice(-limit).reverse().map((j) => ({ ...j }));
  }

  // -- error log ------------------------------------------------------------
  addError({ type, message, key = null, code = null }) {
    const errors = this._read('errors', []);
    const entry = { id: this._nextId(), timestamp: Date.now(), type, message, key, code, resolvedAt: null };
    errors.push(entry);
    if (errors.length > MAX_ERRORS) errors.splice(0, errors.length - MAX_ERRORS);
    this._write('errors', errors);
    return { ...entry };
  }

  resolveError(id) {
    const errors = this._read('errors', []);
    const e = errors.find((x) => x.id === id);
    if (!e || e.resolvedAt) return null;
    e.resolvedAt = Date.now();
    this._write('errors', errors);
    return { ...e };
  }

  /** Newest first. */
  listErrors(limit = 100) {
    return this._read('errors', []).slice(-limit).reverse().map((e) => ({ ...e }));
  }

  listOpenErrors() {
    return this._read('errors', []).filter((e) => !e.resolvedAt).map((e) => ({ ...e }));
  }

  // -- temperature history --------------------------------------------------
  /** Stored compactly as [timestampMs, temperature]. */
  addTemperature(temperature, timestamp = Date.now()) {
    const temps = this._read('temps', []);
    temps.push([timestamp, temperature]);
    if (temps.length > MAX_TEMPS) temps.splice(0, temps.length - MAX_TEMPS);
    this._write('temps', temps);
  }

  /** Oldest first: [{ timestamp, temperature }]. */
  listTemperatures(hours = 24, now = Date.now()) {
    const since = now - hours * 3600 * 1000;
    return this._read('temps', [])
      .filter(([ts]) => ts >= since)
      .map(([timestamp, temperature]) => ({ timestamp, temperature }));
  }

  // -- maintenance ----------------------------------------------------------
  /** Delete data older than `retentionDays`. Returns number removed. */
  prune(retentionDays = DEFAULT_SETTINGS.retentionDays, now = Date.now()) {
    const cutoff = now - retentionDays * DAY_MS;
    let removed = 0;
    for (const [key, tsOf] of [
      ['jobs', (x) => x.timestamp],
      ['errors', (x) => x.timestamp],
      ['temps', (x) => x[0]],
    ]) {
      const list = this._read(key, []);
      const kept = list.filter((x) => tsOf(x) >= cutoff);
      if (kept.length !== list.length) {
        removed += list.length - kept.length;
        this._write(key, kept);
      }
    }
    return removed;
  }

  /** Remove jobs, errors and temperature history (settings are kept). */
  clearData() {
    for (const key of ['jobs', 'errors', 'temps']) this._write(key, []);
  }

  /** Remove everything including settings. */
  clearAll() {
    this.clearData();
    delete this.cache.__saved;
    for (const key of ['settings', 'seq']) {
      delete this.cache[key];
      try {
        this.backend.removeItem(PREFIX + key);
      } catch {
        /* ignore */
      }
    }
  }
}
