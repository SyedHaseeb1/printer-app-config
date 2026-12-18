import { h, replaceChildren } from './dom.js';

const tempClass = (t) => (t < 50 ? 'is-cool' : t < 70 ? 'is-warm' : 'is-hot');
const paperClass = (p) => (p < 10 ? 'is-critical' : p < 30 ? 'is-low' : 'is-ok');

const CONNECTION_TEXT = {
  connected: 'Connected',
  connecting: 'Connecting...',
  disconnected: 'Disconnected',
  error: 'Connection problem',
};

export function mountStatusCard(root, { controller }) {
  const temp = h('p', { class: 'big' });
  const tempSub = h('p', { class: 'sub' });
  const tempFlag = h('p', { class: 'flag' });
  const paperPct = h('p', { class: 'big' });
  const paperFill = h('div', { class: 'bar-fill' });
  const paperSub = h('p', { class: 'sub' });
  const online = h('p', { class: 'big' });
  const conn = h('p', { class: 'sub' });
  const via = h('p', { class: 'sub' });
  const queue = h('p', { class: 'big' });
  const queueSub = h('p', { class: 'sub' });
  const errorBox = h('div', { class: 'card card-error', hidden: true });

  const card = (title, ...kids) => h('div', { class: 'card' }, h('h3', { class: 'card-title' }, title), ...kids);

  const emptyDetail = h('p', { class: 'hint' });
  const emptyBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: () => document.querySelector('#tab-settings')?.click() }, 'Open Settings');
  const empty = h('div', { class: 'card empty-state', hidden: true }, h('h3', { class: 'card-title' }, 'Not connected - choose a transport in Settings'), emptyDetail, h('div', { class: 'row' }, emptyBtn));
  const grid = h(
    'div',
    { class: 'grid grid-4' },
      card('Printhead temperature', temp, tempSub, tempFlag),
      card('Paper level', paperPct, h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Paper level' }, paperFill), paperSub),
      card('Printer', online, conn, via),
      card('Printer queue', queue, queueSub)
  );
  replaceChildren(root, empty, grid, errorBox);

  function render(s) {
    const idle = s.connection === 'disconnected';
    empty.hidden = !idle;
    grid.hidden = idle;
    if (idle) {
      emptyDetail.textContent = `Selected: ${controller.transport ? controller.transport.describe() : 'none'}. Press Connect in the header to use it, or pick another transport in Settings. Nothing is shown here until a printer answers.`;
    }
    if (s.temperature === null) {
      temp.textContent = 'n/a';
      temp.className = 'big is-unknown';
      tempSub.textContent = 'This transport cannot report temperature';
      tempFlag.textContent = '';
    } else {
      temp.textContent = `${s.temperature.toFixed(1)}\u00b0C`;
      temp.className = `big ${tempClass(s.temperature)}`;
      tempSub.textContent = 'Printhead';
      tempFlag.textContent = s.temperature > 80 ? 'Too hot' : 'Normal';
      tempFlag.className = `flag ${s.temperature > 80 ? 'is-hot' : 'is-ok'}`;
    }
    if (s.paperLevel === null) {
      paperPct.textContent = 'n/a';
      paperPct.className = 'big is-unknown';
      paperFill.style.width = '0%';
      paperFill.className = 'bar-fill';
      paperSub.textContent = 'Unknown for this transport';
    } else {
      paperPct.textContent = `${Math.round(s.paperLevel)}%`;
      paperPct.className = `big ${paperClass(s.paperLevel)}`;
      paperFill.style.width = `${Math.max(0, Math.min(100, s.paperLevel))}%`;
      paperFill.className = `bar-fill ${paperClass(s.paperLevel)}`;
      paperSub.textContent = s.paperLevel < 10 ? 'Replace the roll now' : s.paperLevel < 30 ? 'Running low' : 'OK';
    }
    if (s.isOnline && s.reportsUnknown) {
      // A server answered but CORS hides the reply: not the same as offline.
      online.textContent = 'Reachable';
      online.className = 'big is-unknown';
    } else {
      online.textContent = s.isOnline ? 'Online' : 'Offline';
      online.className = `big ${s.isOnline ? 'is-ok' : 'is-critical'}`;
    }
    conn.textContent = `Connection: ${CONNECTION_TEXT[s.connection] || s.connection}`;
    via.textContent = s.reportsUnknown ? 'Status unreadable (CORS): temperature, paper and errors unknown' : controller.transport ? controller.transport.describe() : '';
    queue.textContent = String(s.printQueueLength);
    queueSub.textContent = `Pending job${s.printQueueLength === 1 ? '' : 's'}`;
    errorBox.hidden = !s.errorState;
    replaceChildren(errorBox, h('h3', { class: 'card-title' }, 'Error state'), h('p', {}, s.errorState || ''));
  }

  controller.on('state', render);
  render(controller.getState());
}
