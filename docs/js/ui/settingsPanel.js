import { h, replaceChildren } from './dom.js';
import { TRANSPORTS } from '../transports/index.js';
import { HttpTransport, isMixedContentSetup } from '../transports/http.js';
import { BAUD_RATES } from '../settings.js';

export function mountSettings(root, { controller, storage }) {
  const s0 = controller.getSettings();
  const status = h('p', { class: 'hint', 'aria-live': 'polite' }, '');
  const storageNote = h('p', { class: 'hint' }, storage.persistent ? '' : 'localStorage is unavailable here; data is kept in memory only and will be lost on reload.');

  // Transport choice
  const radios = TRANSPORTS.map((t) => {
    const reason = t.unsupported();
    const input = h('input', { type: 'radio', name: 'transport', value: t.id, id: `tr-${t.id}`, disabled: !!reason, checked: s0.transport === t.id });
    return {
      t,
      input,
      el: h(
        'label',
        { class: `choice${reason ? ' is-disabled' : ''}`, for: `tr-${t.id}` },
        input,
        h('span', {}, h('strong', {}, t.label), h('span', { class: 'hint' }, ` ${t.blurb}`), reason ? h('span', { class: 'unsupported' }, ` Unavailable: ${reason}`) : null)
      ),
    };
  });

  const host = h('input', { type: 'text', id: 'http-host', value: s0.httpHost, autocomplete: 'off', spellcheck: 'false' });
  const port = h('input', { type: 'number', id: 'http-port', min: 1, max: 65535, value: s0.httpPort });
  const timeout = h('input', { type: 'number', id: 'http-timeout', min: 500, max: 60000, step: 100, value: s0.httpTimeoutMs });
  const baud = h('select', { id: 'serial-baud' }, BAUD_RATES.map((b) => h('option', { value: b, selected: b === s0.serialBaud }, String(b))));
  const usbAll = h('input', { type: 'checkbox', id: 'usb-all', checked: s0.usbShowAll });
  const poll = h('input', { type: 'number', id: 'poll-ms', min: 1000, max: 60000, step: 500, value: s0.pollIntervalMs });
  const retention = h('input', { type: 'number', id: 'retention', min: 1, max: 30, value: s0.retentionDays });

  const field = (label, input, hint) => h('div', { class: 'field' }, h('label', { for: input.id }, label), input, hint ? h('p', { class: 'hint' }, hint) : null);
  const target = h('p', { class: 'target' });
  const pageNote = h('p', { class: 'hint' });
  const testResult = h('div', { class: 'test-result', hidden: true, role: 'status', 'aria-live': 'polite' });
  const testBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: runTest }, 'Test connection');
  const httpBox = h(
    'div',
    { class: 'subpanel', dataset: { for: 'http' } },
    field('Host', host),
    field('Port', port),
    field('Request timeout (ms)', timeout),
    target,
    pageNote,
    h('div', { class: 'row' }, testBtn),
    testResult
  );
  const serialBox = h('div', { class: 'subpanel', dataset: { for: 'webserial' } }, field('Baud rate', baud, 'Most thermal printers use 9600 or 115200.'));
  const usbBox = h('div', { class: 'subpanel', dataset: { for: 'webusb' } }, h('label', { class: 'check', for: 'usb-all' }, usbAll, 'Show all USB devices in the picker (not only printer-class)'));

  const boxes = [httpBox, serialBox, usbBox];

  const selected = () => radios.find((r) => r.input.checked).t.id;
  function refreshBoxes() {
    const id = selected();
    for (const b of boxes) b.hidden = b.dataset.for !== id;
    renderTarget();
  }

  const httpConfig = () => ({ host: host.value.trim(), port: Number(port.value) || 80, timeoutMs: Number(timeout.value) || 5000 });

  function renderTarget() {
    const t = new HttpTransport(httpConfig());
    target.textContent = `Target: GET ${t.statusUrl} and POST ${t.rawUrl}`;
    pageNote.textContent = isMixedContentSetup(location.protocol, t.host)
      ? 'This page is on https and the printer is plain http. Whether the browser allows that depends on its settings. Press Test connection to see.'
      : '';
  }

  const TEST_LABEL = {
    reachable: 'Reachable',
    unreadable: 'Reachable, status unreadable (CORS)',
    blocked: 'Blocked or unreachable (mixed content likely)',
    timeout: 'Timeout',
    unreachable: 'Not reachable',
    'http-error': 'Printer answered with an error',
    'bad-response': 'Reachable, status is not JSON',
  };

  async function runTest() {
    testBtn.disabled = true;
    testResult.hidden = false;
    testResult.className = 'test-result';
    testResult.textContent = `Testing GET ${new HttpTransport(httpConfig()).statusUrl} ...`;
    const r = await new HttpTransport(httpConfig()).probe();
    const kind = r.result === 'reachable' ? 'ok' : r.result === 'unreadable' || r.result === 'bad-response' ? 'warn' : 'bad';
    testResult.className = `test-result test-${kind}`;
    replaceChildren(testResult, h('strong', {}, TEST_LABEL[r.result] || r.result), h('p', {}, r.message));
    testBtn.disabled = false;
  }
  for (const r of radios) r.input.addEventListener('change', refreshBoxes);
  for (const el of [host, port, timeout]) el.addEventListener('input', renderTarget);

  const save = h('button', { type: 'button', class: 'btn btn-primary', onClick: async () => {
    await controller.updateSettings({
      transport: selected(),
      httpHost: host.value,
      httpPort: port.value,
      httpTimeoutMs: timeout.value,
      serialBaud: baud.value,
      usbShowAll: usbAll.checked,
      pollIntervalMs: poll.value,
      retentionDays: retention.value,
    });
    status.textContent = `Saved. Using ${controller.transport.describe()}.`;
  } }, 'Save settings');

  const clear = h('button', { type: 'button', class: 'btn btn-danger', onClick: () => {
    if (confirm('Delete all stored print jobs, error log entries and temperature history?')) controller.clearData();
  } }, 'Clear stored data');

  replaceChildren(
    root,
    h('div', { class: 'card' }, h('h3', { class: 'card-title' }, 'Printer connection'), h('div', { class: 'choices' }, radios.map((r) => r.el)), httpBox, serialBox, usbBox),
    h('div', { class: 'card' }, h('h3', { class: 'card-title' }, 'Polling and storage'), field('Polling interval (ms)', poll, 'Minimum 1000. Default 2000.'), field('Keep data for (days)', retention, 'Older jobs, errors and temperature samples are deleted automatically.'), storageNote),
    h('div', { class: 'row' }, save, clear),
    status
  );
  refreshBoxes();

  // Keep the form in sync if settings are changed elsewhere.
  controller.on('settings', (s) => {
    for (const r of radios) r.input.checked = r.t.id === s.transport;
    refreshBoxes();
  });
}
