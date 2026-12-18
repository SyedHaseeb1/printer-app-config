import { h, replaceChildren, fmtTime } from './dom.js';
import { HIGH_TEMP_C, WARN_TEMP_C, CRITICAL_PAPER, LOW_PAPER } from '../printer.js';

/** Alerts derived from the live state (same rules as the old Alerts component). */
export function computeAlerts(s) {
  const a = [];
  // Not connected (nothing selected yet, or the user disconnected) is not an outage; only report offline once we tried.
  if (!s.isOnline && s.connection !== 'disconnected' && s.connection !== 'connecting') {
    a.push({ id: 'offline', level: 'critical', title: 'Printer offline', message: 'The printer is not responding. Check connection and power.' });
  }
  if (s.temperature !== null) {
    if (s.temperature > HIGH_TEMP_C) {
      a.push({ id: 'high-temp', level: 'critical', title: 'High temperature', message: `Printhead temperature is critically high (${s.temperature.toFixed(1)}\u00b0C). Allow cooling before resuming.` });
    } else if (s.temperature > WARN_TEMP_C) {
      a.push({ id: 'warn-temp', level: 'warning', title: 'Temperature rising', message: `Printhead temperature is elevated (${s.temperature.toFixed(1)}\u00b0C). Monitor closely.` });
    }
  }
  if (s.paperLevel !== null) {
    if (s.paperLevel < CRITICAL_PAPER) {
      a.push({ id: 'critical-paper', level: 'critical', title: 'Critical paper level', message: `Paper level is critically low (${Math.round(s.paperLevel)}%). Replace the roll immediately.` });
    } else if (s.paperLevel < LOW_PAPER) {
      a.push({ id: 'low-paper', level: 'warning', title: 'Low paper level', message: `Paper level is low (${Math.round(s.paperLevel)}%). Have a replacement ready.` });
    }
  }
  if (s.errorState && s.isOnline) {
    a.push({ id: 'error-state', level: 'critical', title: 'Printer error', message: s.errorState });
  }
  if (s.printQueueLength > 50) {
    a.push({ id: 'queue-backlog', level: 'warning', title: 'Queue backlog', message: `${s.printQueueLength} jobs waiting. Processing may be slow.` });
  }
  return a;
}

/** Dismissible list of active alerts. `onChange` fires with the visible count. */
export function mountActiveAlerts(root, { controller }, { onChange } = {}) {
  const dismissed = new Set();

  function render(s) {
    const alerts = computeAlerts(s).filter((x) => !dismissed.has(x.id));
    if (alerts.length === 0) {
      replaceChildren(root, h('div', { class: 'alert alert-ok' }, h('strong', {}, 'All clear'), h('span', {}, ' No active alerts.')));
    } else {
      replaceChildren(
        root,
        alerts.map((al) =>
          h(
            'div',
            { class: `alert alert-${al.level}`, role: 'alert' },
            h('div', {}, h('strong', {}, al.title), h('p', {}, al.message)),
            h('button', { class: 'btn btn-small btn-ghost', type: 'button', onClick: () => { dismissed.add(al.id); render(controller.getState()); } }, 'Dismiss')
          )
        )
      );
    }
    if (onChange) onChange(alerts.length);
  }

  // A cleared condition becomes dismissible again if it comes back.
  controller.on('state', (s) => {
    const live = new Set(computeAlerts(s).map((x) => x.id));
    for (const id of [...dismissed]) if (!live.has(id)) dismissed.delete(id);
    render(s);
  });
  render(controller.getState());
}

export function mountErrorLog(root, { controller, storage }) {
  const body = h('tbody');
  const empty = h('p', { class: 'muted', hidden: true }, 'No errors recorded.');
  root.append(
    h('h3', { class: 'section-title' }, 'Error log'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ['Time', 'Type', 'Message', 'Status'].map((t) => h('th', {}, t)))), body)),
    empty
  );

  function render() {
    const list = storage.listErrors(100);
    empty.hidden = list.length > 0;
    replaceChildren(
      body,
      list.map((e) =>
        h(
          'tr',
          {},
          h('td', {}, fmtTime(e.timestamp)),
          h('td', {}, h('span', { class: 'badge' }, e.type)),
          h('td', {}, e.message),
          h('td', {}, e.key ? (e.resolvedAt ? `Resolved ${fmtTime(e.resolvedAt)}` : h('span', { class: 'badge badge-critical' }, 'Active')) : 'Event')
        )
      )
    );
  }
  controller.on('errors', render);
  render();
}
