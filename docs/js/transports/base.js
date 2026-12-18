/**
 * Transport interface. Every implementation provides:
 *
 *   async connect({ interactive })  open the link (interactive=true may show a
 *                                   browser device picker and needs a user gesture)
 *   async send(bytes)               write a Uint8Array to the printer
 *   async getStatus()               resolve to a raw status object (see state.js
 *                                   normalizeStatus) or throw
 *   async disconnect()
 *
 * plus `id`, `label`, `isConnected`, `describe()` and an 'disconnected' event.
 */
import { Emitter } from '../events.js';

export class TransportError extends Error {
  constructor(message, code = 'transport') {
    super(message);
    this.name = 'TransportError';
    this.code = code;
  }
}

export class Transport extends Emitter {
  constructor() {
    super();
    this.id = 'base';
    this.label = 'Base';
    this.isConnected = false;
  }

  /** Why this transport cannot be used here, or null when it can. */
  static unsupportedReason() {
    return null;
  }

  describe() {
    return this.label;
  }

  async connect() {
    throw new TransportError('connect() not implemented');
  }
  async send() {
    throw new TransportError('send() not implemented');
  }
  async getStatus() {
    throw new TransportError('getStatus() not implemented');
  }
  async disconnect() {
    this.isConnected = false;
  }

  _markDisconnected(reason) {
    if (!this.isConnected) return;
    this.isConnected = false;
    this.emit('disconnected', reason);
  }
}

export function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new TransportError(message, 'timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
