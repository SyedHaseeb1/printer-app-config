/**
 * HTTP transport: same protocol as the old backend client.
 *   GET  http://HOST:PORT/status   -> JSON status
 *   POST http://HOST:PORT/raw      -> ESC/POS bytes, application/octet-stream
 *
 * Browsers enforce CORS and mixed-content rules, so:
 *  - if reading the response is blocked by CORS, GET and POST fall back to
 *    `mode: 'no-cors'`. The request still reaches the printer, but the
 *    response is opaque (status unknown; sent bytes cannot be confirmed).
 *  - an https page cannot call an http printer (mixed content), except for
 *    loopback addresses. We detect that up front and explain it.
 */
import { Transport, TransportError } from './base.js';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLoopbackHost(host) {
  const h = String(host).toLowerCase();
  return LOOPBACK.has(h) || h.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(h);
}

/** Explanation string if the page's scheme blocks calling the printer, else null. */
export function mixedContentProblem(pageProtocol, host) {
  if (pageProtocol === 'https:' && !isLoopbackHost(host)) {
    return (
      `This page is served over https, but the printer is at http://${host}. ` +
      'Browsers block that (mixed content). Open this page via http://localhost ' +
      '(for example: python3 -m http.server in the docs folder) or choose the ' +
      'WebUSB / Web Serial / Demo transport instead.'
    );
  }
  return null;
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

  _assertReachableByScheme() {
    const problem = mixedContentProblem(this._pageProtocol(), this.host);
    if (problem) throw new TransportError(problem, 'mixed-content');
  }

  async _request(url, init, kind) {
    const fetchFn = this._fetch();
    const run = async (extra) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        return await fetchFn(url, { ...init, ...extra, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      return { response: await run({}), opaque: false };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new TransportError(`Timed out after ${this.timeoutMs} ms contacting ${this.baseUrl}`, 'timeout');
      }
      // Network failure or CORS block: retry without reading the response.
      try {
        const response = await run({ mode: 'no-cors' });
        return { response, opaque: true };
      } catch (err2) {
        if (err2 && err2.name === 'AbortError') {
          throw new TransportError(`Timed out after ${this.timeoutMs} ms contacting ${this.baseUrl}`, 'timeout');
        }
        throw new TransportError(
          `Could not reach ${this.baseUrl} (${kind}). Check host, port, that the printer is on the same network and that it is reachable from this browser.`,
          'unreachable'
        );
      }
    }
  }

  async connect() {
    this._assertReachableByScheme();
    // HTTP is connectionless: "connected" means configured; the poller verifies reachability.
    this.isConnected = true;
  }

  async disconnect() {
    this.isConnected = false;
  }

  async getStatus() {
    this._assertReachableByScheme();
    const { response, opaque } = await this._request(`${this.baseUrl}/status`, { method: 'GET' }, 'status');
    if (opaque) {
      // Reachable, but CORS hides the body.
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
    this._assertReachableByScheme();
    const { response, opaque } = await this._request(
      `${this.baseUrl}/raw`,
      { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes },
      'send'
    );
    if (opaque) return { confirmed: false, note: 'Sent with no-cors; the printer response cannot be read.' };
    if (!response.ok) throw new TransportError(`HTTP ${response.status}: ${response.statusText}`, 'http');
    return { confirmed: true };
  }
}
