/**
 * Poller: replaces the Socket.io push. Calls `poll()` on an interval, never
 * overlapping, and emits 'status' (result) or 'error' (Error) after each cycle.
 */
import { Emitter } from './events.js';

export class Poller extends Emitter {
  constructor({ poll, intervalMs = 2000, minIntervalMs = 1000 }) {
    super();
    this._poll = poll;
    this.minIntervalMs = minIntervalMs;
    this.intervalMs = Math.max(minIntervalMs, intervalMs);
    this.running = false;
    this._timer = null;
    this._inFlight = null;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.pollNow();
  }

  stop() {
    this.running = false;
    if (this._timer !== null) {
      clearTimeout(this._timer);
      this._timer = null;
    }
  }

  setInterval(ms) {
    this.intervalMs = Math.max(this.minIntervalMs, Number(ms) || this.intervalMs);
    if (this.running && this._inFlight === null) this._schedule();
  }

  /** Run one cycle now (coalesces with an in-flight one). */
  pollNow() {
    if (this._timer !== null) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (this._inFlight) return this._inFlight;
    this._inFlight = this._cycle().finally(() => {
      this._inFlight = null;
      if (this.running) this._schedule();
    });
    return this._inFlight;
  }

  async _cycle() {
    try {
      const result = await this._poll();
      this.emit('status', result);
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    }
  }

  _schedule() {
    if (this._timer !== null) clearTimeout(this._timer);
    this._timer = setTimeout(() => {
      this._timer = null;
      if (this.running) this.pollNow();
    }, this.intervalMs);
  }
}
