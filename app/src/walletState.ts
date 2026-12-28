// Shared Freighter connection state for the browser session + a small wallet
// panel (connect, balances, test XLM, test dollar trustline and mint).
import type { Config } from './api';
import { getBalance } from './api';
import { connectFreighter, freighterFound, forgetFreighterAddress, fundWithXlm, getTestDollars, rememberedFreighterAddress } from './wallet';
import { callout, fmtDollars, h, setBusy } from './ui';

let current: string | null = rememberedFreighterAddress() || null;
const listeners = new Set<(addr: string | null) => void>();

export function connectedWallet(): string | null {
  return current;
}

function setCurrent(addr: string | null): void {
  current = addr;
  if (addr) {
    try {
      sessionStorage.setItem('knock.v1.freighterAddress', JSON.stringify(addr));
    } catch {
      // ignore
    }
  } else {
    forgetFreighterAddress();
  }
  for (const fn of listeners) fn(addr);
}

export function onWalletChange(fn: (addr: string | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Says so before anyone tries, when this browser cannot run Freighter. */
function missingFreighter(): HTMLElement {
  const box = h('div', { 'data-testid': 'freighter-missing' });
  if (!current) {
    void freighterFound().then((found) => {
      if (found) return;
      box.replaceChildren(
        callout(
          'amber',
          'Freighter was not found in this browser',
          h('p', null, 'Using your own wallet needs a computer browser with the Freighter extension. On a phone, use a test account, or open this link on a computer.'),
        ),
      );
    });
  }
  return box;
}

/**
 * Freighter connect/disconnect button. Never asks for a secret: Freighter
 * keeps the key and only returns signed transactions.
 */
export function walletBar(): HTMLElement {
  const wrap = h('div', { class: 'wallet-bar' });
  const msg = h('div', { class: 'status-line', role: 'status' });

  function paint(): void {
    wrap.replaceChildren();
    msg.textContent = '';
    if (current) {
      wrap.append(
        h('span', { class: 'badge badge-blue' }, 'Freighter connected'),
        h('code', { class: 'wrap' }, current),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-small btn-ghost',
            onclick: () => {
              setCurrent(null);
              paint();
            },
          },
          'Disconnect',
        ),
      );
    } else {
      const btn = h('button', { type: 'button', class: 'btn btn-small' }, 'Connect Freighter wallet');
      btn.addEventListener('click', async () => {
        setBusy(btn, true, 'Check Freighter…');
        msg.className = 'status-line status-gray';
        msg.textContent = 'Approve the connection in Freighter (Testnet).';
        try {
          const addr = await connectFreighter();
          setCurrent(addr);
          paint();
        } catch (e: any) {
          msg.className = 'status-line status-red';
          msg.textContent = e?.message || 'Could not connect Freighter. Is the extension installed and unlocked?';
          setBusy(btn, false);
        }
      });
      wrap.append(btn);
    }
  }
  paint();
  return h('div', null, wrap, msg, missingFreighter());
}

/**
 * Wallet panel for the buyer page: connect, read balances, get test XLM,
 * add the test-dollar trustline, get 1,000 test dollars.
 */
export function buyerWalletPanel(cfg: Config, onChange?: (addr: string | null) => void): HTMLElement {
  const wrap = h('div', { class: 'wallet-panel' });
  const msg = h('div', { class: 'status-line', role: 'status' });

  async function paintBalances(): Promise<void> {
    const box = wrap.querySelector('.wallet-balances');
    if (!box) return;
    box.replaceChildren();
    const addr = current;
    if (!addr) return;
    try {
      const b = await getBalance(addr);
      box.append(
        h(
          'div',
          { class: 'kv-inline' },
          h('span', null, 'Test XLM: ', h('strong', null, b.funded ? trim(b.xlm) : '0')),
          h('span', null, 'Test dollars: ', h('strong', null, b.hasTrustline ? fmtDollars(b.testDollars) : '0')),
        ),
      );
      const row = h('div', { class: 'row gap wrap' });
      if (!b.funded) {
        const fundBtn = h('button', { type: 'button', class: 'btn btn-small' }, 'Get test XLM (Friendbot)');
        fundBtn.addEventListener('click', async () => {
          setBusy(fundBtn, true, 'Asking Friendbot…');
          msg.className = 'status-line status-gray';
          msg.textContent = '';
          try {
            const r = await fundWithXlm(addr);
            msg.className = 'status-line status-green';
            msg.textContent = r.newlyFunded ? 'Friendbot sent test XLM. Next: get test dollars.' : 'This account already has test XLM.';
          } catch (e: any) {
            msg.className = 'status-line status-red';
            msg.textContent = e?.message || 'Friendbot did not answer';
          }
          await paintBalances();
        });
        row.append(fundBtn);
      } else {
        const dollarBtn = h(
          'button',
          { type: 'button', class: 'btn btn-small btn-primary' },
          b.hasTrustline ? 'Get 1,000 more test dollars' : 'Add trustline + get 1,000 test dollars',
        );
        dollarBtn.addEventListener('click', async () => {
          setBusy(dollarBtn, true, b.hasTrustline ? 'Minting test dollars…' : 'Approve trustline in Freighter…');
          msg.className = 'status-line status-gray';
          msg.textContent = b.hasTrustline ? '' : 'Freighter will ask you to sign the trustline transaction.';
          try {
            const r = await getTestDollars(addr, cfg);
            if (r.ok) {
              msg.className = 'status-line status-green';
              msg.textContent = '1,000 test dollars added to your wallet.';
            } else {
              msg.className = 'status-line status-red';
              msg.textContent = r.error?.message || 'Could not get test dollars';
            }
          } catch (e: any) {
            msg.className = 'status-line status-red';
            msg.textContent = e?.message || 'Could not get test dollars';
          }
          await paintBalances();
        });
        row.append(dollarBtn);
      }
      box.append(row);
    } catch (e: any) {
      box.append(h('p', { class: 'hint' }, `Could not read balances: ${e?.message || 'unknown error'}`));
    }
  }

  function paint(): void {
    wrap.replaceChildren();
    const top = h('div', { class: 'row gap wrap between' });
    if (current) {
      top.append(
        h('div', { class: 'row gap wrap' }, h('span', { class: 'badge badge-blue' }, 'Freighter connected'), h('code', { class: 'wrap' }, current)),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-small btn-ghost',
            onclick: () => {
              setCurrent(null);
              onChange?.(null);
              paint();
            },
          },
          'Disconnect',
        ),
      );
    } else {
      const btn = h('button', { type: 'button', class: 'btn btn-small' }, 'Connect Freighter wallet');
      btn.addEventListener('click', async () => {
        setBusy(btn, true, 'Check Freighter…');
        msg.className = 'status-line status-gray';
        msg.textContent = 'Approve the connection in Freighter (Testnet).';
        try {
          const addr = await connectFreighter();
          setCurrent(addr);
          onChange?.(addr);
          paint();
        } catch (e: any) {
          msg.className = 'status-line status-red';
          msg.textContent = e?.message || 'Could not connect Freighter. Is the extension installed and unlocked?';
          setBusy(btn, false);
        }
      });
      top.append(btn);
    }
    wrap.append(top, msg, missingFreighter(), h('div', { class: 'wallet-balances' }));
    void paintBalances();
  }

  paint();
  return wrap;
}

function trim(xlm: string): string {
  const n = Number(xlm);
  if (!Number.isFinite(n)) return xlm;
  return n.toFixed(2).replace(/\.00$/, '');
}

/** Small labelled note used on pages that show test accounts. */
export function testAccountNote(cfg: Config, text: string): HTMLElement {
  return callout(
    'blue',
    'Test accounts',
    h('p', null, text),
    h('p', { class: 'hint' }, cfg.demoAccountsNote),
  );
}
