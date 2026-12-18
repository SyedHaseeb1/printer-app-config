import { h, replaceChildren } from './dom.js';
import { TRANSPORTS, transportAdvisory } from '../transports/index.js';
import { BAUD_RATES } from '../settings.js';

export function mountSettings(root, { controller, storage }) {
  const s0 = controller.getSettings();
  const status = h('p', { class: 'hint', 'aria-live': 'polite' }, '');
  const advisory = h('div', { class: 'alert alert-warning', hidden: true, role: 'alert' });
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
  const httpBox = h('div', { class: 'subpanel', dataset: { for: 'http' } }, field('Host', host), field('Port', port), field('Request timeout (ms)', timeout));
  const serialBox = h('div', { class: 'subpanel', dataset: { for: 'webserial' } }, field('Baud rate', baud, 'Most thermal printers use 9600 or 115200.'));
  const usbBox = h('div', { class: 'subpanel', dataset: { for: 'webusb' } }, h('label', { class: 'check', for: 'usb-all' }, usbAll, 'Show all USB devices in the picker (not only printer-class)'));

  // Demo simulator
  const sim = (label, what, cls = 'btn btn-ghost btn-small') => h('button', { type: 'button', class: cls, onClick: () => {
    if (controller.transport && controller.transport.simulate) {
      controller.transport.simulate(what);
      controller.poller.pollNow();
    }
  } }, label);
  const demoBox = h(
    'div',
    { class: 'subpanel', dataset: { for: 'demo' } },
    h('p', { class: 'hint' }, 'Simulator controls:'),
    h('div', { class: 'row' }, sim('Refill paper', 'refill'), sim('Drain paper to 8%', 'drain'), sim('Inject fault', 'fault'), sim('Clear fault', 'clearFault'), sim('Go offline', 'offline'), sim('Go online', 'online'))
  );
  const boxes = [httpBox, serialBox, usbBox, demoBox];

  const selected = () => radios.find((r) => r.input.checked).t.id;
  function refreshBoxes() {
    const id = selected();
    for (const b of boxes) b.hidden = b.dataset.for !== id;
    const msg = transportAdvisory({ transport: id, httpHost: host.value.trim() });
    advisory.hidden = !msg;
    advisory.textContent = msg || '';
  }
  for (const r of radios) r.input.addEventListener('change', refreshBoxes);
  host.addEventListener('input', refreshBoxes);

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
    h('div', { class: 'card' }, h('h3', { class: 'card-title' }, 'Printer connection'), h('div', { class: 'choices' }, radios.map((r) => r.el)), advisory, httpBox, serialBox, usbBox, demoBox),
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
