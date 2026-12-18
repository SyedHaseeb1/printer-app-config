import { h } from './dom.js';
import { formatHexDump, toHex } from '../escpos.js';
import { fmtTime } from './dom.js';

export function mountHexViewer(root, { controller }) {
  const meta = h('p', { class: 'muted' }, 'Nothing sent yet.');
  const dump = h('pre', { class: 'hex', 'aria-label': 'Hex dump of last sent bytes' });
  const copy = h('button', { class: 'btn btn-small btn-ghost', type: 'button', hidden: true }, 'Copy hex');
  let current = null;
  copy.addEventListener('click', async () => {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(toHex(current.bytes));
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Copy failed';
    }
    setTimeout(() => (copy.textContent = 'Copy hex'), 1500);
  });

  root.append(h('div', { class: 'row space' }, h('h3', { class: 'section-title' }, 'Last sent bytes'), copy), meta, dump);

  function render(entry) {
    current = entry;
    copy.hidden = !entry;
    if (!entry) {
      meta.textContent = 'Nothing sent yet.';
      dump.textContent = '';
      return;
    }
    meta.textContent = `${entry.label} - ${entry.bytes.length} byte${entry.bytes.length === 1 ? '' : 's'} - ${fmtTime(entry.timestamp)} - ${entry.ok ? 'sent' : 'FAILED'}`;
    dump.textContent = formatHexDump(entry.bytes);
  }
  controller.on('lastSent', render);
  render(controller.lastSent);
}
