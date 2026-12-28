// Buyer page (#/pay/<pocket>?deal=<fragment>): shows the deal clearly, lets
// the buyer pay the exact price (knock) or take the money back before the
// owner accepts. The deal text comes from the link fragment and is checked
// against the fingerprint stored in the pocket contract.
import type { ActionResult, Config, PocketRead } from '../api';
import { getPocket, getTestLooks, testAction, type TestLooks } from '../api';
import { dealFingerprintHex, decodeDealFragment, type Deal } from '../deal';
import { proofLink, type Route } from '../router';
import {
  badge,
  callout,
  card,
  coinName,
  detailsBox,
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
  pocketProblem,
  resultView,
  setBusy,
  stateBadge,
} from '../ui';
import { POCKET_CODE_HASH } from '../pocketCheck';
import { buyerWalletPanel, connectedWallet, testAccountNote } from '../walletState';
import { walletAction } from '../wallet';

const POCKET_RE = /^C[A-Z2-7]{55}$/;
const TEST_KEYS = ['buyer1', 'buyer2', 'thief'] as const;
type TestKey = (typeof TEST_KEYS)[number];

const TEST_TITLES: Record<TestKey, string> = {
  buyer1: 'Clean test buyer 1',
  buyer2: 'Test buyer 2 (separate pocket)',
  thief: 'Test thief (on the test list)',
};

const TEST_DESCRIPTIONS: Record<TestKey, string> = {
  buyer1: 'Pays the exact price. The owner can accept.',
  buyer2: 'Pays the exact price. Shows a second pocket keeps working when buyer 1 is flagged.',
  thief: 'Flagged on the test list. Their money can still wait at the door — the owner sees red and a plain Accept is refused.',
};

function lookBadge(t: TestLooks | null, key: TestKey): HTMLElement {
  if (!t) return badge('gray', 'list status not loaded');
  if (!t.looks) return badge('gray', 'account is set up on first use');
  if (!listIsFresh(t.list, t.now)) return badge('amber', 'list is old');
  if (t.looks[key].flagged) return badge('red', `on the test list (reason ${t.looks[key].reason})`);
  return badge('green', 'not on this list at this time');
}

export async function renderBuyer(root: HTMLElement, route: Route, cfg: Config): Promise<void> {
  const pocket = route.parts[1] || '';
  if (!POCKET_RE.test(pocket)) {
    mount(
      root,
      callout(
        'red',
        'This buyer link has no valid pocket address',
        h('p', null, 'A buyer link looks like #/pay/<pocket address>?deal=<deal data>. Ask the seller for the full link.'),
        h('p', null, h('a', { href: '#/new', class: 'btn btn-primary' }, 'Go to New deal')),
      ),
    );
    return;
  }

  const dealParam = route.query.get('deal');
  let deal: Deal | null = null;
  let dealErr: string | null = null;
  if (dealParam) {
    try {
      deal = decodeDealFragment(dealParam);
    } catch (e) {
      dealErr = errorText(e);
    }
  }

  let data: PocketRead | null = null;
  let loadErr: string | null = null;
  let testLooks: TestLooks | null = null;
  let last: { scope: 'wallet' | 'test'; result: ActionResult; okText: string } | null = null;

  async function load(): Promise<void> {
    try {
      const r = await getPocket(pocket);
      data = r;
      loadErr = null;
      if (r.status.state === 'Empty' || r.status.state === 'Waiting') {
        testLooks = await getTestLooks().catch(() => null);
      } else {
        testLooks = null;
      }
    } catch (e) {
      loadErr = errorText(e);
    }
    paint();
  }

  async function walletDo(action: string, params: Record<string, unknown>, okText: string): Promise<void> {
    const addr = connectedWallet();
    if (!addr) {
      last = { scope: 'wallet', result: { ok: false, error: { message: 'Connect your Freighter wallet first (set Freighter to Testnet).' } }, okText };
      paint();
      return;
    }
    const result = await walletAction(action, params, addr, cfg.networkPassphrase);
    last = { scope: 'wallet', result, okText };
    await load();
  }

  async function testDo(action: string, account: TestKey | 'owner', okText: string): Promise<void> {
    try {
      const result = await testAction({ action, account, pocket });
      last = { scope: 'test', result, okText };
    } catch (e: any) {
      last = { scope: 'test', result: { ok: false, error: { message: errorText(e) } }, okText };
    }
    await load();
  }

  function btn(label: string, cls: string, busyText: string, testid: string, fn: () => Promise<void>, disabled = false): HTMLButtonElement {
    const b = h('button', { type: 'button', class: cls, disabled, 'data-testid': testid, 'data-busy': busyText }, label);
    b.addEventListener('click', async () => {
      setBusy(b, true, busyText);
      try {
        await fn();
      } catch (e: any) {
        last = { scope: 'wallet', result: { ok: false, error: { message: errorText(e) } }, okText: '' };
        paint();
      } finally {
        setBusy(b, false);
      }
    });
    return b;
  }

  /** Two different questions: is this a KNOCK pocket, and whose is it? */
  function realPocketCard(owner: string): HTMLElement {
    const demoSeller = owner === cfg.testAccounts.owner.publicKey;
    return card(
      'Before you pay',
      callout('green', 'This is a real KNOCK pocket. Its code cannot be changed.'),
      detailsBox(
        'How we checked',
        h('p', null, 'This page asked Stellar’s public server which code runs at this address, and compared it with KNOCK’s fixed code. It did not ask the contract about itself, because a fake can answer anything. The KNOCK server made the same check, and also checked the warning list and the coin.'),
        kv([['KNOCK pocket code', h('code', { class: 'wrap' }, POCKET_CODE_HASH)]]),
      ),
      callout(
        'amber',
        'You are paying this seller',
        h('p', { class: 'mono-line' }, h('code', { class: 'wrap', 'data-testid': 'seller' }, owner)),
        h('p', null, demoSeller
          ? 'This is your own test seller.'
          : 'A real pocket can still belong to the wrong person. Ask your seller for their address in a call or a chat you already trust, and compare it.'),
      ),
    );
  }

  function paint(): void {
    if (loadErr || !data) {
      mount(
        root,
        // What already happened must not disappear because a later read failed.
        last ? resultView(last.result, cfg, last.okText) : null,
        card(
          'Buyer page',
          pocketProblem(loadErr || 'no data'),
          h('div', { class: 'row gap wrap' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'try-again', onclick: () => void load() }, 'Try again'), h('a', { href: '#/new', class: 'btn' }, 'New deal'), h('a', { href: '#/judge', class: 'btn' }, 'Try to break it')),
        ),
      );
      return;
    }

    const st = data.status;
    const now = data.now;
    const walletAddr = connectedWallet();
    const dealFp = deal ? dealFingerprintHex(deal) : null;
    const fpMatch = deal && dealFp ? dealFp === st.deal : null;
    const fieldsMatch = Boolean(deal && deal.price === st.price && deal.coin === st.coin && deal.lastDay === st.last_day);
    const dealUsable = Boolean(deal && fpMatch && fieldsMatch);

    // ------------------------------------------------------------ deal card
    let dealCard: HTMLElement;
    if (!dealParam) {
      dealCard = card(
        'This deal',
        callout(
          'amber',
          'No deal text in this link',
          h('p', null, 'Ask the seller for the full buyer link. The contract stores only a fingerprint, so without the link this page cannot show or check what you would be paying for.'),
        ),
        kv([
          ['Price fixed in the contract', fmtAmount(st.price)],
          ['Coin', h('code', { class: 'wrap' }, st.coin)],
          ['Last day', fmtDate(st.last_day)],
          ['Deal fingerprint in the contract', h('code', { class: 'wrap' }, st.deal)],
        ]),
        callout('blue', 'Paying is off without the deal text', h('p', null, 'You cannot see what you are paying for, so this page will not take a payment. Taking money back is still available if you already paid.')),
      );
    } else if (dealErr || !deal) {
      dealCard = card(
        'This deal',
        callout('red', 'The deal data in this link is damaged', h('p', null, dealErr || 'unknown error'), h('p', null, 'Ask the seller to copy the buyer link again.')),
        kv([
          ['Price fixed in the contract', fmtAmount(st.price)],
          ['Last day', fmtDate(st.last_day)],
          ['Deal fingerprint in the contract', h('code', { class: 'wrap' }, st.deal)],
        ]),
      );
    } else if (!fpMatch || !fieldsMatch) {
      dealCard = card(
        'This deal',
        callout(
          'red',
          'The deal text in this link does NOT match this pocket',
          h('p', null, 'Do not pay. Someone edited the link, or two pockets got mixed up. The contract only accepts the fingerprint and price fixed when the pocket was created.'),
        ),
        kv([
          ['Text in the link says', deal.what],
          ['Link price / last day', `${fmtDollars(deal.price)} test dollars / ${fmtDate(deal.lastDay)}`],
          ['Chain price / last day', `${fmtDollars(st.price)} test dollars / ${fmtDate(st.last_day)}`],
          ['Fingerprint computed from the link', h('code', { class: 'wrap' }, dealFp || '—')],
          ['Fingerprint fixed in the pocket contract', h('code', { class: 'wrap' }, st.deal)],
        ]),
        h('p', { class: 'hint' }, 'Paying is turned off. Taking money back is still available if you already paid.'),
      );
    } else {
      dealCard = card(
        'The deal',
        h('div', { class: 'deal-what', 'data-testid': 'deal-what' }, deal.what),
        kv([
          ['Price (exact)', h('strong', { 'data-testid': 'deal-price' }, fmtAmount(deal.price))],
          ['Coin', h('span', null, `${coinName(cfg, st.coin)} · `, h('code', { class: 'wrap' }, st.coin))],
          ['Last day', fmtDate(deal.lastDay)],
          ['Deal fingerprint', h('code', { class: 'wrap' }, st.deal)],
        ]),
        callout(
          'green',
          'The deal text matches the fingerprint in the pocket contract',
          h('p', null, 'The text above came from the link’s # fragment and was never stored on-chain. This page hashed it again and matched it to the fingerprint fixed when the pocket was created.'),
          h('p', { class: 'hint' }, 'Anyone holding this full link can read the deal — the secret lives inside the link, after #.'),
        ),
      );
    }

    // ----------------------------------------------------------- state card
    const rows: [string, any][] = [
      ['Pocket contract', h('code', { class: 'wrap' }, pocket)],
      ['Owner', h('code', { class: 'wrap' }, st.owner)],
      ['State', stateBadge(st.state, st.expired)],
      ['Price fixed in the contract', fmtAmount(st.price)],
      ['Recorded for the buyer (left)', fmtAmount(st.left)],
      ['Actual balance in the pocket', fmtAmount(st.real)],
      ['Spent by the owner', fmtAmount(st.spent)],
      ['Returned to the buyer', fmtAmount(st.returned)],
    ];
    if (st.buyer) rows.push(['Buyer', h('code', { class: 'wrap' }, st.buyer)]);
    if (st.knocked_at) rows.push(['Knocked (payment time, Stellar time)', fmtDate(st.knocked_at)]);
    if (st.accepted_at) rows.push(['Accepted (Stellar time)', fmtDate(st.accepted_at)]);
    if (BigInt(st.taken_back) > 0n) {
      rows.push(['Taken back by the coin’s issuer', h('strong', { class: 'red-text' }, fmtAmount(st.taken_back))]);
    }
    if (BigInt(st.unknown) > 0n) {
      rows.push(['Sender unknown (extra money)', fmtAmount(st.unknown)]);
    }

    const stateCard = card('This pocket', kv(rows));

    const unknownNote = BigInt(st.taken_back) > 0n
      ? callout(
          'red',
          'Taken back by the coin’s issuer',
          h('p', null, `${fmtAmount(st.taken_back)} was taken back by the coin’s issuer, so the pocket really holds less than its record says. The note stays unchanged.`),
        )
      : null;

    const unknownExtra =
      BigInt(st.unknown) > 0n && st.state !== 'Empty'
        ? callout(
            'amber',
            'Extra money above the price — sender unknown',
            h('p', null, `${fmtAmount(st.unknown)} is more than the buyer’s payment. It is never counted as the buyer’s payment and is shown as “sender unknown”.`),
          )
        : null;

    const listCard = data.look
      ? card(
          'Is this buyer on the test list right now?',
          listSummaryCard(data.look, data.list, now),
          h('p', { class: 'hint' }, 'A made-up test list run by three keepers. Two must agree to flag an address; a warning ends by itself unless two renew it.'),
        )
      : null;

    // -------------------------------------------------------- wallet actions
    const walletCard = card(
      'Pay with Freighter',
      h('p', null, 'Connect your Freighter wallet. Freighter keeps your key — this page never sees it. Set Freighter to Testnet and hold a little test XLM and test dollars.'),
      buyerWalletPanel(cfg, () => paint()),
      h('p', { class: 'hint' }, 'This build connects Freighter; exchange support is not claimed. Sending test dollars to a contract needs a wallet that can sign Stellar contract calls.'),
      st.state === 'Empty'
        ? [
            h('div', { class: 'row gap wrap' },
              btn(
                'Pay the exact price — knock on the door',
                'btn btn-primary btn-big',
                'Knock on the door…',
                'pay-wallet',
                () => walletDo('knock', { pocket }, `You paid ${fmtAmount(st.price)}. The money now waits at the door until the owner accepts or refuses.`),
                !dealUsable || st.expired || !walletAddr,
              ),
            ),
            !walletAddr
              ? h('p', { class: 'hint' }, 'Connect Freighter to pay — or use a test account below.')
              : !dealUsable
                ? h('p', { class: 'hint' }, 'Paying stays off until the full deal text is in the link and matches this pocket.')
                : st.expired
                  ? h('p', { class: 'hint' }, 'The last day has passed. This pocket no longer takes payments.')
                  : h('p', { class: 'hint' }, 'One approval in Freighter: this deal fingerprint, the exact price, one payment per pocket.'),
          ]
        : null,
      st.state === 'Waiting'
        ? [
            h('div', { class: 'row gap wrap' },
              btn(
                'Take the money back (before acceptance)',
                'btn btn-primary',
                'Taking the money back…',
                'back-wallet',
                () => walletDo('back', { pocket }, 'The money went back to the buyer. Nothing was accepted and no note was written.'),
                !walletAddr || (walletAddr !== st.buyer && walletAddr !== st.owner),
              ),
            ),
            !walletAddr
              ? h('p', { class: 'hint' }, 'Connect Freighter as the buyer (or the owner) to take the waiting money back — or use a test account below.')
              : walletAddr !== st.buyer && walletAddr !== st.owner
                ? h('p', { class: 'hint' }, 'This wallet is neither the buyer nor the owner of this pocket, so it cannot take the money back.')
                : h('p', { class: 'hint' }, 'Until the owner accepts, the buyer or the owner can send the waiting money back. Nothing was accepted, so no note is written.'),
          ]
        : null,
      st.state === 'Accepted'
        ? callout('green', 'The owner accepted this payment', h('p', null, 'The contract wrote the dated note below once, and it can never change. A later flag does not rewrite it.'))
        : null,
      st.state === 'Returned'
        ? callout('gray', 'This pocket is closed', h('p', null, st.note ? 'The remainder went back to the buyer. The dated note stays exactly as it was.' : 'The money went back to the buyer. Nothing was accepted, so no note was written.'))
        : null,
      last && last.scope === 'wallet' ? resultView(last.result, cfg, last.okText) : null,
    );

    // --------------------------------------------------------- test actions
    const testCard = card(
      'Or pay as a test buyer (server signs)',
      testAccountNote(cfg, 'Test accounts signed by the KNOCK server so you can try the buyer side in one press. Not real people, not real wallets, not a real list.'),
      st.state === 'Empty'
        ? [
            st.expired ? callout('amber', 'The last day has passed', h('p', null, 'This pocket is closed for new payments.')) : null,
            h(
              'div',
              { class: 'test-account-list' },
              TEST_KEYS.map((k) =>
                h(
                  'div',
                  { class: 'test-account-row' },
                  h(
                    'div',
                    { class: 'test-account-info' },
                    h('strong', null, TEST_TITLES[k]),
                    ' ',
                    lookBadge(testLooks, k),
                    h('div', { class: 'hint' }, TEST_DESCRIPTIONS[k]),
                    h('code', { class: 'wrap small' }, cfg.testAccounts[k].publicKey),
                  ),
                  btn(
                    'Pay as this test buyer',
                    'btn',
                    'Knocking on the door…',
                    `pay-${k}`,
                    () => testDo('knock', k, `${TEST_TITLES[k]} paid ${fmtAmount(st.price)}. The money now waits at the door.`),
                    !dealUsable || st.expired,
                  ),
                ),
              ),
            ),
            h('p', { class: 'hint' }, 'The first use takes a few seconds longer, while your own test accounts are created.'),
          ]
        : null,
      st.state === 'Waiting' && st.buyer
        ? (() => {
            const matched: TestKey | 'owner' | null =
              TEST_KEYS.find((k) => cfg.testAccounts[k].publicKey === st.buyer) ||
              (st.buyer === cfg.testAccounts.owner.publicKey ? 'owner' : null);
            return [
              callout(
                'amber',
                'Money is waiting at the door',
                h('p', null, `${fmtAmount(st.price)} from `, h('code', { class: 'wrap' }, st.buyer), ' is waiting. Nothing is the owner’s until the owner accepts. The buyer or the owner can take it back before acceptance.'),
              ),
              matched
                ? h(
                    'div',
                    { class: 'row gap wrap' },
                    btn(
                      matched === 'owner' ? 'Take the money back as the test owner (refuse)' : `Take the money back as ${TEST_TITLES[matched]}`,
                      'btn btn-primary',
                      'Taking the money back…',
                      'back-test',
                      () => testDo('back', matched, 'The waiting money went back to the buyer. Nothing was accepted and no note was written.'),
                    ),
                  )
                : h('p', { class: 'hint' }, 'This buyer is not one of the test accounts. Take the money back with the buyer’s wallet.'),
            ];
          })()
        : null,
      st.state !== 'Empty' && st.state !== 'Waiting'
        ? h('p', { class: 'hint' }, 'One payment per pocket. This one is past waiting, so no test buyer action is left here.')
        : null,
      last && last.scope === 'test' ? resultView(last.result, cfg, last.okText) : null,
    );

    // ------------------------------------------------------------- note/proof
    const noteBlock = st.note ? [card('The dated note', noteCard(st.note))] : [];
    const proofRow = h(
      'div',
      { class: 'row gap wrap' },
      h('a', { href: proofLink(pocket, dealUsable ? dealParam : null), class: 'btn' }, 'Open proof page'),
      h('a', { href: '#/pockets', class: 'btn btn-ghost' }, 'Pockets'),
    );

    mount(
      root,
      h(
        'div',
        { class: 'page-head' },
        h('div', null, h('h1', null, 'Buyer page'), h('p', { class: 'lead' }, 'Check what you are buying, pay the exact price, or take your money back before the owner accepts.')),
        stateBadge(st.state, st.expired),
      ),
      realPocketCard(st.owner),
      dealCard,
      stateCard,
      unknownNote,
      unknownExtra,
      listCard,
      walletCard,
      testCard,
      ...noteBlock,
      proofRow,
      callout(
        'blue',
        'What is public — and what green really means',
        h('p', null, 'Public on-chain: the pocket address, owner, buyer once someone pays, amounts and times. The deal text and its secret never go on-chain.'),
        h('p', null, 'Green means “not on this list at this time”. It never means safe or clean. KNOCK cannot know money is stolen before someone reports it, and it cannot stop a freeze.'),
      ),
    );
  }

  mount(root, card('Buyer page', h('p', { class: 'loading' }, 'Reading the pocket…')));
  await load();
}
