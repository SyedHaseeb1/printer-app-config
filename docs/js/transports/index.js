/** Transport registry: metadata, feature detection and construction. */
import { HttpTransport, mixedContentProblem } from './http.js';
import { WebUsbTransport } from './webusb.js';
import { WebSerialTransport } from './webserial.js';
import { DemoTransport } from './demo.js';

export const TRANSPORTS = [
  { id: 'demo', label: 'Demo simulator', blurb: 'Fake printer in the browser. No hardware needed.', unsupported: () => null },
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

/** Non-blocking advisory for the current settings (e.g. mixed content), or null. */
export function transportAdvisory(settings, pageProtocol = globalThis.location && globalThis.location.protocol) {
  if (settings.transport === 'http') return mixedContentProblem(pageProtocol, settings.httpHost);
  return null;
}

export function createTransport(settings) {
  switch (settings.transport) {
    case 'http':
      return new HttpTransport({ host: settings.httpHost, port: settings.httpPort, timeoutMs: settings.httpTimeoutMs });
    case 'webusb':
      return new WebUsbTransport({ showAll: settings.usbShowAll });
    case 'webserial':
      return new WebSerialTransport({ baudRate: settings.serialBaud });
    case 'demo':
    default:
      return new DemoTransport();
  }
}
