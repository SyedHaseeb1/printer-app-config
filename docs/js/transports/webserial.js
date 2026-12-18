/** Web Serial transport (USB-serial / Bluetooth-serial printers). */
import { Transport, TransportError } from './base.js';
import { buildStatusQueryCommand } from '../escpos.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Decode the single GS r 1 reply byte into a paper level. */
export function paperLevelFromStatusByte(byte) {
  if (byte & 0x60) return { paperLevel: 0, errorState: 'Paper out' }; // bits 5-6: paper end
  if (byte & 0x0c) return { paperLevel: 15, errorState: null }; // bits 2-3: near end
  return { paperLevel: 100, errorState: null };
}

export class WebSerialTransport extends Transport {
  constructor(config = {}) {
    super();
    this.id = 'webserial';
    this.label = 'Web Serial';
    this.baudRate = config.baudRate || 9600;
    this.port = null;
    this.writer = null;
    this.reader = null;
    this.rx = [];
    this._readLoop = null;
    this._onSerialDisconnect = (e) => {
      if (this.port && e.target === this.port) this._markDisconnected('Serial port disconnected');
    };
  }

  static unsupportedReason() {
    if (typeof navigator === 'undefined' || !navigator.serial) {
      return 'Web Serial is not available in this browser (use Chrome, Edge or Opera on desktop; Firefox and Safari do not support it) or the page is not in a secure context.';
    }
    return null;
  }

  describe() {
    return `Web Serial @ ${this.baudRate} baud`;
  }

  async connect({ interactive = false } = {}) {
    const why = WebSerialTransport.unsupportedReason();
    if (why) throw new TransportError(why, 'unsupported');
    let port;
    if (!interactive) {
      [port] = await navigator.serial.getPorts();
      if (!port) throw new TransportError('No serial port authorised yet. Click Connect to choose one.', 'no-device');
    } else {
      try {
        port = await navigator.serial.requestPort();
      } catch (err) {
        if (err && err.name === 'NotFoundError') throw new TransportError('No serial port selected.', 'cancelled');
        throw new TransportError(`Serial port request failed: ${err.message}`, 'serial');
      }
    }
    try {
      await port.open({ baudRate: this.baudRate });
    } catch (err) {
      throw new TransportError(`Could not open the serial port at ${this.baudRate} baud: ${err.message}`, 'serial');
    }
    this.port = port;
    this.writer = port.writable.getWriter();
    this.rx = [];
    this._startReadLoop();
    navigator.serial.addEventListener('disconnect', this._onSerialDisconnect);
    this.isConnected = true;
  }

  _startReadLoop() {
    if (!this.port.readable) return;
    this.reader = this.port.readable.getReader();
    this._readLoop = (async () => {
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) for (const b of value) this.rx.push(b);
          if (this.rx.length > 4096) this.rx.splice(0, this.rx.length - 4096);
        }
      } catch {
        /* port closed or lost */
      }
    })();
  }

  async disconnect() {
    if (typeof navigator !== 'undefined' && navigator.serial) {
      navigator.serial.removeEventListener('disconnect', this._onSerialDisconnect);
    }
    this.isConnected = false;
    const { writer, reader, port, _readLoop } = this;
    this.writer = this.reader = this.port = this._readLoop = null;
    try {
      if (reader) await reader.cancel();
    } catch {
      /* ignore */
    }
    if (_readLoop) await _readLoop;
    try {
      if (reader) reader.releaseLock();
      if (writer) {
        await writer.close();
      }
    } catch {
      /* ignore */
    }
    try {
      if (port) await port.close();
    } catch {
      /* ignore */
    }
  }

  async send(bytes) {
    if (!this.isConnected || !this.writer) throw new TransportError('Serial port is not connected', 'not-connected');
    try {
      await this.writer.write(bytes);
    } catch (err) {
      throw new TransportError(`Serial write failed: ${err.message}`, 'serial');
    }
    return { confirmed: true };
  }

  /** Sends GS r 1 and waits briefly for the reply; printers that stay silent are reported as link-up only. */
  async getStatus() {
    if (!this.isConnected || !this.writer) throw new TransportError('Serial port is not connected', 'not-connected');
    this.rx.length = 0;
    try {
      await this.writer.write(buildStatusQueryCommand());
    } catch (err) {
      throw new TransportError(`Serial write failed: ${err.message}`, 'serial');
    }
    const deadline = Date.now() + 400;
    while (this.rx.length === 0 && Date.now() < deadline) await sleep(20);
    if (this.rx.length === 0) {
      return { isOnline: true, temperature: null, paperLevel: null, errorState: null, reportsUnknown: true };
    }
    const { paperLevel, errorState } = paperLevelFromStatusByte(this.rx[0]);
    return { isOnline: true, temperature: null, paperLevel, errorState };
  }
}
