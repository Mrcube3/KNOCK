// Spend page (#/spend or #/spend/<pocket>): choose one accepted pocket and
// pay someone from it. Refused while the buyer is flagged or the list is old.
import type { ActionResult, Config, Look, PocketRead, PocketStatus } from '../api';
import { getPocket, getPockets, testAction } from '../api';
import { doorLink, spendLink, type Route } from '../router';
import { findSavedDeal } from '../saved';
import {
  callout,
  card,
  errorText,
  fmtAmount,
  fmtDate,
  fmtDollars,
  h,
  kv,
  listIsFresh,
  listSummaryCard,
  mount,
  noteCard,
  parseDollars,
  resultView,
  setBusy,
  short,
  stateBadge,
} from '../ui';
import { connectedWallet, onWalletChange, testAccountNote, walletBar } from '../walletState';
import { walletAction } from '../wallet';

const POCKET_RE = /^C[A-Z2-7]{55}$/;
const ADDRESS_RE = /^[GC][A-Z2-7]{55}$/;

interface Candidate {
  pocket: string;
  status: PocketStatus;
  look: Look | null;
}

function maxSpendable(st: PocketStatus): bigint {
  const left = BigInt(st.left);
  const real = BigInt(st.real);
  return left < real ? left : real;
}

export async function renderSpend(root: HTMLElement, route: Route, cfg: Config): Promise<void> {
  const directPocket = route.parts[1] || null;
  if (directPocket && !POCKET_RE.test(directPocket)) {
    mount(
      root,
      callout(
        'red',
        'This spend link has no valid pocket address',
        h('p', null, 'A spend link looks like #/spend/<pocket address>.'),
        h('p', null, h('a', { href: '#/spend', class: 'btn btn-primary' }, 'Choose a pocket')),
      ),
    );
    return;
  }

  let mode: 'test' | 'wallet' = connectedWallet() ? 'wallet' : 'test';
  let candidates: Candidate[] = [];
  let selected: string | null = directPocket;
  let selectedRead: PocketRead | null = null;
  let loadErr: string | null = null;
  let loading = true;
  let last: { result: ActionResult; okText: string } | null = null;
  let recipient = cfg.testAccounts.merchant.publicKey;
  let clearAmount = false;

  let recipientInput: HTMLInputElement | null = null;
  let amountInput: HTMLInputElement | null = null;
  let formError: HTMLElement | null = null;

  function ownerAddress(): string | null {
    return mode === 'test' ? cfg.testAccounts.owner.publicKey : connectedWallet();
  }

  async function readPocket(pocket: string): Promise<PocketRead> {
    let r = await getPocket(pocket);
    if (r.status.buyer) r = await getPocket(pocket, r.status.buyer);
    return r;
  }

  async function load(): Promise<void> {
    loading = true;
    loadErr = null;
    try {
      if (directPocket) {
        selected = directPocket;
        selectedRead = await readPocket(directPocket);
      } else {
        const owner = ownerAddress();
        if (!owner) {
          candidates = [];
          selected = null;
          selectedRead = null;
          loading = false;
          paint();
          return;
        }
        // Newest pockets first. Walk back through the history (up to 5 pages)
        // to find accepted pockets that still hold money.
        candidates = [];
        for (let p = 0; p < 5; p++) {
          const page = await getPockets(owner, p, 20);
          candidates.push(
            ...page.items
              .filter((it) => it.status.state === 'Accepted' && BigInt(it.status.left) > 0n)
              .map((it) => ({ pocket: it.pocket, status: it.status, look: it.look })),
          );
          if ((p + 1) * (page.page_size || 20) >= page.total) break;
        }
        if (!selected || !candidates.some((c) => c.pocket === selected)) {
          selected = candidates.length ? candidates[0].pocket : null;
        }
        selectedRead = selected ? await readPocket(selected) : null;
      }
    } catch (e) {
      loadErr = errorText(e);
      selectedRead = null;
    }
    loading = false;
    paint();
  }

  function setError(text: string): void {
    if (formError) formError.textContent = text;
  }

  async function doPay(pocket: string, to: string, amount: bigint): Promise<void> {
    try {
      let result: ActionResult;
      if (mode === 'test') {
        result = await testAction({ action: 'pay', pocket, to, amount: amount.toString() });
      } else {
        const w = connectedWallet();
        if (!w) {
          last = { result: { ok: false, error: { message: 'Connect the owner Freighter wallet first (testnet only), or choose the throwaway test owner account.' } }, okText: '' };
          paint();
          return;
        }
        result = await walletAction('pay', { pocket, to, amount: amount.toString() }, w, cfg.networkPassphrase);
      }
      last = { result, okText: `Paid ${fmtAmount(amount)} from ${short(pocket, 6)} to ${short(to, 6)}.` };
      if (result.ok) clearAmount = true;
    } catch (e: any) {
      last = { result: { ok: false, error: { message: errorText(e) } }, okText: '' };
    }
    await load();
  }

  function handlePaySubmit(ev: Event): void {
    ev.preventDefault();
    if (!selectedRead) return;
    const st = selectedRead.status;
    if (!recipientInput || !amountInput) return;
    const to = recipientInput.value.trim();
    const amount = parseDollars(amountInput.value);
    if (!ADDRESS_RE.test(to)) {
      setError('Recipient must be a Stellar testnet account address (G…) or contract address (C…).');
      return;
    }
    if (amount === null) {
      setError('Amount must be a positive amount of test dollars (like 10 or 2.5, up to 7 decimals).');
      return;
    }
    const max = maxSpendable(st);
    if (amount > max) {
      setError(`That is more than can be spent from this pocket right now (${fmtAmount(max.toString())}).`);
      return;
    }
    setError('');
    const btn = root.querySelector<HTMLButtonElement>('[data-testid="spend-pay"]');
    if (btn) setBusy(btn, true, 'Paying on testnet…');
    void doPay(selected as string, to, amount).finally(() => {
      if (btn) setBusy(btn, false);
    });
  }

  function paint(): void {
    // Remember what the user typed across repaints; clear it after a payment goes through.
    const prevRecipient = recipientInput ? recipientInput.value : recipient;
    const prevAmount = clearAmount ? '' : amountInput ? amountInput.value : '';
    clearAmount = false;
    recipient = prevRecipient;

    const sourceCard = card(
      'Who is spending?',
      h(
        'div',
        { class: 'auth-modes' },
        h(
          'label',
          { class: `auth-mode${mode === 'test' ? ' is-picked' : ''}` },
          h('input', {
            type: 'radio',
            name: 'spend-source',
            value: 'test',
            checked: mode === 'test',
            'data-testid': 'spend-source-test',
            onchange: () => {
              mode = 'test';
              last = null;
              if (!directPocket) selected = null;
              void load();
            },
          }),
          h('span', null, h('strong', null, 'Throwaway test owner account'), ' — server signs; testnet only'),
        ),
        h(
          'label',
          { class: `auth-mode${mode === 'wallet' ? ' is-picked' : ''}` },
          h('input', {
            type: 'radio',
            name: 'spend-source',
            value: 'wallet',
            checked: mode === 'wallet',
            'data-testid': 'spend-source-wallet',
            onchange: () => {
              mode = 'wallet';
              last = null;
              if (!directPocket) selected = null;
              void load();
            },
          }),
          h('span', null, h('strong', null, 'My Freighter wallet'), ' — you sign in Freighter (set it to Testnet)'),
        ),
      ),
      mode === 'wallet' ? walletBar() : testAccountNote(cfg, 'The throwaway test owner account is signed by the local server. Use it to try spending in one press.'),
    );

    if (loading) {
      mount(root, h('div', { class: 'page-head' }, h('h1', null, 'Spend')), sourceCard, card(null, h('p', { class: 'loading' }, 'Reading accepted pockets from Stellar testnet…')));
      return;
    }
    if (loadErr) {
      mount(
        root,
        h('div', { class: 'page-head' }, h('h1', null, 'Spend')),
        sourceCard,
        card(null, callout('red', 'Could not read pockets from testnet', h('p', null, loadErr)), h('button', { type: 'button', class: 'btn', onclick: () => void load() }, 'Try again')),
      );
      return;
    }

    const owner = ownerAddress();
    const topResult = last ? resultView(last.result, cfg, last.okText) : null;

    // ------------------------------------------------------ no usable pocket
    if (!selectedRead || !selected) {
      let empty: HTMLElement;
      if (mode === 'wallet' && !connectedWallet()) {
        empty = card(null, callout('amber', 'Connect Freighter to choose a pocket', h('p', null, 'Connect the owner wallet above (testnet), or switch to the throwaway test owner account.')));
      } else if (directPocket) {
        empty = card(null, callout('red', 'This pocket could not be read', h('p', null, 'Check the address in the link.')));
      } else {
        empty = card(
          'No accepted money to spend yet',
          h('p', null, 'Only accepted payments can be spent, and only while the buyer is not on the test list and the list is fresh.'),
          h('div', { class: 'row gap wrap' }, h('a', { href: '#/pockets', class: 'btn btn-primary' }, 'See pockets'), h('a', { href: '#/', class: 'btn' }, 'New deal'), h('a', { href: '#/judge', class: 'btn' }, 'Try to break it')),
        );
      }
      mount(
        root,
        h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Spend'), h('p', { class: 'lead' }, 'Choose one accepted pocket and pay someone from it.'))),
        topResult,
        sourceCard,
        empty,
      );
      return;
    }

    const st = selectedRead.status;
    const now = selectedRead.now;
    const saved = findSavedDeal(selected);
    const fresh = listIsFresh(selectedRead.list, now);
    const known = st.note?.from.kind === 'known';
    const flagged = Boolean(selectedRead.look?.flagged);
    const max = maxSpendable(st);
    const walletAddr = connectedWallet();
    const sourceIsOwner = mode === 'test' ? owner === st.owner : Boolean(walletAddr && walletAddr === st.owner);
    const spendAllowed = st.state === 'Accepted' && max > 0n && (!known || (fresh && Boolean(selectedRead.look) && !flagged));
    const canSubmit = spendAllowed && sourceIsOwner;

    // Choose-pocket card (only when the page was opened without a pocket in the link).
    let chooseCard: HTMLElement | null = null;
    if (!directPocket) {
      const select = h(
        'select',
        { id: 'spend-pocket', 'data-testid': 'spend-pocket-select' },
        candidates.map((c) =>
          h(
            'option',
            { value: c.pocket, selected: c.pocket === selected },
            `${short(c.pocket, 6)} — ${fmtDollars(c.status.left)} left — from ${c.status.note?.from.kind === 'unknown' ? 'sender unknown' : short(c.status.note?.from.address || '', 5)}${c.look?.flagged ? ' — buyer on test list' : ''}`,
          ),
        ),
      );
      select.addEventListener('change', () => {
        selected = select.value;
        last = null;
        void load();
      });
      chooseCard = card(
        'Choose one accepted pocket',
        h('p', null, `${candidates.length} accepted pocket${candidates.length === 1 ? '' : 's'} with money left for ${short(owner || '', 6)}. Each one is separate: a later flag can stop one pocket while another still pays.`),
        h('label', { for: 'spend-pocket' }, 'Pocket'),
        select,
        h('p', { class: 'hint' }, 'Only pockets with accepted money left are listed here. Pockets waiting at the door cannot be spent.'),
      );
    }

    // Header facts.
    const rows: [string, any][] = [
      ['Pocket contract', h('code', { class: 'wrap' }, selected)],
      ['Owner', h('code', { class: 'wrap' }, st.owner)],
      ['State', stateBadge(st.state, st.expired)],
      ['Recorded for the buyer (left)', fmtAmount(st.left)],
      ['Real balance in the pocket', fmtAmount(st.real)],
      ['Available to spend now', h('strong', { 'data-testid': 'spend-available' }, fmtAmount(max.toString()))],
      ['Spent so far', fmtAmount(st.spent)],
      ['Returned to the buyer', fmtAmount(st.returned)],
    ];
    if (st.note) {
      rows.push(['From', st.note.from.kind === 'unknown' ? h('strong', null, 'sender unknown') : h('code', { class: 'wrap' }, st.note.from.address || '—')]);
      rows.push(['Accepted (Stellar time)', fmtDate(st.note.accepted)]);
    }
    if (BigInt(st.taken_back) > 0n) rows.push(['Taken back by the coin’s issuer', h('strong', { class: 'red-text' }, fmtAmount(st.taken_back))]);
    if (BigInt(st.unknown) > 0n) rows.push(['Sender unknown (extra / pushed money)', fmtAmount(st.unknown)]);

    const warnings: HTMLElement[] = [];
    if (st.state !== 'Accepted') {
      warnings.push(callout('amber', 'This pocket has nothing accepted to spend', h('p', null, 'Only an accepted payment can be spent. Waiting money is not the owner’s until accepted.')));
    }
    if (BigInt(st.taken_back) > 0n) {
      warnings.push(callout('red', 'Taken back by the coin’s issuer', h('p', null, `${fmtAmount(st.taken_back)} was taken back by the coin’s issuer. Spending uses the real balance (${fmtAmount(st.real)}); the note stays unchanged.`)));
    }
    if (known && st.note) {
      warnings.push(card('The list check for this buyer', listSummaryCard(st, selectedRead.look, selectedRead.list, now)));
      if (flagged && fresh) {
        warnings.push(callout('red', 'Spending from this pocket is refused while the buyer is on the test list', h('p', null, 'Other pockets with other buyers still work. You can return what is left to the buyer from the At the door page — that works even while flagged. The note stays unchanged.')));
      }
      if (!fresh) {
        warnings.push(callout('amber', 'The list is old — spending is refused', h('p', null, 'No spending for a known buyer until a keeper confirms the list is fresh. Returning what is left to the buyer still works.')));
      }
    } else if (st.note && st.note.from.kind === 'unknown') {
      warnings.push(callout('blue', 'Sender unknown', h('p', null, 'This money was accepted as “sender unknown”. There is no buyer address to check against the list, so spending is allowed without a list check. There is nobody to return it to.')));
    }
    if (!sourceIsOwner) {
      warnings.push(
        callout(
          'amber',
          'This pocket belongs to a different owner',
          h('p', null, `The pocket owner is ${st.owner}. Switch the owner above to match, or open the At the door / Pockets page for this pocket with its owner.`),
        ),
      );
    }
    if (st.note) warnings.push(card('The dated note', noteCard(st.note)));

    // -------------------------------------------------------------- pay form
    recipientInput = h('input', {
      id: 'spend-to',
      'data-testid': 'spend-to',
      type: 'text',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'G… account or C… contract (testnet)',
      value: recipient,
    });
    recipientInput.addEventListener('input', () => {
      recipient = recipientInput!.value;
    });
    amountInput = h('input', {
      id: 'spend-amount',
      'data-testid': 'spend-amount',
      type: 'text',
      inputmode: 'decimal',
      autocomplete: 'off',
      placeholder: 'e.g. 10',
      value: prevAmount,
    });
    formError = h('div', { class: 'form-error', role: 'alert' });

    const maxText = fmtDollars(max);
    const fillAll = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-small btn-ghost',
        onclick: () => {
          if (amountInput) amountInput.value = maxText;
        },
      },
      `All (${maxText})`,
    );
    const fillMerchant = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-small btn-ghost',
        onclick: () => {
          if (recipientInput) recipientInput.value = cfg.testAccounts.merchant.publicKey;
          recipient = cfg.testAccounts.merchant.publicKey;
        },
      },
      'Fill throwaway test merchant address',
    );

    const payBtn = h(
      'button',
      { type: 'submit', class: 'btn btn-primary btn-big', 'data-testid': 'spend-pay', disabled: !canSubmit },
      `Pay from this pocket`,
    );

    const form = h(
      'form',
      { class: 'form-grid', onsubmit: handlePaySubmit },
      h('label', { for: 'spend-to' }, 'Pay to (account G… or contract C… on testnet)'),
      recipientInput,
      h('div', { class: 'row gap wrap' }, fillMerchant, h('span', { class: 'hint' }, `Throwaway test merchant: ${short(cfg.testAccounts.merchant.publicKey, 8)}`)),
      h('label', { for: 'spend-amount' }, 'Amount (test dollars)'),
      h('div', { class: 'input-row' }, amountInput, fillAll),
      h('p', { class: 'hint' }, `Available now: ${fmtAmount(max.toString())} (the smaller of what is recorded for the buyer and the real balance in the pocket).`),
      formError,
      h('div', { class: 'row gap wrap' }, payBtn),
    );

    const formCard = card('Pay someone from this pocket', form, last ? resultView(last.result, cfg, last.okText) : null);

    const links = h(
      'div',
      { class: 'row gap wrap' },
      h('a', { href: doorLink(selected, saved?.fragment), class: 'btn' }, 'At the door'),
      h('a', { href: spendLink(), class: 'btn btn-ghost' }, 'Choose another pocket'),
      h('a', { href: '#/pockets', class: 'btn btn-ghost' }, 'All pockets'),
    );

    mount(
      root,
      h(
        'div',
        { class: 'page-head' },
        h('div', null, h('h1', null, 'Spend'), h('p', { class: 'lead' }, 'Choose one accepted pocket and pay someone from it. Refused while the buyer is on the test list or the list is old.')),
        stateBadge(st.state, st.expired),
      ),
      sourceCard,
      chooseCard,
      card(saved ? `Pocket: ${saved.deal.what}` : `Pocket ${short(selected, 8)}`, kv(rows)),
      ...warnings,
      formCard,
      h('div', { class: 'card card-quiet' }, links),
      callout(
        'blue',
        'What spending does',
        h('p', null, 'Spending pays from this one pocket only. It checks the list for this pocket’s buyer (unless the money was accepted as “sender unknown”); a flag on one buyer stops this pocket, not your other pockets. The dated note is never changed by spending.'),
      ),
    );

    // Restore typed amount across repaints and clear the previous error.
    if (amountInput && prevAmount) amountInput.value = prevAmount;
  }

  const off = onWalletChange(() => {
    if (mode === 'wallet') {
      if (!directPocket) selected = null;
      void load();
    }
  });
  window.addEventListener('hashchange', off, { once: true });

  mount(root, h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Spend'))));
  await load();
}
