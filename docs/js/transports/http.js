/**
 * HTTP transport: same protocol as the old backend client.
 *   GET  http://HOST:PORT/status   -> JSON status
 *   POST http://HOST:PORT/raw      -> ESC/POS bytes
 *
 * Browser rules that shape this file:
 *  - The request is ALWAYS attempted. We never refuse up front, because the
 *    user may have allowed "Insecure content" for this site (or be on
 *    http://localhost), in which case an https page can call an http printer.
 *  - If reading the response fails (typically CORS), GET and POST are retried
 *    with `mode: 'no-cors'`. The request still reaches the printer, but the
 *    response is opaque: status is unreadable and sent bytes are unconfirmed.
 *    In no-cors mode only CORS-safelisted headers may be set; the browser
 *    silently drops `Content-Type: application/octet-stream`, so the no-cors
 *    POST carries the raw bytes with no Content-Type header at all.
 *  - Only when BOTH attempts fail with a network error, the page is https and
 *    the target is plain http (non-loopback), we report the likely cause
 *    (mixed content). The browser gives scripts no way to tell that apart from
 *    a printer that is simply off, so the message says so.
 *  - The first POST attempt uses application/octet-stream, which forces a CORS
 *    preflight. If the preflight is refused the POST is never sent, so the
 *    no-cors retry cannot print twice in that case. (If the preflight passes
 *    but the response is still unreadable, the retry could repeat the POST.)
 */
import { Transport, TransportError } from './base.js';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLoopbackHost(host) {
  const h = String(host).toLowerCase();
  return LOOPBACK.has(h) || h.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(h);
}

/** True when this page (https) calling this http target is subject to mixed-content blocking. */
export function isMixedContentSetup(pageProtocol, host) {
  return pageProtocol === 'https:' && !isLoopbackHost(host);
}

/** Explanation shown only after a request to an http device from an https page has actually failed. */
export function mixedContentMessage(host, port = 80) {
  const target = port === 80 ? `http://${host}` : `http://${host}:${port}`;
  return (
    `Could not reach ${target} from this https page. Browsers block https pages from calling http devices ` +
    '(mixed content). The browser does not say why a request failed, so this may also mean the printer is off ' +
    'or the address is wrong. If the printer is on, try these in order:\n' +
    `(a) Chrome or Edge: click the padlock (or tune) icon in the address bar, open Site settings, set "Insecure content" to Allow for this site, then reload. This lets the page call ${target}. Chrome may also ask for "local network" permission: allow it.\n` +
    '(b) Run the app from http://localhost: run `python3 -m http.server 8000` inside docs/, then open http://localhost:8000.\n' +
    '(c) Use the WebUSB or Web Serial transport.'
  );
}

export class HttpTransport extends Transport {
  /**
   * @param {{host:string, port:number, timeoutMs?:number}} config
   * @param {{fetch?:Function, location?:{protocol:string}}} env  injectable for tests
   */
  constructor(config, env = {}) {
    super();
    this.id = 'http';
    this.label = 'HTTP';
    this.host = config.host;
    this.port = config.port;
    this.timeoutMs = config.timeoutMs || 5000;
    this.env = env;
  }

  get baseUrl() {
    return `http://${this.host}:${this.port}`;
  }

  get statusUrl() {
    return `${this.baseUrl}/status`;
  }

  get rawUrl() {
    return `${this.baseUrl}/raw`;
  }

  _fetch() {
    return this.env.fetch || globalThis.fetch.bind(globalThis);
  }

  _pageProtocol() {
    const loc = this.env.location || globalThis.location;
    return loc && loc.protocol ? loc.protocol : 'http:';
  }

  describe() {
    return `HTTP ${this.host}:${this.port}`;
  }

  _timeoutError() {
    return new TransportError(`Timed out after ${this.timeoutMs} ms contacting ${this.baseUrl}`, 'timeout');
  }

  /**
   * Fetch `url`. Tries a normal CORS request first, then `no-cors`.
   * Resolves { response, opaque } or throws a TransportError coded
   * 'timeout' | 'mixed-content' | 'unreachable'.
   */
  async _request(url, init, noCorsInit = init) {
    const fetchFn = this._fetch();
    const run = async (extra) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        return await fetchFn(url, { ...extra, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      return { response: await run(init), opaque: false };
    } catch (err) {
      if (err && err.name === 'AbortError') throw this._timeoutError();
      // Network failure or CORS block: retry without needing to read the response.
      try {
        return { response: await run({ ...noCorsInit, mode: 'no-cors' }), opaque: true };
      } catch (err2) {
        if (err2 && err2.name === 'AbortError') throw this._timeoutError();
        if (isMixedContentSetup(this._pageProtocol(), this.host)) {
          throw new TransportError(mixedContentMessage(this.host, this.port), 'mixed-content');
        }
        throw new TransportError(
          `Could not reach ${this.baseUrl}. Check the host and port, that the printer is on and on the same network as this computer.`,
          'unreachable'
        );
      }
    }
  }

  async connect() {
    // HTTP is connectionless: "connected" means configured; the poller verifies reachability.
    this.isConnected = true;
  }

  async disconnect() {
    this.isConnected = false;
  }

  _statusInit() {
    return { method: 'GET', cache: 'no-store' };
  }

  async getStatus() {
    const { response, opaque } = await this._request(this.statusUrl, this._statusInit());
    if (opaque) {
      // A server answered, but CORS hides the body: reachable, status unreadable.
      return { isOnline: true, temperature: null, paperLevel: null, errorState: null, reportsUnknown: true };
    }
    if (!response.ok) throw new TransportError(`HTTP ${response.status}: ${response.statusText}`, 'http');
    try {
      return await response.json();
    } catch {
      throw new TransportError('Printer returned a status that is not valid JSON', 'bad-response');
    }
  }

  async send(bytes) {
    const { response, opaque } = await this._request(
      this.rawUrl,
      { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes },
      { method: 'POST', body: bytes } // no-cors: the browser would drop the Content-Type anyway
    );
    if (opaque) {
      return { confirmed: false, note: 'no-cors: the printer response is unreadable, and no Content-Type header was sent' };
    }
    if (!response.ok) throw new TransportError(`HTTP ${response.status}: ${response.statusText}`, 'http');
    return { confirmed: true };
  }

  /**
   * One GET /status for the Settings "Test connection" button. Never sends print data.
   * Resolves { result, url, message, body? } where result is one of:
   *   reachable    status read and parsed
   *   unreadable   a server answered but CORS hides the response
   *   blocked      network failure on an https page calling plain http (mixed content likely)
   *   timeout      no answer within the timeout
   *   unreachable  network failure (refused, no route, host down)
   *   http-error   the printer answered with a non-2xx status
   *   bad-response answered 2xx but the body is not JSON
   */
  async probe() {
    const url = this.statusUrl;
    try {
      const { response, opaque } = await this._request(url, this._statusInit());
      if (opaque) {
        return {
          result: 'unreadable',
          url,
          message: 'A server answered, but CORS stops this page reading the reply (any HTTP status looks the same here). Commands will still be sent; printer status and send confirmation are unavailable. Enable CORS on the printer or bridge to read status.',
        };
      }
      if (!response.ok) return { result: 'http-error', url, message: `The printer answered HTTP ${response.status} ${response.statusText}. Check that /status exists.` };
      let body;
      try {
        body = await response.json();
      } catch {
        return { result: 'bad-response', url, message: 'The printer answered, but /status is not valid JSON.' };
      }
      return { result: 'reachable', url, body, message: `Status read: ${JSON.stringify(body)}` };
    } catch (err) {
      const map = { timeout: 'timeout', 'mixed-content': 'blocked', unreachable: 'unreachable' };
      return { result: map[err && err.code] || 'unreachable', url, message: err && err.message ? err.message : String(err) };
    }
  }
}
