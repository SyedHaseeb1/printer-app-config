/**
 * PrinterController: the in-browser replacement for the Express + Socket.io
 * backend. Owns the active transport, the poller, the state, the serialised
 * command queue and persistence of jobs / errors / temperature history.
 *
 * Events: 'state' (state), 'jobs', 'errors', 'temps', 'lastSent' (entry),
 *         'settings' (settings), 'notice' ({level, message}), 'transport'.
 */
import { Emitter } from './events.js';
import { prepareCommand, CommandValidationError } from './escpos.js';
import { StateManager, normalizeStatus } from './state.js';
import { Poller } from './poller.js';
import { createTransport as defaultCreateTransport, transportUnsupportedReason } from './transports/index.js';

const TEMP_SAMPLE_MS = 30000;
const MAX_RECOVER = 200;
const TRANSPORT_KEYS = ['transport', 'httpHost', 'httpPort', 'httpTimeoutMs', 'serialBaud', 'usbShowAll'];
export const HIGH_TEMP_C = 85;
export const WARN_TEMP_C = 75;
export const CRITICAL_PAPER = 10;
export const LOW_PAPER = 30;

export class PrinterController extends Emitter {
  constructor({ storage, createTransport = defaultCreateTransport, minPollMs = 1000 }) {
    super();
    this.storage = storage;
    this.createTransport = createTransport;
    this.settings = storage.getSettings();
    this.stateManager = new StateManager();
    this.transport = null;
    this.lastSent = null;
    this.openConditions = new Map(); // key -> { id, message }
    this._chain = Promise.resolve();
    this._lastTempAt = 0;
    this._pruneTimer = null;
    this._unbind = null;
    this.poller = new Poller({
      intervalMs: this.settings.pollIntervalMs,
      minIntervalMs: minPollMs,
      poll: () => this._pollOnce(),
    });
    this.poller.on('status', (r) => this._onStatus(r));
    this.poller.on('error', (e) => this._onPollError(e));
  }

  getState() {
    return this.stateManager.getState();
  }

  getSettings() {
    return { ...this.settings };
  }

  // -- lifecycle -------------------------------------------------------------
  async init() {
    this.storage.prune(this.settings.retentionDays);
    // Jobs left mid-flight by a previous page load can never finish.
    for (const job of this.storage.listJobs(MAX_RECOVER)) {
      if (job.status === 'pending' || job.status === 'printing') {
        this.storage.updateJob(job.id, { status: 'failed', result: 'Interrupted (page was reloaded)' });
      }
    }
    for (const e of this.storage.listOpenErrors()) {
      if (e.key) this.openConditions.set(e.key, { id: e.id, message: e.message });
      else this.storage.resolveError(e.id);
    }
    this._pruneTimer = setInterval(() => {
      this.storage.prune(this.settings.retentionDays);
    }, 10 * 60 * 1000);
    // Defaults are not a configuration: wait for the user (Connect or Save settings) on a first visit.
    await this._setupTransport({ auto: this.storage.hasSavedSettings() });
    this.poller.start();
  }

  destroy() {
    this.poller.stop();
    if (this._pruneTimer) clearInterval(this._pruneTimer);
    if (this._unbind) this._unbind();
    if (this.transport) this.transport.disconnect().catch(() => {});
  }

  // -- transport -------------------------------------------------------------
  /**
   * @param {{auto:boolean}} opts  auto=false leaves the transport idle (disconnected). Used on a first
   *   visit, when nothing has been configured yet, so the app makes no network requests until asked.
   */
  async _setupTransport({ auto = true } = {}) {
    if (this._unbind) this._unbind();
    if (this.transport) await this.transport.disconnect().catch(() => {});
    this.stateManager.setState({
      temperature: null,
      paperLevel: null,
      errorState: null,
      isOnline: false,
      printQueueLength: 0,
      connection: 'disconnected',
      reportsUnknown: false,
    });
    this.transport = this.createTransport(this.settings);
    this._unbind = this.transport.on('disconnected', (reason) => {
      this.stateManager.setState({ connection: 'disconnected', isOnline: false });
      this.emit('notice', { level: 'error', message: `Disconnected: ${reason || 'link lost'}` });
      this.emit('state', this.getState());
    });
    this.emit('transport', this.transport);
    this.emit('state', this.getState());
    const unsupported = transportUnsupportedReason(this.settings.transport);
    if (unsupported) {
      this.stateManager.setState({ connection: 'error', errorState: unsupported });
      this.emit('state', this.getState());
      return;
    }
    if (!auto) return;
    // HTTP needs no gesture; USB/serial reconnect only to already-authorised devices.
    await this.connect({ interactive: false, quiet: true });
  }

  async connect({ interactive = true, quiet = false } = {}) {
    const unsupported = transportUnsupportedReason(this.settings.transport);
    if (unsupported) {
      this.emit('notice', { level: 'error', message: unsupported });
      return false;
    }
    this.stateManager.setState({ connection: 'connecting', errorState: null });
    this.emit('state', this.getState());
    try {
      await this.transport.connect({ interactive });
    } catch (err) {
      const soft = err && (err.code === 'no-device' || err.code === 'cancelled');
      this.stateManager.setState({
        connection: soft ? 'disconnected' : 'error',
        isOnline: false,
        errorState: soft ? null : err.message,
      });
      if (!soft) this._track('conn', true, 'connection', err.message);
      if (!soft || !quiet) this.emit('notice', { level: soft ? 'info' : 'error', message: err.message });
      this.emit('state', this.getState());
      return false;
    }
    this.stateManager.setState({ connection: 'connected' });
    this.emit('state', this.getState());
    this.poller.pollNow();
    return true;
  }

  async disconnect() {
    await this.transport.disconnect();
    this.stateManager.setState({ connection: 'disconnected', isOnline: false, errorState: null });
    this._track('conn', false);
    this.emit('state', this.getState());
  }

  // -- settings --------------------------------------------------------------
  async updateSettings(patch) {
    const before = this.settings;
    const firstSave = !this.storage.hasSavedSettings();
    this.settings = this.storage.saveSettings({ ...before, ...patch });
    this.poller.setInterval(this.settings.pollIntervalMs);
    this.storage.prune(this.settings.retentionDays);
    const transportChanged = TRANSPORT_KEYS.some((k) => before[k] !== this.settings[k]);
    this.emit('settings', this.getSettings());
    if (transportChanged || firstSave) {
      this._track('conn', false);
      await this._setupTransport();
      this.poller.pollNow();
    }
    return this.getSettings();
  }

  // -- polling ---------------------------------------------------------------
  async _pollOnce() {
    const t = this.transport;
    if (!t || !t.isConnected) return null;
    try {
      const raw = await t.getStatus();
      return t === this.transport && t.isConnected ? normalizeStatus(raw) : null;
    } catch (err) {
      // A reply from a transport that has since been replaced or disconnected must not touch the state.
      if (t !== this.transport || !t.isConnected) return null;
      throw err;
    }
  }

  _onStatus(status) {
    if (!status) return; // not connected: nothing to read
    this.stateManager.setState({ ...status, connection: 'connected' });
    this._track('conn', false);
    this._track('printer', !!status.errorState, 'printer', status.errorState || '');
    this._track(
      'temp',
      status.temperature !== null && status.temperature > HIGH_TEMP_C,
      'temperature',
      `Printhead temperature critically high (${status.temperature}\u00b0C)`
    );
    this._track(
      'paper',
      status.paperLevel !== null && status.paperLevel < CRITICAL_PAPER,
      'paper',
      `Paper level critically low (${status.paperLevel}%)`
    );
    const now = Date.now();
    if (status.temperature !== null && now - this._lastTempAt >= TEMP_SAMPLE_MS) {
      this._lastTempAt = now;
      this.storage.addTemperature(status.temperature, now);
      this.emit('temps');
    }
    this.emit('state', this.getState());
  }

  _onPollError(err) {
    this.stateManager.setState({ isOnline: false, errorState: err.message, connection: 'error' });
    this._track('conn', true, 'connection', err.message);
    this.emit('state', this.getState());
  }

  /** Open/resolve a keyed condition in the error log without duplicating entries. */
  _track(key, active, type, message) {
    const open = this.openConditions.get(key);
    let changed = false;
    if (open && (!active || open.message !== message)) {
      this.storage.resolveError(open.id);
      this.openConditions.delete(key);
      changed = true;
    }
    if (active && !this.openConditions.has(key)) {
      const e = this.storage.addError({ type, message, key });
      this.openConditions.set(key, { id: e.id, message });
      changed = true;
    }
    if (changed) this.emit('errors');
  }

  // -- commands --------------------------------------------------------------
  /**
   * Validate, queue and send a command. Resolves to { ok, job?, error? }.
   * Commands are serialised so bytes from two clicks never interleave.
   */
  run(action, params) {
    let prepared;
    try {
      prepared = prepareCommand(action, params);
    } catch (err) {
      const message = err instanceof CommandValidationError ? err.message : String(err);
      this.emit('notice', { level: 'error', message });
      return Promise.resolve({ ok: false, error: message });
    }
    const job = this.storage.addJob({
      action,
      label: prepared.label,
      params: prepared.params,
      status: 'pending',
      pages: action === 'testPrint' ? 1 : 0,
      result: 'Queued',
    });
    this.emit('jobs');
    const result = this._chain.then(() => this._execute(job, prepared));
    this._chain = result.catch(() => {});
    return result;
  }

  async _execute(job, prepared) {
    this.storage.updateJob(job.id, { status: 'printing', result: 'Sending' });
    this.emit('jobs');
    const t0 = performance.now();
    let ok = false;
    let message;
    try {
      if (!this.transport.isConnected) throw new Error('Printer is not connected. Press Connect first.');
      const res = await this.transport.send(prepared.bytes);
      ok = true;
      message = res && res.confirmed === false ? `${prepared.summary} (sent; response not readable: ${res.note || 'no-cors'})` : prepared.summary;
    } catch (err) {
      message = err.message;
      this.storage.addError({ type: 'command', message: `${prepared.label} failed: ${err.message}`, key: null });
      this.emit('errors');
    }
    const durationMs = Math.round(performance.now() - t0);
    const finalJob = this.storage.updateJob(job.id, { status: ok ? 'completed' : 'failed', durationMs, result: message });
    this.lastSent = { jobId: job.id, action: prepared.action, label: prepared.label, bytes: prepared.bytes, timestamp: Date.now(), ok };
    this.emit('lastSent', this.lastSent);
    this.emit('jobs');
    this.emit('notice', { level: ok ? 'success' : 'error', message: ok ? message : `${prepared.label} failed: ${message}` });
    if (ok) this.poller.pollNow();
    return { ok, job: finalJob, error: ok ? undefined : message };
  }

  // -- data ------------------------------------------------------------------
  clearData() {
    this.storage.clearData();
    this.openConditions.clear();
    this.lastSent = null;
    this._lastTempAt = 0;
    this.emit('jobs');
    this.emit('errors');
    this.emit('temps');
    this.emit('lastSent', null);
    this.emit('notice', { level: 'success', message: 'Stored jobs, errors and temperature history cleared.' });
  }
}
