/** Transport registry: metadata, feature detection and construction. */
import { HttpTransport } from './http.js';
import { WebUsbTransport } from './webusb.js';
import { WebSerialTransport } from './webserial.js';

export const TRANSPORTS = [
  {
    id: 'http',
    label: 'HTTP (network printer / bridge)',
    blurb: 'GET /status and POST /raw on a printer or bridge reachable from this browser.',
    unsupported: () => null,
  },
  { id: 'webusb', label: 'WebUSB', blurb: 'Direct USB printer (Chrome, Edge, Opera).', unsupported: () => WebUsbTransport.unsupportedReason() },
  {
    id: 'webserial',
    label: 'Web Serial',
    blurb: 'Serial or Bluetooth-serial printer (Chrome, Edge, Opera desktop).',
    unsupported: () => WebSerialTransport.unsupportedReason(),
  },
];

export function transportUnsupportedReason(id) {
  const t = TRANSPORTS.find((x) => x.id === id);
  return t ? t.unsupported() : 'Unknown transport';
}

export function createTransport(settings) {
  switch (settings.transport) {
    case 'webusb':
      return new WebUsbTransport({ showAll: settings.usbShowAll });
    case 'webserial':
      return new WebSerialTransport({ baudRate: settings.serialBaud });
    case 'http':
    default:
      return new HttpTransport({ host: settings.httpHost, port: settings.httpPort, timeoutMs: settings.httpTimeoutMs });
  }
}
