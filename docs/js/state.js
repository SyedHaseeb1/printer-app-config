/**
 * Printer state: one camelCase shape used everywhere.
 *
 * {
 *   timestamp:        ms since epoch of last update
 *   temperature:      printhead deg C, or null when the transport cannot report it
 *   paperLevel:       0-100 percent, or null when unknown
 *   errorState:       string | null
 *   isOnline:         boolean
 *   printQueueLength: printer-reported pending jobs
 *   connection:       'disconnected' | 'connecting' | 'connected' | 'error'
 *   reportsUnknown:   true when the printer was reachable but its status could not be read
 * }
 */
import { Emitter } from './events.js';

export function createInitialState() {
  return {
    timestamp: Date.now(),
    temperature: null,
    paperLevel: null,
    errorState: null,
    isOnline: false,
    printQueueLength: 0,
    connection: 'disconnected',
    reportsUnknown: false,
  };
}

const pick = (obj, ...keys) => {
  for (const k of keys) if (obj[k] !== undefined) return obj[k];
  return undefined;
};
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * Normalise a raw status payload (camelCase or snake_case from a printer or
 * bridge) into the state shape. A reachable printer defaults to online.
 */
export function normalizeStatus(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const online = pick(r, 'isOnline', 'is_online', 'online');
  const err = pick(r, 'errorState', 'error_state', 'error');
  const queue = num(pick(r, 'printQueueLength', 'print_queue_length', 'queue'));
  const paper = num(pick(r, 'paperLevel', 'paper_level', 'paper'));
  return {
    temperature: num(pick(r, 'temperature', 'temp')),
    paperLevel: paper === null ? null : Math.max(0, Math.min(100, paper)),
    errorState: typeof err === 'string' && err !== '' ? err : null,
    isOnline: typeof online === 'boolean' ? online : true,
    printQueueLength: queue === null ? 0 : Math.max(0, Math.floor(queue)),
    reportsUnknown: r.reportsUnknown === true,
  };
}

/** Current state plus a bounded history; emits 'change' with (state, updates). */
export class StateManager extends Emitter {
  constructor(initial = {}, maxHistory = 100) {
    super();
    this.maxHistory = maxHistory;
    this.current = { ...createInitialState(), ...initial };
    this.history = [{ ...this.current }];
  }

  getState() {
    return { ...this.current };
  }

  getLastState() {
    return this.history.length ? { ...this.history[this.history.length - 1] } : undefined;
  }

  getHistory(limit) {
    const list = limit && limit > 0 ? this.history.slice(-limit) : this.history;
    return list.map((s) => ({ ...s }));
  }

  setState(updates) {
    this.current = { ...this.current, ...updates, timestamp: Date.now() };
    this.history.push({ ...this.current });
    if (this.history.length > this.maxHistory) {
      this.history = this.history.slice(this.history.length - this.maxHistory);
    }
    this.emit('change', this.getState(), updates);
  }

  reset() {
    this.current = createInitialState();
    this.history = [{ ...this.current }];
    this.emit('change', this.getState(), {});
  }
}
