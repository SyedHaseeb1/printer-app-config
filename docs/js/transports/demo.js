/**
 * Demo / simulator transport: a fake printer with a drifting printhead
 * temperature and a paper roll that is used up by feeds and prints. Needs no
 * hardware, so the whole UI is usable on GitHub Pages.
 */
import { Transport, TransportError } from './base.js';
import { describeBytes, ESC, GS, LF } from '../escpos.js';

const AMBIENT = 32;

export class DemoTransport extends Transport {
  /** @param {{random?:()=>number, now?:()=>number}} env  injectable for tests */
  constructor(env = {}) {
    super();
    this.id = 'demo';
    this.label = 'Demo';
    this.random = env.random || Math.random;
    this.now = env.now || Date.now;
    this.temperature = AMBIENT + 2;
    this.targetTemp = AMBIENT + 2;
    this.paperLevel = 100;
    this.heatSetting = 210;
    this.speedSetting = 50;
    this.fault = null; // string | null
    this.offline = false;
    this.queue = 0;
    this.log = []; // { timestamp, description, size }
    this._lastTick = this.now();
  }

  describe() {
    return 'Demo simulator';
  }

  async connect() {
    this.isConnected = true;
    this._lastTick = this.now();
  }

  async disconnect() {
    this.isConnected = false;
  }

  /** Simulator-only controls: 'refill', 'fault', 'clearFault', 'offline', 'online'. */
  simulate(what) {
    if (what === 'refill') this.paperLevel = 100;
    else if (what === 'fault') this.fault = 'Printhead overheated (simulated)';
    else if (what === 'clearFault') this.fault = null;
    else if (what === 'offline') this.offline = true;
    else if (what === 'online') this.offline = false;
    else if (what === 'drain') this.paperLevel = 8;
  }

  async send(bytes) {
    if (!this.isConnected) throw new TransportError('Demo printer is not connected', 'not-connected');
    if (this.offline) throw new TransportError('Demo printer is offline (simulated)', 'offline');
    if (this.paperLevel <= 0 && bytes.length > 0 && bytes[0] === ESC && bytes[1] === 0x64) {
      throw new TransportError('Demo printer is out of paper', 'paper-out');
    }
    this._applyEffects(bytes);
    this.log.push({ timestamp: this.now(), description: describeBytes(bytes), size: bytes.length });
    if (this.log.length > 50) this.log.shift();
    return { confirmed: true };
  }

  _applyEffects(b) {
    if (b[0] === ESC && b[1] === 0x37) this.heatSetting = b[2];
    else if (b[0] === ESC && b[1] === 0x34) this.speedSetting = b[2];
    else if (b[0] === ESC && b[1] === 0x64) {
      this._usePaper(b[2] * 0.05);
      this.targetTemp = Math.min(95, this.targetTemp + 4);
    } else if (b[0] === GS && b[1] === 0x56) this._usePaper(0.05);
    else if (b[0] === ESC && b[1] === 0x40) {
      this.heatSetting = 210;
      this.speedSetting = 50;
    } else if (b.length > 0 && b.every((x) => x === LF || (x >= 0x20 && x < 0x7f))) {
      // Text: a test page. Heat scales with the heat setting.
      this._usePaper(0.4);
      this.targetTemp = Math.min(95, this.targetTemp + 10 + (this.heatSetting / 255) * 15);
    }
    this.queue = Math.min(5, this.queue + 1);
  }

  _usePaper(pct) {
    this.paperLevel = Math.max(0, this.paperLevel - pct);
  }

  _tick() {
    const now = this.now();
    const dt = Math.min(10, Math.max(0, (now - this._lastTick) / 1000));
    this._lastTick = now;
    // Temperature relaxes toward the target, the target relaxes toward ambient.
    this.temperature += (this.targetTemp - this.temperature) * Math.min(1, dt * 0.6);
    this.targetTemp += (AMBIENT + 2 - this.targetTemp) * Math.min(1, dt * 0.05);
    this.temperature += (this.random() - 0.5) * 0.8; // sensor noise / drift
    this.temperature = Math.max(AMBIENT - 4, Math.min(100, this.temperature));
    this.paperLevel = Math.max(0, this.paperLevel - dt * 0.002); // idle drift
    if (this.queue > 0 && this.random() < 0.6) this.queue -= 1;
  }

  async getStatus() {
    if (!this.isConnected) throw new TransportError('Demo printer is not connected', 'not-connected');
    this._tick();
    if (this.offline) throw new TransportError('Demo printer is offline (simulated)', 'offline');
    let errorState = this.fault;
    if (!errorState && this.paperLevel <= 0) errorState = 'Paper out';
    return {
      temperature: Math.round(this.temperature * 10) / 10,
      paperLevel: Math.round(this.paperLevel),
      isOnline: true,
      errorState,
      printQueueLength: this.queue,
    };
  }
}
