/** Entry point: wires storage, controller and UI together. */
import { Storage } from './storage.js';
import { PrinterController } from './printer.js';
import { transportAdvisory, transportUnsupportedReason } from './transports/index.js';
import { h, replaceChildren } from './ui/dom.js';
import { mountStatusCard } from './ui/statusCard.js';
import { mountChart } from './ui/chart.js';
import { mountActiveAlerts, mountErrorLog } from './ui/alerts.js';
import { mountControlPanel } from './ui/controlPanel.js';
import { mountHexViewer } from './ui/hexViewer.js';
import { mountQueue } from './ui/queue.js';
import { mountSettings } from './ui/settingsPanel.js';

const $ = (sel) => document.querySelector(sel);
const TABS = ['overview', 'control', 'queue', 'alerts', 'settings'];

async function main() {
  const storage = new Storage();
  const controller = new PrinterController({ storage });
  const ctx = { controller, storage };
  window.printerApp = ctx; // handy for debugging in the console

  mountStatusCard($('#status-card'), ctx);
  mountChart($('#chart'), ctx);
  const alertCount = { n: 0 };
  const badge = $('#alerts-badge');
  const setBadge = (n) => {
    alertCount.n = n;
    badge.textContent = String(n);
    badge.hidden = n === 0;
  };
  mountActiveAlerts($('#overview-alerts'), ctx, { onChange: setBadge });
  mountActiveAlerts($('#alerts-active'), ctx);
  mountErrorLog($('#error-log'), ctx);
  mountControlPanel($('#control-panel'), ctx);
  mountHexViewer($('#hex-viewer'), ctx);
  mountQueue($('#queue'), ctx);
  mountSettings($('#settings'), ctx);

  setupTabs();
  setupHeader(ctx);
  setupToasts(controller);
  setupBanner(controller);

  await controller.init();
}

function setupTabs() {
  const buttons = [...document.querySelectorAll('[role="tab"]')];
  function show(name) {
    if (!TABS.includes(name)) name = 'overview';
    for (const b of buttons) {
      const on = b.dataset.tab === name;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      $(`#panel-${b.dataset.tab}`).hidden = !on;
    }
    if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  }
  for (const b of buttons) b.addEventListener('click', () => show(b.dataset.tab));
  document.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
    const i = buttons.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (next === null) return;
    const target = buttons[(next + buttons.length) % buttons.length];
    show(target.dataset.tab);
    target.focus();
  });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(location.hash.slice(1));
}

function setupHeader({ controller }) {
  const dot = $('#conn-dot');
  const text = $('#conn-text');
  const via = $('#conn-via');
  const btn = $('#connect-btn');
  const LABEL = { connected: 'Connected', connecting: 'Connecting...', disconnected: 'Disconnected', error: 'Problem' };

  function render(s) {
    dot.className = `dot dot-${s.connection}`;
    text.textContent = LABEL[s.connection] || s.connection;
    via.textContent = controller.transport ? controller.transport.describe() : '';
    const connected = s.connection === 'connected' || s.connection === 'error';
    btn.textContent = connected && controller.transport.isConnected ? 'Disconnect' : 'Connect';
    btn.disabled = s.connection === 'connecting';
  }
  btn.addEventListener('click', async () => {
    if (controller.transport.isConnected) await controller.disconnect();
    else await controller.connect({ interactive: true });
  });
  controller.on('state', render);
  controller.on('transport', () => render(controller.getState()));
  render(controller.getState());
}

function setupToasts(controller) {
  const box = $('#toasts');
  controller.on('notice', ({ level, message }) => {
    const t = h('div', { class: `toast toast-${level}`, role: level === 'error' ? 'alert' : 'status' }, message);
    box.append(t);
    setTimeout(() => t.remove(), level === 'error' ? 8000 : 3500);
    while (box.children.length > 4) box.firstChild.remove();
  });
}

function setupBanner(controller) {
  const banner = $('#banner');
  function render() {
    const s = controller.getSettings();
    const unsupported = transportUnsupportedReason(s.transport);
    const advisory = transportAdvisory(s);
    const msgs = [unsupported, advisory].filter(Boolean);
    banner.hidden = msgs.length === 0;
    replaceChildren(banner, msgs.map((m) => h('p', {}, m)));
  }
  controller.on('settings', render);
  controller.on('transport', render);
  render();
}

main().catch((err) => {
  console.error(err);
  const box = document.getElementById('fatal');
  if (box) {
    box.hidden = false;
    box.textContent = `The app failed to start: ${err.message}`;
  }
});
