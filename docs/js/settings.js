/** Settings defaults and validation. Unknown transport ids (including the removed 'demo') fall back to 'http'. */

export const TRANSPORT_IDS = ['http', 'webusb', 'webserial'];
export const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

export const DEFAULT_SETTINGS = Object.freeze({
  transport: 'http',
  httpHost: '10.32.0.204',
  httpPort: 80,
  httpTimeoutMs: 5000,
  serialBaud: 9600,
  usbShowAll: false,
  pollIntervalMs: 2000,
  retentionDays: 7,
});

const clampInt = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

/** Merge untrusted input over defaults; always returns a complete, valid object. */
export function sanitizeSettings(input = {}) {
  const d = DEFAULT_SETTINGS;
  const src = input && typeof input === 'object' ? input : {};
  let host = typeof src.httpHost === 'string' ? src.httpHost.trim() : d.httpHost;
  // Settings saved by an older build that had a simulator: that build's placeholder host is not a real printer.
  if (src.transport === 'demo' && host === '10.32.6.93') host = d.httpHost;
  return {
    transport: TRANSPORT_IDS.includes(src.transport) ? src.transport : d.transport,
    httpHost: /^[A-Za-z0-9._:\-\[\]]+$/.test(host) ? host : d.httpHost,
    httpPort: clampInt(src.httpPort, 1, 65535, d.httpPort),
    httpTimeoutMs: clampInt(src.httpTimeoutMs, 500, 60000, d.httpTimeoutMs),
    serialBaud: BAUD_RATES.includes(Number(src.serialBaud)) ? Number(src.serialBaud) : d.serialBaud,
    usbShowAll: src.usbShowAll === true,
    pollIntervalMs: clampInt(src.pollIntervalMs, 1000, 60000, d.pollIntervalMs),
    retentionDays: clampInt(src.retentionDays, 1, 30, d.retentionDays),
  };
}
