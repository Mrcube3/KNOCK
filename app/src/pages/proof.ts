// Proof page (#/proof/<pocket>?deal=<fragment>&tx=<hash>): checks the deal
// text against the fingerprint fixed in the pocket contract, shows the dated
// note from the chain, and checks a transaction with Stellar Horizon.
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
  pocketProblem,
  short,
  stateBadge,
} from '../ui';

const POCKET_RE = /^C[A-Z2-7]{55}$/;
const HEX64_RE = /^[0-9a-fA-F]{64}$/;

const ACTION_TEXT: Record<string, string> = {
  create: 'the owner created this pocket',
  knock: 'the buyer paid into this pocket',
  open: 'the owner accepted the payment and the note was written',
  back: 'the waiting money went back to the buyer',
  pay: 'the owner spent from this pocket',
  return_to_sender: 'the owner returned what was left to the buyer',
  accept_unknown: 'the owner accepted money from an unknown sender',
  push: 'test dollars were pushed straight to this address',
};
/** The calls that write the note, so their time must equal the note's time. */
const NOTE_ACTIONS = ['open', 'accept_unknown'];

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
        h('p', null, h('a', { href: '#/new', class: 'btn btn-primary' }, 'Go to New deal')),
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
    const r = await getPocket(pocket);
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
        txCheck = await getTx(txParam, pocket);
      } catch (e) {
        txErr = errorText(e);
      }
    }
  }

  if (loadErr || !data) {
    mount(
      root,
      h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Proof'))),
      card(null, pocketProblem(loadErr || 'no data')),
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
        h('p', null, 'This link shares the chain proof only. The deal text and its secret were left out, so this page cannot check them. Ask the owner for the full proof link — everything after # carries the deal and its secret.'),
      ),
      kv(chainDealRows),
      callout(
        'blue',
        'Why the link needs a secret',
        h('p', null, 'The fingerprint is a SHA-256 hash of the deal plus a long random secret. Without the link, even a simple deal like “one bicycle for 25” cannot be guessed and checked against it.'),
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
          ? 'This browser hashed the deal text from the link again with SHA-256. The result matches the fingerprint fixed when the pocket was created — and the price, coin and last day all match the contract.'
          : 'Do not trust this text as the deal for this pocket. Someone edited the link, or two pockets got mixed up.'),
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
      h('p', { class: 'hint' }, 'The deal text is not on-chain. It travels in the link after #, which also carries the secret; this page checked it. Anyone holding the full link can read the deal.'),
    );
  }

  // ----------------------------------------------------------- pocket card
  const pocketRows: [string, any][] = [
    ['Pocket contract', h('code', { class: 'wrap' }, pocket)],
    ['Runs KNOCK’s fixed pocket code', badge('green', 'YES, checked on Stellar')],
    ['Owner', addrAnchor(cfg, st.owner)],
    ['State', stateBadge(st.state, st.expired)],
    ['Price fixed at creation', fmtAmount(st.price)],
    ['Last day', fmtDate(st.last_day)],
    ['Buyer', st.buyer ? h('code', { class: 'wrap' }, st.buyer) : h('span', { class: 'muted' }, 'nobody yet')],
    ['Recorded for the buyer (left)', fmtAmount(st.left)],
    ['Actual balance in the pocket', fmtAmount(st.real)],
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
      callout('amber', 'No note yet', h('p', null, 'The owner has not accepted a payment into this pocket, so there is no dated note yet.')),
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
          ? 'This money was pushed straight to the pocket address (or was extra above the price). A contract is not told who sent coins straight in, so the note says sender unknown, with no deal fingerprint and no list check. It can never be changed.'
          : 'The owner accepted. The note records the buyer, coin, amount, deal fingerprint, the Stellar times it knocked and was accepted, the list version, and whether a warning was shown or accepted anyway.'),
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
      h('p', { class: 'hint' }, 'No transaction hash in this link. Paste one below to ask Stellar whether it exists and succeeded.'),
    ];
  } else if (txErr) {
    txBody = [callout('red', 'Could not check that transaction', h('p', null, txErr))];
  } else if (txCheck && !txCheck.found) {
    txBody = [
      callout(
        'red',
        'No transaction with this hash was found',
        h('p', null, 'Either the hash is wrong or the transaction has not reached Stellar yet. Nothing is proven by this link until the transaction is found.'),
        h('p', { class: 'mono-line' }, h('code', { class: 'wrap' }, txParam)),
      ),
    ];
  } else if (txCheck && txCheck.found) {
    const ok = Boolean(txCheck.successful);
    const action = txCheck.pocketAction || null;
    const wroteNote = ok && action !== null && NOTE_ACTIONS.includes(action) && st.note !== null;
    const noteTimeOk = wroteNote && Date.parse(txCheck.createdAt || '') / 1000 === st.note?.accepted;
    const good = ok && action !== null && (!wroteNote || noteTimeOk);
    const title = !ok
      ? 'Transaction found, and it FAILED'
      : !action
        ? 'This transaction is NOT for this pocket'
        : good
          ? 'This transaction belongs to this pocket and it succeeded'
          : 'The transaction time does NOT match the note';
    txBody = [
      callout(
        good ? 'green' : 'red',
        title,
        h('p', null, !action
          ? 'It exists on Stellar testnet, but it did not create, pay into or change this pocket. It proves nothing about this deal.'
          : `What it did: ${ACTION_TEXT[action] || action}.`),
      ),
      kv([
        ['Belongs to this pocket', yesNo(action !== null, 'YES', 'NO')],
        ...(wroteNote ? [['Transaction time equals the note time', yesNo(noteTimeOk, 'MATCH', 'NO MATCH')] as [string, HTMLElement]] : []),
        ['Transaction hash', h('code', { class: 'wrap' }, txCheck.hash)],
        ['Successful', badge(ok ? 'green' : 'red', ok ? 'YES' : 'NO')],
        ['Ledger', txCheck.ledger ? String(txCheck.ledger) : '—'],
        ['Time', txCheck.createdAt || '—'],
        ['Source account', h('code', { class: 'wrap' }, txCheck.sourceAccount || '—')],
        ['Operations', txCheck.operationCount !== undefined ? String(txCheck.operationCount) : '—'],
        ['Explorer', h('a', { href: txCheck.link, target: '_blank', rel: 'noopener noreferrer', class: 'tx-link' }, txCheck.link)],
      ]),
      h('p', { class: 'hint' }, 'Read from Stellar just now. The contract calls inside the transaction are compared with this pocket’s address.'),
    ];
  }

  const txCard = card(
    'Check 3 — the transaction',
    h('p', null, 'A transaction link opens Stellar Expert. This page also asks Stellar whether the transaction exists, succeeded and touched this pocket.'),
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
        h('p', { class: 'hint' }, 'The list as it stands now — not part of the note. A later flag or unflag never rewrites the note; it keeps the warning fields written when the owner accepted.'),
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
      h('div', null, h('h1', null, 'Proof'), h('p', { class: 'lead' }, 'The dated note, a transaction link, and a fingerprint check for the deal — all checked in your browser.')),
      stateBadge(st.state, st.expired),
    ),
    callout(
      'red',
      'This does not stop a freeze and is not legal advice.',
      h('p', null, 'KNOCK cannot know money is stolen before someone reports it. No court or exchange has agreed to accept this proof. Green on the list means “not on this list at this time” — never safe or clean. Two dishonest people can still write a false deal.'),
    ),
    dealCheck,
    noteCheck,
    card('The pocket', kv(pocketRows)),
    listCard,
    txCard,
    callout(
      'blue',
      'What this proof shows — and what stays private',
      h('p', null, 'Shows: the note written by the pocket contract and its Stellar dates; that the deal text in this link hashes to the fingerprint fixed in the pocket; and whether a transaction exists, succeeded and belongs to this pocket.'),
      h('p', null, 'Public on-chain: pocket address, owner, buyer (if paid), amounts and times. Off-chain: the deal text and secret — they exist only in links the owner chooses to share, after #. This page never sends them to the server.'),
      h('p', null, 'Share a proof link only as far as you choose: the deal part after # reveals the deal text and secret; the tx part adds a transaction to check.'),
    ),
    card(
      'Keep a copy',
      h('p', null, 'This shows what was recorded and when. It does not prove that the deal is true or that the money was clean.'),
      h('p', { class: 'hint' }, dealParam && linkDeal
        ? 'Who can open this proof: anyone who has this link. It contains the deal text, so share it only with people who may read it.'
        : 'This link does not contain the deal text. Anyone who has it can see the public record only.'),
      h('p', { class: 'mono-line print-only' }, location.href),
      h('button', { type: 'button', class: 'btn', 'data-testid': 'print-proof', onclick: () => window.print() }, 'Print or save as PDF'),
    ),
    h('div', { class: 'card card-quiet' }, links),
    h('p', { class: 'hint' }, `Pocket ${short(pocket, 8)} · explorer links open Stellar Expert.`),
  );
}
