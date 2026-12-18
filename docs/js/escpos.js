/**
 * ESC/POS command builders.
 *
 * Faithful port of backend/src/printer/commands.ts: same bytes, same defaults.
 * Builders return Uint8Array. `prepareCommand()` adds strict parameter
 * validation on top (0 is a valid value; only undefined/null/'' mean "use the
 * default"), which the old `parseInt(x || default)` handlers got wrong.
 */

export const ESC = 0x1b;
export const GS = 0x1d;
export const LF = 0x0a;

/** ESC B n - buzzer. `duration` in 10 ms units. */
export function buildBeepCommand(duration = 100) {
  return Uint8Array.of(ESC, 0x42, duration & 0xff);
}

/** ESC 7 n 0 0 s - heat setting. */
export function buildHeatCommand(temperature = 210, printSpeed = 50) {
  return Uint8Array.of(ESC, 0x37, temperature & 0xff, 0x00, 0x00, printSpeed & 0xff);
}

/** ESC 4 n - print speed (0 is fastest). */
export function buildSpeedCommand(speed = 50) {
  return Uint8Array.of(ESC, 0x34, speed & 0xff);
}

/** GS V m - cut (0 = full, 1 = partial). */
export function buildCutCommand(partial = false) {
  return Uint8Array.of(GS, 0x56, partial ? 0x01 : 0x00);
}

/** ESC d n - print and feed n lines (clamped to 1-255). */
export function buildFeedCommand(lines = 1) {
  const n = Math.max(1, Math.min(255, Math.floor(lines)));
  return Uint8Array.of(ESC, 0x64, n & 0xff);
}

/** Test text followed by four line feeds. */
export function buildTestPrintCommand() {
  const text = new TextEncoder().encode('THERMAL PRINTER TEST\n\n');
  const out = new Uint8Array(text.length + 4);
  out.set(text, 0);
  out.set([LF, LF, LF, LF], text.length);
  return out;
}

/** ESC @ - initialise printer. */
export function buildResetCommand() {
  return Uint8Array.of(ESC, 0x40);
}

/** GS r 1 - request paper sensor status. */
export function buildStatusQueryCommand() {
  return Uint8Array.of(GS, 0x72, 0x01);
}

// ---------------------------------------------------------------------------
// Validation + command registry
// ---------------------------------------------------------------------------

export class CommandValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CommandValidationError';
  }
}

const isBlank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** Parse an integer in [min, max]. Blank -> fallback. 0 is a real value. */
export function parseIntInRange(value, { name, fallback, min, max }) {
  if (isBlank(value)) return fallback;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw new CommandValidationError(`${name} must be a whole number`);
  }
  if (n < min || n > max) {
    throw new CommandValidationError(`${name} must be between ${min} and ${max}`);
  }
  return n;
}

export function parseBool(value, { name, fallback }) {
  if (isBlank(value)) return fallback;
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  throw new CommandValidationError(`${name} must be true or false`);
}

/** Parameter limits and defaults, shared by the UI and the validator. */
export const LIMITS = {
  beepDuration: { min: 0, max: 255, fallback: 100 },
  heatTemperature: { min: 0, max: 255, fallback: 210 },
  printSpeed: { min: 0, max: 255, fallback: 50 },
  speed: { min: 0, max: 255, fallback: 50 },
  feedLines: { min: 1, max: 255, fallback: 1 },
};

export const COMMANDS = {
  beep: {
    label: 'Beep',
    prepare(p = {}) {
      const duration = parseIntInRange(p.duration, { name: 'Beep duration', ...LIMITS.beepDuration });
      return {
        params: { duration },
        bytes: buildBeepCommand(duration),
        summary: `Beep executed (duration ${duration})`,
      };
    },
  },
  heat: {
    label: 'Heat',
    prepare(p = {}) {
      const temperature = parseIntInRange(p.temperature, { name: 'Heat temperature', ...LIMITS.heatTemperature });
      const printSpeed = parseIntInRange(p.printSpeed, { name: 'Print speed', ...LIMITS.printSpeed });
      return {
        params: { temperature, printSpeed },
        bytes: buildHeatCommand(temperature, printSpeed),
        summary: `Heat set to ${temperature}, print speed ${printSpeed}`,
      };
    },
  },
  speed: {
    label: 'Speed',
    prepare(p = {}) {
      const speed = parseIntInRange(p.speed, { name: 'Speed', ...LIMITS.speed });
      return { params: { speed }, bytes: buildSpeedCommand(speed), summary: `Speed set to ${speed}` };
    },
  },
  cut: {
    label: 'Cut',
    prepare(p = {}) {
      const partial = parseBool(p.partial, { name: 'Partial cut', fallback: false });
      return {
        params: { partial },
        bytes: buildCutCommand(partial),
        summary: `${partial ? 'Partial' : 'Full'} cut executed`,
      };
    },
  },
  feed: {
    label: 'Feed',
    prepare(p = {}) {
      const lines = parseIntInRange(p.lines, { name: 'Feed lines', ...LIMITS.feedLines });
      return { params: { lines }, bytes: buildFeedCommand(lines), summary: `Fed ${lines} line${lines === 1 ? '' : 's'}` };
    },
  },
  reset: {
    label: 'Reset',
    prepare() {
      return { params: {}, bytes: buildResetCommand(), summary: 'Printer reset' };
    },
  },
  testPrint: {
    label: 'Test print',
    prepare() {
      return { params: {}, bytes: buildTestPrintCommand(), summary: 'Test page printed' };
    },
  },
};

/** Validate params and build bytes. Throws CommandValidationError. */
export function prepareCommand(action, params) {
  const def = Object.prototype.hasOwnProperty.call(COMMANDS, action) ? COMMANDS[action] : null;
  if (!def) throw new CommandValidationError(`Unknown command "${action}"`);
  return { action, label: def.label, ...def.prepare(params || {}) };
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

/** "1b 64 03" */
export function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}

/** xxd-style dump: offset, 16 hex bytes, printable ASCII. */
export function formatHexDump(bytes) {
  const lines = [];
  for (let off = 0; off < bytes.length; off += 16) {
    const chunk = bytes.subarray(off, off + 16);
    const hex = Array.from(chunk, (b) => b.toString(16).padStart(2, '0')).join(' ');
    const ascii = Array.from(chunk, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${off.toString(16).padStart(8, '0')}  ${hex.padEnd(47, ' ')}  |${ascii}|`);
  }
  return lines.join('\n');
}

/** Human description of a byte sequence (used by the demo printer). */
export function describeBytes(bytes) {
  const b = bytes;
  if (b.length === 3 && b[0] === ESC && b[1] === 0x42) return `Beep (duration ${b[2]})`;
  if (b.length === 6 && b[0] === ESC && b[1] === 0x37) return `Heat ${b[2]}, speed ${b[5]}`;
  if (b.length === 3 && b[0] === ESC && b[1] === 0x34) return `Speed ${b[2]}`;
  if (b.length === 3 && b[0] === GS && b[1] === 0x56) return b[2] === 1 ? 'Partial cut' : 'Full cut';
  if (b.length === 3 && b[0] === ESC && b[1] === 0x64) return `Feed ${b[2]} line${b[2] === 1 ? '' : 's'}`;
  if (b.length === 2 && b[0] === ESC && b[1] === 0x40) return 'Reset';
  if (b.length === 3 && b[0] === GS && b[1] === 0x72) return 'Status query';
  if (b.length > 0 && b.every((x) => x === LF || (x >= 0x20 && x < 0x7f))) return 'Text';
  return `${b.length} raw bytes`;
}
