// Shown when the test list is older than one hour. The contract refuses to
// accept or spend on an old list, so the pages let a test keeper confirm it.
import { confirmTestList } from './api';
import { errorText, h, setBusy, statusLine } from './ui';

export function refreshListButton(onConfirmed: () => Promise<void>): HTMLElement {
  const status = statusLine();
  const btn = h('button', { type: 'button', class: 'btn', 'data-testid': 'refresh-list' }, 'Confirm the list as test keeper');
  btn.addEventListener('click', async () => {
    setBusy(btn, true, 'Confirming the list…');
    try {
      await confirmTestList();
      await onConfirmed();
    } catch (e) {
      status.set(errorText(e), 'red');
    } finally {
      setBusy(btn, false);
    }
  });
  return h(
    'div',
    { class: 'stack-sm' },
    h('div', { class: 'row gap wrap' }, btn),
    status.el,
    h('p', { class: 'hint' }, 'Demo only: the KNOCK server signs as test keeper 1. This refreshes the time on the made-up list; it does not add or remove any warning.'),
  );
}
