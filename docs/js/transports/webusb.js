/** WebUSB transport: claims a printer-class interface with a bulk OUT endpoint. */
import { Transport, TransportError } from './base.js';

const CHUNK = 16384;

function findPrinterInterface(device) {
  const config = device.configuration;
  if (!config) return null;
  let fallback = null;
  for (const iface of config.interfaces) {
    for (const alt of iface.alternates) {
      const out = alt.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
      if (!out) continue;
      const found = { interfaceNumber: iface.interfaceNumber, alternate: alt.alternateSetting, endpointNumber: out.endpointNumber };
      if (alt.interfaceClass === 0x07) return found;
      fallback = fallback || found;
    }
  }
  return fallback;
}

export class WebUsbTransport extends Transport {
  constructor(config = {}) {
    super();
    this.id = 'webusb';
    this.label = 'WebUSB';
    this.showAll = !!config.showAll;
    this.device = null;
    this.target = null;
    this._onUsbDisconnect = (e) => {
      if (this.device && e.device === this.device) this._markDisconnected('USB device unplugged');
    };
  }

  static unsupportedReason() {
    if (typeof navigator === 'undefined' || !navigator.usb) {
      return 'WebUSB is not available in this browser (use Chrome, Edge or Opera on desktop/Android; Firefox and Safari do not support it) or the page is not in a secure context.';
    }
    return null;
  }

  describe() {
    if (!this.device) return 'WebUSB';
    const name = this.device.productName || 'USB printer';
    return `WebUSB ${name}`;
  }

  async connect({ interactive = false } = {}) {
    const why = WebUsbTransport.unsupportedReason();
    if (why) throw new TransportError(why, 'unsupported');
    let device = null;
    if (!interactive) {
      const granted = await navigator.usb.getDevices();
      device = granted[0] || null;
      if (!device) throw new TransportError('No USB printer authorised yet. Click Connect to choose one.', 'no-device');
    } else {
      const options = this.showAll ? { filters: [] } : { filters: [{ classCode: 0x07 }] };
      try {
        device = await navigator.usb.requestDevice(options);
      } catch (err) {
        if (err && err.name === 'NotFoundError') throw new TransportError('No USB device selected.', 'cancelled');
        throw new TransportError(`USB device request failed: ${err.message}`, 'usb');
      }
    }
    try {
      if (!device.opened) await device.open();
      if (device.configuration === null) await device.selectConfiguration(1);
      const target = findPrinterInterface(device);
      if (!target) throw new TransportError('This USB device has no interface with a bulk OUT endpoint.', 'no-endpoint');
      await device.claimInterface(target.interfaceNumber);
      if (target.alternate) await device.selectAlternateInterface(target.interfaceNumber, target.alternate);
      this.device = device;
      this.target = target;
    } catch (err) {
      try {
        if (device.opened) await device.close();
      } catch {
        /* ignore */
      }
      if (err instanceof TransportError) throw err;
      throw new TransportError(
        `Could not claim the USB printer: ${err.message}. On Linux you may need a udev rule; on Windows the device needs a WinUSB driver (e.g. via Zadig); another program may be holding it.`,
        'usb'
      );
    }
    navigator.usb.addEventListener('disconnect', this._onUsbDisconnect);
    this.isConnected = true;
  }

  async disconnect() {
    const device = this.device;
    if (typeof navigator !== 'undefined' && navigator.usb) {
      navigator.usb.removeEventListener('disconnect', this._onUsbDisconnect);
    }
    this.isConnected = false;
    this.device = null;
    if (!device) return;
    try {
      if (this.target) await device.releaseInterface(this.target.interfaceNumber);
    } catch {
      /* ignore */
    }
    try {
      await device.close();
    } catch {
      /* ignore */
    }
  }

  async send(bytes) {
    if (!this.isConnected || !this.device) throw new TransportError('USB printer is not connected', 'not-connected');
    try {
      for (let off = 0; off < bytes.length; off += CHUNK) {
        const result = await this.device.transferOut(this.target.endpointNumber, bytes.subarray(off, off + CHUNK));
        if (result.status !== 'ok') throw new Error(`transfer status ${result.status}`);
      }
    } catch (err) {
      throw new TransportError(`USB write failed: ${err.message}`, 'usb');
    }
    return { confirmed: true };
  }

  /** ESC/POS over USB cannot be queried reliably, so report link state only. */
  async getStatus() {
    if (!this.isConnected || !this.device || !this.device.opened) {
      throw new TransportError('USB printer is not connected', 'not-connected');
    }
    return { isOnline: true, temperature: null, paperLevel: null, errorState: null, reportsUnknown: true };
  }
}
