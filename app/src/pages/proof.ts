// Proof page (#/proof/<pocket>?deal=<fragment>&tx=<hash>): checks the deal
// text against the fingerprint fixed in the pocket contract, shows the dated
// note from the chain, and checks a transaction with Horizon testnet.
// The check runs in the browser; nothing here is a promise about a freeze.
import type { Config, PocketRead, TxCheck } from '../api';
import { getPocket, getTx } from '../api';
import { dealFingerprintHex, decodeDealFragment, type Deal } from '../deal';
import { doorLink, payLink, proofLink, type Route } from '../router';
import { findSavedDeal } from '../saved';
import {
  addrAnchor,
  badge,
  callout,
  card,
  errorText,
  fmtAmount,
  fmtDate,
  fmtDollars,
  h,
  kv,
  listSummaryCard,
  mount,
  noteCard,
  short,
  stateBadge,
} from '../ui';

const POCKET_RE = /^C[A-Z2-7]{55}$/;
const HEX64_RE = /^[0-9a-fA-F]{64}$/;

function yesNo(ok: boolean, yes = 'MATCH', no = 'DOES NOT MATCH'): HTMLElement {
  return badge(ok ? 'green' : 'red', ok ? yes : no);
}

export async function renderProof(root: HTMLElement, route: Route, cfg: Config): Promise<void> {
  const pocket = route.parts[1] || '';
  if (!POCKET_RE.test(pocket)) {
    mount(
      root,
      callout(
        'red',
        'This proof link has no valid pocket address',
        h('p', null, 'A proof link looks like #/proof/<pocket address>?deal=<deal data>&tx=<transaction hash>.'),
        h('p', null, h('a', { href: '#/', class: 'btn btn-primary' }, 'Go to New deal')),
      ),
    );
    return;
  }

  const dealParam = route.query.get('deal');
  const txParam = route.query.get('tx');
  let linkDeal: Deal | null = null;
  let dealErr: string | null = null;
  if (dealParam) {
    try {
      linkDeal = decodeDealFragment(dealParam);
    } catch (e) {
      dealErr = errorText(e);
    }
  }
  const saved = findSavedDeal(pocket);

  let data: PocketRead | null = null;
  let loadErr: string | null = null;
  try {
    let r = await getPocket(pocket);
    if (r.status.buyer) r = await getPocket(pocket, r.status.buyer);
    data = r;
  } catch (e) {
    loadErr = errorText(e);
  }

  let txCheck: TxCheck | null = null;
  let txErr: string | null = null;
  if (txParam) {
    if (!HEX64_RE.test(txParam)) {
      txErr = 'The transaction hash in this link is not 64 hex characters.';
    } else {
      try {
        txCheck = await getTx(txParam);
      } catch (e) {
        txErr = errorText(e);
      }
    }
  }

  if (loadErr || !data) {
    mount(
      root,
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Proof'))),
      card(null, callout('red', 'Could not read this pocket from testnet', h('p', null, loadErr || 'no data'))),
    );
    return;
  }

  const st = data.status;
  const now = data.now;

  // ----------------------------------------------------------- deal check
  const fpFromLink = linkDeal ? dealFingerprintHex(linkDeal) : null;
  const dealMatches = Boolean(
    linkDeal && fpFromLink === st.deal && linkDeal.price === st.price && linkDeal.coin === st.coin && linkDeal.lastDay === st.last_day,
  );
  const fpSaved = saved ? dealFingerprintHex(saved.deal) : null;
  const savedMatches = Boolean(
    saved && fpSaved === st.deal && saved.deal.price === st.price && saved.deal.coin === st.coin && saved.deal.lastDay === st.last_day,
  );

  const chainDealRows: [string, any][] = [
    ['Fingerprint fixed in the pocket contract', h('code', { class: 'wrap', 'data-testid': 'chain-fingerprint' }, st.deal)],
    ['Price fixed in the pocket contract', fmtAmount(st.price)],
    ['Coin', h('code', { class: 'wrap' }, st.coin)],
    ['Last day', fmtDate(st.last_day)],
  ];

  let dealCheck: HTMLElement;
  if (!dealParam) {
    dealCheck = card(
      'Check 1 — does the deal text match the fingerprint?',
      callout(
        'amber',
        'No deal text in this link',
        h('p', null, 'This link shares the chain proof only. The deal text and secret were not included, so this page cannot check them. Ask the owner for the full proof link (the part after # carries the deal text and secret).'),
      ),
      kv(chainDealRows),
      callout(
        'blue',
        'Why the link needs a secret',
        h('p', null, 'The fingerprint is a SHA-256 hash that includes a long random secret. Without the link, a simple deal like “one bicycle for 25” cannot be guessed and checked against the fingerprint.'),
      ),
      savedMatches && saved
        ? callout(
            'green',
            'This browser has the original deal link saved for this pocket',
            h(
              'div',
              { class: 'row gap wrap' },
              h('a', { href: proofLink(pocket, saved.fragment, txParam || saved.tx), class: 'btn btn-primary' }, 'Check the saved deal text'),
              h('a', { href: payLink(pocket, saved.fragment), class: 'btn' }, 'Open buyer page'),
            ),
          )
        : null,
    );
  } else if (dealErr || !linkDeal) {
    dealCheck = card(
      'Check 1 — does the deal text match the fingerprint?',
      callout('red', 'The deal data in this link is damaged', h('p', null, dealErr || 'unknown error'), h('p', null, 'So the deal text cannot be checked. The chain rows below are still read from the pocket contract.')),
      kv(chainDealRows),
    );
  } else {
    const fpOk = fpFromLink === st.deal;
    const priceOk = linkDeal.price === st.price;
    const coinOk = linkDeal.coin === st.coin;
    const dayOk = linkDeal.lastDay === st.last_day;
    const allOk = dealMatches;
    dealCheck = card(
      'Check 1 — does the deal text match the fingerprint?',
      callout(
        allOk ? 'green' : 'red',
        allOk ? 'Deal text matches the fingerprint in the pocket contract' : 'Deal text does NOT match this pocket contract',
        h('p', null, allOk
          ? 'This browser hashed the deal text from the link again, using SHA-256. The result equals the fingerprint fixed when the pocket was created, and the price, coin and last day also match the contract.'
          : 'Do not trust this deal text as the deal for this pocket. Someone may have edited the link or mixed up two pockets.'),
      ),
      h('div', { class: 'deal-what', 'data-testid': 'proof-deal-what' }, linkDeal.what),
      h(
        'dl',
        { class: 'kv' },
        h('dt', null, 'Fingerprint computed here from the deal text + secret'),
        h('dd', null, h('code', { class: 'wrap' }, fpFromLink || '—')),
        h('dt', null, 'Fingerprint fixed in the pocket contract'),
        h('dd', null, h('code', { class: 'wrap' }, st.deal)),
        h('dt', null, 'Fingerprint comparison'),
        h('dd', null, yesNo(fpOk, 'MATCH — the text is the deal this pocket was made for', 'NO MATCH')),
        h('dt', null, 'Price in link vs contract'),
        h('dd', null, `${fmtDollars(linkDeal.price)} vs ${fmtDollars(st.price)} test dollars `, yesNo(priceOk, 'MATCH', 'NO MATCH')),
        h('dt', null, 'Coin in link vs contract'),
        h('dd', null, h('code', { class: 'wrap' }, linkDeal.coin), ' ', yesNo(coinOk, 'MATCH', 'NO MATCH')),
        h('dt', null, 'Last day in link vs contract'),
        h('dd', null, `${fmtDate(linkDeal.lastDay)} vs ${fmtDate(st.last_day)} `, yesNo(dayOk, 'MATCH', 'NO MATCH')),
      ),
      h('p', { class: 'hint' }, 'The deal text is not on-chain. It travels in the link after # (which carries the secret), and this page checked it. Whoever holds the full link can read the deal text.'),
    );
  }

  // ----------------------------------------------------------- pocket card
  const pocketRows: [string, any][] = [
    ['Pocket contract', h('code', { class: 'wrap' }, pocket)],
    ['Owner', addrAnchor(cfg, st.owner)],
    ['State', stateBadge(st.state, st.expired)],
    ['Price fixed at creation', fmtAmount(st.price)],
    ['Last day', fmtDate(st.last_day)],
    ['Buyer', st.buyer ? h('code', { class: 'wrap' }, st.buyer) : h('span', { class: 'muted' }, 'nobody yet')],
    ['Recorded for the buyer (left)', fmtAmount(st.left)],
    ['Real balance in the pocket', fmtAmount(st.real)],
    ['Spent by the owner', fmtAmount(st.spent)],
    ['Returned to the buyer', fmtAmount(st.returned)],
    ['Test list contract', addrAnchor(cfg, st.list)],
  ];
  if (st.knocked_at) pocketRows.push(['Knocked (payment time, Stellar time)', fmtDate(st.knocked_at)]);
  if (st.accepted_at) pocketRows.push(['Accepted (Stellar time)', fmtDate(st.accepted_at)]);
  if (BigInt(st.taken_back) > 0n) pocketRows.push(['Taken back by the coin’s issuer', h('strong', { class: 'red-text' }, fmtAmount(st.taken_back))]);
  if (BigInt(st.unknown) > 0n) pocketRows.push(['Sender unknown (extra / pushed money)', fmtAmount(st.unknown)]);

  // ------------------------------------------------------------- note card
  let noteCheck: HTMLElement;
  if (!st.note) {
    noteCheck = card(
      'Check 2 — the dated note',
      callout('amber', 'No note yet', h('p', null, 'The owner has not accepted a payment into this pocket. No note exists, so there is nothing dated to prove acceptance yet.')),
    );
  } else {
    const n = st.note;
    const known = n.from.kind === 'known';
    const amountOk = n.amount === st.price;
    const coinOk = n.coin === st.coin;
    const dealOk = known ? n.deal === st.deal : true;
    noteCheck = card(
      'Check 2 — the dated note',
      callout(
        !known ? 'amber' : amountOk && coinOk && dealOk ? 'green' : 'red',
        !known
          ? 'This note says “sender unknown” forever'
          : amountOk && coinOk && dealOk
            ? 'The note matches this pocket and was written by the contract'
            : 'The note does not match this pocket',
        h('p', null, !known
          ? 'The money was pushed straight to the pocket address (or was extra above the price). A contract is not told who sent coins straight in, so the note says sender unknown, has no deal fingerprint and no list check. It can never be changed.'
          : 'The owner accepted. The note records the buyer, coin, amount, deal fingerprint, the Stellar time it knocked and was accepted, the list version, whether a warning was shown, and whether the owner accepted anyway.'),
      ),
      noteCard(n),
      kv([
        ['Note exists', badge('green', 'YES')],
        ['Note deal equals pocket fingerprint', known ? yesNo(dealOk, 'MATCH', 'NO MATCH') : h('span', { class: 'muted' }, 'no deal fingerprint (sender unknown note, by design)')],
        ['Note amount equals price fixed in the pocket', yesNo(amountOk, 'MATCH', 'NO MATCH')],
        ['Note coin equals pocket coin', yesNo(coinOk, 'MATCH', 'NO MATCH')],
        ['Note written at (Stellar time)', fmtDate(n.accepted)],
        ['Warning shown at accept', n.warned ? 'yes' : 'no'],
        ['Owner accepted anyway', n.accepted_anyway ? 'yes' : 'no'],
      ]),
      h('p', { class: 'hint' }, 'An accepted note can never be changed or written again. A later flag does not rewrite it.'),
    );
  }

  // ------------------------------------------------------- transaction card
  const txFormInput = h('input', {
    id: 'tx-check',
    'data-testid': 'tx-check-input',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: '64 hex characters of a transaction hash',
    value: txParam && HEX64_RE.test(txParam) ? txParam : '',
  });
  const txForm = h(
    'form',
    {
      class: 'input-row tx-check-form',
      onsubmit: (ev: Event) => {
        ev.preventDefault();
        const hash = txFormInput.value.trim().toLowerCase();
        const err = root.querySelector('.tx-check-error');
        if (!HEX64_RE.test(hash)) {
          if (err) err.textContent = 'A transaction hash is 64 hex characters (0–9, a–f).';
          return;
        }
        location.hash = proofLink(pocket, dealParam, hash);
      },
    },
    txFormInput,
    h('button', { type: 'submit', class: 'btn', 'data-testid': 'tx-check-button' }, 'Check this transaction'),
  );
  const txFormError = h('div', { class: 'form-error tx-check-error', role: 'alert' });

  let txBody: HTMLElement[] = [];
  if (!txParam) {
    txBody = [
      h('p', { class: 'hint' }, 'No transaction hash in this link. Paste one below to check that Horizon testnet has it and that it succeeded.'),
    ];
  } else if (txErr) {
    txBody = [callout('red', 'Could not check that transaction', h('p', null, txErr))];
  } else if (txCheck && !txCheck.found) {
    txBody = [
      callout(
        'red',
        'Horizon testnet has no transaction with this hash',
        h('p', null, 'Either the hash is wrong or the transaction has not reached Horizon yet. Nothing is proven by this link until the transaction is found.'),
        h('p', { class: 'mono-line' }, h('code', { class: 'wrap' }, txParam)),
      ),
    ];
  } else if (txCheck && txCheck.found) {
    const ok = Boolean(txCheck.successful);
    txBody = [
      callout(
        ok ? 'green' : 'red',
        ok ? 'Horizon testnet found this transaction and it succeeded' : 'Horizon testnet found this transaction, and it FAILED',
        h('p', null, 'Checked with Horizon testnet just now:'),
      ),
      kv([
        ['Transaction hash', h('code', { class: 'wrap' }, txCheck.hash)],
        ['Successful', badge(ok ? 'green' : 'red', ok ? 'YES' : 'NO')],
        ['Ledger', txCheck.ledger ? String(txCheck.ledger) : '—'],
        ['Time (Horizon)', txCheck.createdAt || '—'],
        ['Source account', h('code', { class: 'wrap' }, txCheck.sourceAccount || '—')],
        ['Operations', txCheck.operationCount !== undefined ? String(txCheck.operationCount) : '—'],
        ['Explorer', h('a', { href: txCheck.link, target: '_blank', rel: 'noopener noreferrer', class: 'tx-link' }, txCheck.link)],
      ]),
      h('p', { class: 'hint' }, 'This check shows the transaction exists and succeeded on testnet. To tie it to this pocket, compare its time and details with the note and the owner’s links; checking a hash does not by itself prove which pocket it touched.'),
    ];
  }

  const txCard = card(
    'Check 3 — the transaction',
    h('p', null, 'A transaction link goes to Stellar Expert (testnet). This page also asks Horizon testnet whether the transaction exists and succeeded.'),
    ...txBody,
    txForm,
    txFormError,
    !txParam && saved?.tx
      ? h('div', { class: 'row gap wrap' }, h('a', { href: proofLink(pocket, dealParam, saved.tx), class: 'btn btn-small btn-primary' }, 'Check the create transaction saved in this browser'))
      : null,
  );

  const listCard = data.look
    ? card(
        'What the test list says now',
        listSummaryCard(st, data.look, data.list, now),
        h('p', { class: 'hint' }, 'This is the list as it stands now. It is not part of the note. A later flag or unflag never rewrites the note; the note keeps the warning fields written when the owner accepted.'),
      )
    : null;

  const links = h(
    'div',
    { class: 'row gap wrap' },
    dealParam && linkDeal ? h('a', { href: payLink(pocket, dealParam), class: 'btn' }, 'Buyer page') : null,
    dealParam && linkDeal ? h('a', { href: doorLink(pocket, dealParam), class: 'btn' }, 'At the door') : null,
    h('a', { href: '#/judge', class: 'btn btn-ghost' }, 'Try to break it'),
  );

  mount(
    root,
    h(
      'div',
      { class: 'page-head' },
      h('div', null, h('h1', null, 'Proof'), h('p', { class: 'lead' }, 'The note, a transaction link, and a check that the deal text matches the fingerprint. Runs in your browser against Stellar testnet.')),
      stateBadge(st.state, st.expired),
    ),
    callout(
      'red',
      'This does not stop a freeze and is not legal advice.',
      h('p', null, 'KNOCK cannot know money is stolen before someone reports it. No court or exchange has agreed to accept this proof. Green on the list means “not on this list at this time” — never safe or clean. Two dishonest people can still write a false deal.'),
    ),
    dealCheck,
    noteCheck,
    card('The pocket on testnet', kv(pocketRows)),
    listCard,
    txCard,
    callout(
      'blue',
      'What this proof shows and what stays private',
      h('p', null, 'Shows: the note written by the pocket contract and its Stellar dates; that the deal text in this link hashes to the fingerprint fixed in the pocket; and whether a transaction exists and succeeded on testnet.'),
      h('p', null, 'Public on-chain: the pocket address, owner, buyer (if paid), amounts and times. Off-chain: the deal text and secret — they exist only in links the owner chooses to share, after the #. This page does not send them to the server.'),
      h('p', null, 'If you share a proof link, share only what you choose: the deal part after # reveals the deal text and secret; the tx part adds a transaction to check.'),
    ),
    h('div', { class: 'card card-quiet' }, links),
    h('p', { class: 'hint' }, `Pocket ${short(pocket, 8)} · ${cfg.network} · explorer links open stellar.expert testnet.`),
  );
}
