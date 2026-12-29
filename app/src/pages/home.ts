// Home page (#/): "Same stolen money. Two shops." One press runs both shops on
// Stellar testnet. Every number shown is read back from the chain.
import type { Config, ShopsRun } from '../api';
import { recordedShops, shopsPress, shopsState } from '../api';
import type { Route } from '../router';
import { badge, callout, card, detailsBox, errorText, fmtDate, fmtDollars, h, mount, setBusy, txAnchor } from '../ui';

const RUN_KEY = 'knock.v1.shopsRun';
const POLL_MS = 1200;

const whole = (units: string): string => fmtDollars(units).replace(/\.00$/, '');
const secondsBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / 1000);

function remember(id: string | null): void {
  try {
    if (id) sessionStorage.setItem(RUN_KEY, id);
    else sessionStorage.removeItem(RUN_KEY);
  } catch {
    // Without storage, a reload simply starts from the beginning.
  }
}

/** One buyer's money: where it sits and whether it still moves. */
function moneyRow(buyer: number, state: 'free' | 'frozen' | 'waiting', where: string): HTMLElement {
  const text = { free: 'can move', frozen: 'frozen', waiting: 'paid' }[state];
  return h(
    'li',
    { class: `money money-${state}` },
    h('span', null, h('strong', null, `Buyer ${buyer}`), buyer === 3 ? ' (stolen money)' : ''),
    h('span', { class: 'money-where' }, where),
    badge(state === 'frozen' ? 'red' : state === 'free' ? 'green' : 'gray', text),
  );
}

function shopCard(title: string, subtitle: string, testid: string, rows: HTMLElement[], verdict: HTMLElement): HTMLElement {
  return h('article', { class: 'shop', 'data-testid': testid }, h('h2', null, title), h('p', { class: 'hint' }, subtitle), h('ul', { class: 'money-list' }, rows), verdict);
}

function verdict(kind: 'bad' | 'good' | 'idle', amount: string, total: string, text: string): HTMLElement {
  return h('div', { class: `verdict verdict-${kind}` }, h('span', { class: 'verdict-label' }, 'Can still spend'), h('strong', null, `${amount} of ${total}`), h('p', null, text));
}

function shops(run: ShopsRun | null): HTMLElement {
  const r = run?.result;
  if (!r) {
    const waiting = (where: string) => [1, 2, 3].map((n) => moneyRow(n, 'waiting', where));
    return h(
      'div',
      { class: 'shops' },
      shopCard('Ordinary shop', 'One account for everybody', 'shop-ordinary', waiting('the same account'), verdict('idle', '?', '1500', 'Press the button to find out.')),
      shopCard('KNOCK shop', 'One pocket for each buyer', 'shop-knock', waiting('its own pocket'), verdict('idle', '?', '1500', 'Press the button to find out.')),
    );
  }
  const total = whole(r.total);
  return h(
    'div',
    { class: 'shops' },
    shopCard(
      'Ordinary shop',
      'One account for everybody',
      'shop-ordinary',
      [1, 2, 3].map((n) => moneyRow(n, r.ordinary.canSpend === '0' ? 'frozen' : 'free', 'the same account')),
      verdict('bad', whole(r.ordinary.canSpend), total, 'It could not pay its supplier. All its money sits where the stolen money landed.'),
    ),
    shopCard(
      'KNOCK shop',
      'One pocket for each buyer',
      'shop-knock',
      r.knock.pockets.map((p, i) => moneyRow(i + 1, p.frozen ? 'frozen' : 'free', 'its own pocket')),
      verdict('good', whole(r.knock.canSpend), total, `It paid its supplier ${whole(r.knock.paidSupplier)}. One pocket stopped, and it has a dated note.`),
    ),
  );
}

function evidence(cfg: Config, run: ShopsRun): HTMLElement {
  const r = run.result!;
  const line = (label: string, hash: string, note = '') => h('li', null, `${label}: `, txAnchor(cfg, hash), note ? h('span', { class: 'muted' }, ` ${note}`) : null);
  const stopped = r.knock.pockets[2];
  return h(
    'div',
    { class: 'stack' },
    detailsBox(
      'See it on Stellar',
      h('h3', null, 'Ordinary shop'),
      h(
        'ul',
        { class: 'plain-list' },
        line('Three buyers paid one account', r.ordinary.paidIn),
        line('The coin’s company froze that account', r.ordinary.freezeTx),
        line('The shop tried to pay its supplier', r.ordinary.payTx, 'failed on Stellar'),
      ),
      h('h3', null, 'KNOCK shop'),
      h(
        'ul',
        { class: 'plain-list' },
        line('The coin’s company froze pocket 3', r.knock.freezeTx),
        r.knock.pockets.map((p, i) => line(`Pocket ${i + 1} tried to pay the supplier`, p.payTx, p.frozen ? 'failed on Stellar' : 'paid')),
      ),
    ),
    detailsBox('See what happened to the frozen pocket', h('ol', null, (stopped.steps || []).map((s) => h('li', null, s))), h('p', null, h('a', { href: stopped.proof, class: 'btn btn-small', 'data-testid': 'frozen-proof' }, 'Open its dated note'))),
  );
}

export async function renderHome(root: HTMLElement, _route: Route, cfg: Config): Promise<void> {
  let run: ShopsRun | null = null;
  let recorded: ShopsRun | null = null;
  let err: string | null = null;
  let starting = false;
  let left = false;
  window.addEventListener('hashchange', () => (left = true), { once: true });

  const working = (): boolean => Boolean(run && run.stage !== 'done' && run.stage !== 'failed');

  async function useRecorded(why: string): Promise<void> {
    err = why;
    recorded = await recordedShops().catch(() => null);
  }

  async function follow(): Promise<void> {
    while (working() && !left) {
      paint();
      await new Promise((r) => setTimeout(r, POLL_MS));
      try {
        run = await shopsState(run!.id);
      } catch (e) {
        run = null;
        remember(null);
        await useRecorded(errorText(e));
      }
    }
    if (left) return;
    if (run?.stage === 'failed') await useRecorded(run.error || 'This run stopped.');
    paint();
  }

  async function press(): Promise<void> {
    // Clear the last result at once, so a slow answer never looks like a new one.
    err = null;
    recorded = null;
    run = null;
    starting = true;
    paint();
    try {
      run = await shopsPress();
      remember(run.id);
    } catch (e) {
      run = null;
      await useRecorded(errorText(e));
    }
    starting = false;
    await follow();
  }

  function progress(): HTMLElement | null {
    if (!working()) return null;
    const last = run!.progress.length - 1;
    return callout(
      'blue',
      run!.stage === 'preparing' ? 'Preparing two new shops' : 'Running on Stellar testnet',
      h('ol', { class: 'progress', 'aria-live': 'polite' }, run!.progress.map((p, i) => h('li', { class: i < last ? 'is-done' : 'is-now' }, p))),
      run!.stage === 'preparing' ? h('p', { class: 'hint' }, 'No prepared pair was ready, so this takes about a minute.') : null,
    );
  }

  function paint(): void {
    const shown = run?.stage === 'done' ? run : recorded;
    const button = h(
      'button',
      { type: 'button', class: 'btn btn-primary btn-big btn-hero', 'data-testid': 'send-stolen', onclick: () => void press() },
      shown && !recorded ? 'Send stolen money to two new shops' : 'Send stolen money to both',
    );
    if (starting || working()) setBusy(button, true, 'Working…');
    mount(
      root,
      h(
        'section',
        { class: 'hero' },
        h(
          'div',
          { class: 'hero-copy' },
          h('p', { class: 'eyebrow' }, 'A wallet with a door'),
          h('h1', null, 'Same stolen money. Two shops.'),
          h('p', { class: 'lead' }, 'Three buyers pay each shop. One buyer’s money turns out to be stolen, and the coin’s company freezes the address that holds it. Who can still pay their supplier?'),
          button,
          h('p', { class: 'hint' }, 'One press. No wallet, nothing to type. Test money only.'),
        ),
      ),
      progress(),
      err ? callout('amber', 'The live run could not finish', h('p', null, err)) : null,
      recorded
        ? callout('amber', `Recorded earlier, on ${fmtDate(Date.parse(recorded.finishedAt!) / 1000)}`, h('p', null, 'This is a real earlier run on Stellar testnet, not the one you just pressed.'))
        : null,
      shops(shown),
      shown ? evidence(cfg, shown) : null,
      run?.stage === 'done'
        ? h('p', { class: 'hint', 'data-testid': 'run-time' }, `Your press took ${secondsBetween(run.pressedAt!, run.finishedAt!)} seconds. The six payments into the shops were made before it, at ${fmtDate(Date.parse(run.preparedAt!) / 1000)}, by test accounts used only for this run.`)
        : null,
      callout(
        'blue',
        'What this does and does not show',
        h('p', null, 'We play the coin’s company here, with our own test coin. Real coin companies can freeze an address too.'),
        h('p', null, 'A company or a court could still choose to freeze every pocket of one owner. KNOCK cannot stop a freeze. It keeps one bad payment from stopping all the others.'),
      ),
      card(
        'How the door works',
        h(
          'ol',
          { class: 'plain-steps' },
          h('li', null, h('strong', null, 'Money knocks and waits. '), 'It is not yours until you say yes.'),
          h('li', null, h('strong', null, 'You check, then accept or refuse. '), 'Refused money can only go back to its sender.'),
          h('li', null, h('strong', null, 'Accepted money gets its own pocket. '), 'It has its own address and a note dated by Stellar.'),
        ),
        h(
          'div',
          { class: 'row gap wrap' },
          h('a', { href: '#/new', class: 'btn btn-primary' }, 'Make a deal'),
          h('a', { href: '#/judge', class: 'btn' }, 'Try to break it'),
          h('a', { href: cfg.fakePocket.buyerPath, class: 'btn btn-ghost' }, 'Open a fake link'),
        ),
      ),
    );
  }

  let earlier: string | null = null;
  try {
    earlier = sessionStorage.getItem(RUN_KEY);
  } catch {
    // no storage
  }
  if (earlier) run = await shopsState(earlier).catch(() => null);
  if (run?.stage === 'failed') run = null;
  await follow();
}
