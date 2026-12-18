/** Settings defaults and validation. */

export const TRANSPORT_IDS = ['demo', 'http', 'webusb', 'webserial'];
export const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

export const DEFAULT_SETTINGS = Object.freeze({
  transport: 'demo',
  httpHost: '10.32.6.93',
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
  const host = typeof src.httpHost === 'string' ? src.httpHost.trim() : d.httpHost;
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
