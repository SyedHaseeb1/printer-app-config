import { h, replaceChildren, fmtTime, fmtDuration } from './dom.js';

const STATUS_LABEL = { pending: 'Pending', printing: 'Printing', completed: 'Completed', failed: 'Failed' };
const STATUS_CLASS = { pending: 'badge-warn', printing: 'badge-info', completed: 'badge-ok', failed: 'badge-critical' };

export function mountQueue(root, { controller, storage }) {
  const counts = { pending: h('p', { class: 'big' }), printing: h('p', { class: 'big' }), completed: h('p', { class: 'big' }), failed: h('p', { class: 'big' }) };
  const body = h('tbody');
  const empty = h('p', { class: 'muted', hidden: true }, 'No jobs yet. Use the Control tab to send a command.');
  const card = (key, title) => h('div', { class: 'card' }, h('h3', { class: 'card-title' }, title), counts[key]);

  root.append(
    h('div', { class: 'grid grid-4' }, card('pending', 'Pending'), card('printing', 'Printing'), card('completed', 'Completed'), card('failed', 'Failed')),
    h('h3', { class: 'section-title' }, 'Job history'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ['Job', 'Command', 'Status', 'Time', 'Duration', 'Pages', 'Result'].map((t) => h('th', {}, t)))), body)),
    empty
  );

  function render() {
    const jobs = storage.listJobs(200);
    const tally = { pending: 0, printing: 0, completed: 0, failed: 0 };
    for (const j of jobs) if (j.status in tally) tally[j.status] += 1;
    for (const k of Object.keys(tally)) counts[k].textContent = String(tally[k]);
    empty.hidden = jobs.length > 0;
    replaceChildren(
      body,
      jobs.map((j) =>
        h(
          'tr',
          {},
          h('td', {}, `#${j.id}`),
          h('td', {}, j.label || j.action),
          h('td', {}, h('span', { class: `badge ${STATUS_CLASS[j.status] || ''}` }, STATUS_LABEL[j.status] || j.status)),
          h('td', {}, fmtTime(j.timestamp)),
          h('td', {}, fmtDuration(j.durationMs)),
          h('td', {}, j.pages || '-'),
          h('td', {}, j.result || '')
        )
      )
    );
  }
  controller.on('jobs', render);
  render();
}
