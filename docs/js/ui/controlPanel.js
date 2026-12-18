import { h } from './dom.js';
import { LIMITS } from '../escpos.js';

/** Number input + optional slider kept in sync. Returns { el, input }. */
function numberField(label, { min, max, value, slider = false, hint = '' }) {
  const id = `f-${Math.random().toString(36).slice(2, 8)}`;
  const input = h('input', { id, type: 'number', min, max, step: 1, value, inputmode: 'numeric' });
  const range = slider ? h('input', { type: 'range', min, max, step: 1, value, 'aria-label': `${label} slider` }) : null;
  if (range) {
    range.addEventListener('input', () => (input.value = range.value));
    input.addEventListener('input', () => {
      if (input.value !== '') range.value = input.value;
    });
  }
  const el = h('div', { class: 'field' }, h('label', { for: id }, label), h('div', { class: 'field-row' }, input, range), hint ? h('p', { class: 'hint' }, hint) : null);
  return { el, input };
}

export function mountControlPanel(root, { controller }) {
  const buttons = [];
  const btn = (text, onClick, cls = 'btn btn-primary') => {
    const b = h('button', { type: 'button', class: cls, onClick }, text);
    buttons.push(b);
    return b;
  };
  const section = (title, desc, ...kids) => h('div', { class: 'card' }, h('h3', { class: 'card-title' }, title), desc ? h('p', { class: 'hint' }, desc) : null, ...kids);
  const run = (action, params) => controller.run(action, params);

  const beepDur = numberField('Duration (x10 ms)', { ...LIMITS.beepDuration, value: LIMITS.beepDuration.fallback, slider: true });
  const heatTemp = numberField('Heat temperature (0-255)', { ...LIMITS.heatTemperature, value: LIMITS.heatTemperature.fallback, slider: true, hint: 'Printer-specific units.' });
  const heatSpeed = numberField('Print speed (0-255)', { ...LIMITS.printSpeed, value: LIMITS.printSpeed.fallback, slider: true });
  const speed = numberField('Speed (0-255)', { ...LIMITS.speed, value: LIMITS.speed.fallback, slider: true, hint: '0 is the fastest.' });
  const feed = numberField('Lines (1-255)', { ...LIMITS.feedLines, value: LIMITS.feedLines.fallback });
  const partial = h('input', { type: 'checkbox', id: 'cut-partial' });

  const notice = h('p', { class: 'hint', 'data-role': 'control-hint', hidden: true }, 'Not connected. Press Connect in the header first.');

  replaceChildrenSafe(
    root,
    notice,
    h(
      'div',
      { class: 'grid grid-3' },
      section('Beep', 'ESC B n', beepDur.el, btn('Beep', () => run('beep', { duration: beepDur.input.value }))),
      section('Heat', 'ESC 7 n 0 0 s', heatTemp.el, heatSpeed.el, btn('Apply heat', () => run('heat', { temperature: heatTemp.input.value, printSpeed: heatSpeed.input.value }))),
      section('Speed', 'ESC 4 n', speed.el, btn('Apply speed', () => run('speed', { speed: speed.input.value }))),
      section('Cut', 'GS V m', h('label', { class: 'check', for: 'cut-partial' }, partial, 'Partial cut'), btn('Cut paper', () => run('cut', { partial: partial.checked }))),
      section('Feed', 'ESC d n', feed.el, btn('Feed paper', () => run('feed', { lines: feed.input.value }))),
      section('Actions', 'Test page and reset.', h('div', { class: 'row' }, btn('Test print', () => run('testPrint'), 'btn btn-primary'), btn('Reset printer', () => run('reset'), 'btn btn-danger')))
    )
  );

  function render(s) {
    const blocked = s.connection === 'disconnected' || s.connection === 'connecting';
    for (const b of buttons) b.disabled = blocked;
    notice.hidden = !blocked;
  }
  controller.on('state', render);
  render(controller.getState());
}

function replaceChildrenSafe(root, ...kids) {
  root.replaceChildren(...kids);
}
