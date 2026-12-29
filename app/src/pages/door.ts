// At the door (#/door/<pocket>?deal=<fragment>): the owner's page. Shows
// green / red / "list is old" and lets the owner accept, refuse, or accept
// anyway behind a clear second step, then spend or return what is left.
import type { ActionResult, Config, PocketRead } from '../api';
import { getPocket, testAction, testCreate } from '../api';
import { dealFingerprintHex, decodeDealFragment, encodeDealFragment, randomSecretHex, type Deal } from '../deal';
import { doorLink, payLink, proofLink, spendLink, type Route } from '../router';
import { findSavedDeal, rememberDeal } from '../saved';
import {
  addrAnchor,
  ago,
  callout,
  card,
  coinName,
  errorText,
  fmtAmount,
  fmtDate,
  fullUrl,
  h,
  kv,
  listIsFresh,
  listSummaryCard,
  linkBox,
  mount,
  noteCard,
  pocketProblem,
  resultView,
  setBusy,
  stateBadge,
} from '../ui';
import { connectedWallet, onWalletChange, testAccountNote, walletBar } from '../walletState';
import { walletAction } from '../wallet';
import { refreshListButton } from '../keeper';

const POCKET_RE = /^C[A-Z2-7]{55}$/;

export async function renderDoor(root: HTMLElement, route: Route, cfg: Config): Promise<void> {
  const pocket = route.parts[1] || '';
  if (!POCKET_RE.test(pocket)) {
    mount(
      root,
      callout(
        'red',
        'This owner link has no valid pocket address',
        h('p', null, 'An at-the-door link looks like #/door/<pocket address>?deal=<deal data>.'),
        h('p', null, h('a', { href: '#/new', class: 'btn btn-primary' }, 'Go to New deal')),
      ),
    );
    return;
  }

  const dealParam = route.query.get('deal');
  let linkDeal: Deal | null = null;
  let linkDealErr: string | null = null;
  if (dealParam) {
    try {
      linkDeal = decodeDealFragment(dealParam);
    } catch (e) {
      linkDealErr = errorText(e);
    }
  }

  let data: PocketRead | null = null;
  let loadErr: string | null = null;
  let sourceMode: 'test' | 'wallet' = 'test';
  let modeChosen = false;
  let last: { result: ActionResult; okText: string } | null = null;
  let confirmAcceptAnyway = false;
  let confirmReturn = false;
  let confirmUnknown = false;
  let confirmNotMine = false;
  let newDeal: { pocket: string; fragment: string } | null = null;

  /** Send the money back, then make the same deal again at a new address. */
  async function replaceDeal(old: Deal): Promise<void> {
    await act('back', {}, 'The money went back to the person who paid. No note was written.');
    if (!last?.result.ok) return;
    const deal: Deal = { ...old, secret: randomSecretHex() };
    const terms = { deal: dealFingerprintHex(deal), coin: deal.coin, price: deal.price, lastDay: deal.lastDay };
    const wallet = connectedWallet();
    const made = sourceMode === 'wallet' && wallet ? await walletAction('create', terms, wallet, cfg.networkPassphrase) : await testCreate(terms);
    if (made.ok && made.pocket) {
      rememberDeal(made.pocket, deal, made.txHash || made.hash);
      newDeal = { pocket: made.pocket, fragment: encodeDealFragment(deal) };
    } else {
      last = { result: made, okText: '' };
    }
    paint();
  }

  function newLinkCard(): HTMLElement | null {
    if (!newDeal) return null;
    return card(
      'Your new link is ready',
      linkBox('New buyer link', fullUrl(payLink(newDeal.pocket, newDeal.fragment)), 'Same deal, new address. Send it only to your buyer. The old link no longer takes payments.'),
      h('a', { href: doorLink(newDeal.pocket, newDeal.fragment), class: 'btn btn-primary', 'data-testid': 'new-door' }, 'Open the new door'),
    );
  }

  function notMyBuyer(deal: Deal): HTMLElement {
    return h(
      'div',
      { class: 'second-step' },
      h('h3', null, 'Not my buyer?'),
      h('p', { class: 'hint' }, 'Anyone who has the link can pay first, and a pocket takes only one payment.'),
      !confirmNotMine
        ? btn('Not my buyer…', 'btn', 'Opening…', 'not-mine-open', async () => {
            confirmNotMine = true;
            paint();
          })
        : h(
            'div',
            { class: 'stack-sm' },
            h('p', null, 'This sends the money back to the person who paid, and makes a new link with the same deal text.'),
            btn('Send it back and make a new link', 'btn btn-primary', 'Sending it back, then making a new link…', 'not-mine-confirm', () => replaceDeal(deal)),
          ),
    );
  }

  async function load(): Promise<void> {
    try {
      const r = await getPocket(pocket);
      data = r;
      loadErr = null;
    } catch (e) {
      loadErr = errorText(e);
    }
    paint();
  }

  async function act(action: string, params: Record<string, unknown>, okText: string): Promise<void> {
    if (!data) return;
    confirmAcceptAnyway = false;
    confirmReturn = false;
    confirmUnknown = false;
    try {
      if (sourceMode === 'test') {
        const r = await testAction({ action, account: action === 'back' ? 'owner' : undefined, pocket, ...params });
        last = { result: r, okText };
      } else {
        const w = connectedWallet();
        if (!w) {
          last = { result: { ok: false, error: { message: 'Connect your Varial wallet first (set it to Testnet), or choose the test owner account.' } }, okText };
        } else if (w !== data.status.owner) {
          last = { result: { ok: false, error: { message: 'The connected Varial wallet is not the owner of this pocket. Connect the owner wallet or choose the test owner account.' } }, okText };
        } else {
          const r = await walletAction(action, { pocket, ...params }, w, cfg.networkPassphrase);
          last = { result: r, okText };
        }
      }
    } catch (e: any) {
      last = { result: { ok: false, error: { message: errorText(e) } }, okText };
    }
    await load();
  }

  function btn(
    label: string,
    cls: string,
    busyText: string,
    testid: string,
    fn: () => Promise<void>,
    disabled = false,
  ): HTMLButtonElement {
    const b = h('button', { type: 'button', class: cls, disabled, 'data-testid': testid, 'data-busy': busyText }, label);
    b.addEventListener('click', async () => {
      setBusy(b, true, busyText);
      try {
        await fn();
      } catch (e: any) {
        last = { result: { ok: false, error: { message: errorText(e) } }, okText: '' };
        paint();
      } finally {
        setBusy(b, false);
      }
    });
    return b;
  }

  function paint(): void {
    if (loadErr || !data) {
      mount(
        root,
        // What already happened must not disappear because a later read failed.
        last ? resultView(last.result, cfg, last.okText) : null,
        newLinkCard(),
        card(
          'At the door',
          pocketProblem(loadErr || 'no data'),
          h('div', { class: 'row gap wrap' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'try-again', onclick: () => void load() }, 'Try again'), h('a', { href: '#/pockets', class: 'btn' }, 'Pockets'), h('a', { href: '#/new', class: 'btn' }, 'New deal')),
        ),
      );
      return;
    }

    const st = data.status;
    const now = data.now;
    const saved = findSavedDeal(pocket);
    const walletAddr = connectedWallet();
    if (!modeChosen) {
      sourceMode = walletAddr && walletAddr === st.owner ? 'wallet' : 'test';
      modeChosen = true;
    }

    // Work out which deal text to show. Only text that matches the fingerprint
    // fixed in the pocket contract is ever shown as "the deal".
    let displayDeal: Deal | null = null;
    let dealSource: 'link' | 'saved' | null = null;
    let showMismatch = false;
    if (dealParam) {
      if (linkDeal) {
        const fp = dealFingerprintHex(linkDeal);
        if (fp === st.deal && linkDeal.price === st.price && linkDeal.coin === st.coin && linkDeal.lastDay === st.last_day) {
          displayDeal = linkDeal;
          dealSource = 'link';
        } else {
          showMismatch = true;
        }
      }
    } else if (saved) {
      const fp = dealFingerprintHex(saved.deal);
      if (fp === st.deal && saved.deal.price === st.price && saved.deal.coin === st.coin && saved.deal.lastDay === st.last_day) {
        displayDeal = saved.deal;
        dealSource = 'saved';
      }
    }
    const activeFragment = displayDeal ? (dealSource === 'link' ? dealParam : saved ? saved.fragment : null) : null;

    // ------------------------------------------------------------ deal card
    const chainRows: [string, any][] = [
      ['Price fixed in the contract', fmtAmount(st.price)],
      ['Coin', h('code', { class: 'wrap' }, st.coin)],
      ['Last day', fmtDate(st.last_day)],
      ['Deal fingerprint in the contract', h('code', { class: 'wrap' }, st.deal)],
    ];
    let dealCard: HTMLElement;
    if (displayDeal) {
      dealCard = card(
        `The deal${dealSource === 'saved' ? ' (remembered in this browser)' : ''}`,
        h('div', { class: 'deal-what', 'data-testid': 'door-deal-what' }, displayDeal.what),
        kv([
          ['Price (exact)', fmtAmount(st.price)],
          ['Coin', h('span', null, `${coinName(cfg, st.coin)} · `, h('code', { class: 'wrap' }, st.coin))],
          ['Last day', fmtDate(st.last_day)],
          ['Deal fingerprint', h('code', { class: 'wrap' }, st.deal)],
        ]),
        callout(
          'green',
          'The deal text matches the fingerprint in the pocket contract',
          h('p', null, 'Only the fingerprint is on-chain. This text came from the link after #, along with the secret hashed into it.'),
        ),
      );
    } else if (showMismatch) {
      dealCard = card(
        'The deal',
        callout(
          'red',
          'The deal text in this link does NOT match this pocket',
          h('p', null, 'Do not trust the text in this link. The rows below are read straight from the pocket contract, and accepting or refusing always uses that fingerprint.'),
        ),
        kv(chainRows),
        callout('red', 'Text in the untrusted link (not shown as the deal)', h('p', null, h('code', { class: 'wrap' }, linkDeal?.what || '—'))),
      );
    } else if (linkDealErr) {
      dealCard = card(
        'The deal',
        callout('red', 'The deal data in this link is damaged', h('p', null, linkDealErr)),
        kv(chainRows),
        h('p', { class: 'hint' }, 'You can still accept or refuse: the contract checks the fingerprint fixed in the pocket. To see the deal text, open the full link the seller sent you.'),
      );
    } else {
      dealCard = card(
        'The deal',
        callout(
          'amber',
          'Deal text is not in this link',
          h('p', null, 'You can still accept or refuse — the contract checks the fingerprint fixed in the pocket. The text lives only in the buyer and owner links, and this browser has no saved copy.'),
        ),
        kv(chainRows),
      );
    }

    // ----------------------------------------------------------- state card
    const rows: [string, any][] = [
      ['Pocket contract', h('code', { class: 'wrap' }, pocket)],
      ['Owner', addrAnchor(cfg, st.owner)],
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
    if (BigInt(st.taken_back) > 0n) rows.push(['Taken back by the coin’s issuer', h('strong', { class: 'red-text' }, fmtAmount(st.taken_back))]);
    if (BigInt(st.unknown) > 0n) rows.push(['Sender unknown (extra / pushed money)', fmtAmount(st.unknown)]);
    const stateCard = card('This pocket', kv(rows));

    const unknownNote =
      BigInt(st.taken_back) > 0n
        ? callout(
            'red',
            'Taken back by the coin’s issuer',
            h('p', null, `${fmtAmount(st.taken_back)} was taken back by the coin’s issuer, so the pocket holds less than its record says. The note stays unchanged. Spending uses the actual balance.`),
          )
        : null;

    const fresh = listIsFresh(data.list, now);
    const flagged = Boolean(data.look && data.look.flagged);
    const lookCard = st.buyer
      ? card(
          'The list check for this buyer',
          data.look
            ? listSummaryCard(data.look, data.list, now)
            : callout('amber', 'List data is not usable', h('p', null, 'The list answer could not be read, so a plain accept is refused.')),
          h('p', { class: 'hint' }, 'A made-up test list run by three keepers. Two must agree to flag or unflag; a warning ends by itself unless two renew it. Keepers cannot move money, open pockets or change notes.'),
        )
      : null;

    // ----------------------------------------------------------- owner card
    const walletIsOwner = Boolean(walletAddr && walletAddr === st.owner);
    const authCard = card(
      'Who is acting as owner?',
      h(
        'div',
        { class: 'auth-modes' },
        h(
          'label',
          { class: `auth-mode${sourceMode === 'test' ? ' is-picked' : ''}` },
          h('input', {
            type: 'radio',
            name: 'owner-source',
            value: 'test',
            checked: sourceMode === 'test',
            'data-testid': 'door-source-test',
            onchange: () => {
              sourceMode = 'test';
              paint();
            },
          }),
          h('span', null, h('strong', null, 'Test owner account'), ' — server signs'),
          h('code', { class: 'wrap small' }, cfg.testAccounts.owner.publicKey),
        ),
        h(
          'label',
          { class: `auth-mode${sourceMode === 'wallet' ? ' is-picked' : ''}` },
          h('input', {
            type: 'radio',
            name: 'owner-source',
            value: 'wallet',
            checked: sourceMode === 'wallet',
            'data-testid': 'door-source-wallet',
            onchange: () => {
              sourceMode = 'wallet';
              paint();
            },
          }),
          h('span', null, h('strong', null, 'My Varial wallet (formerly Freighter)'), ' — you sign in Varial (set it to Testnet)'),
        ),
      ),
      sourceMode === 'wallet'
        ? [
            walletBar(),
            walletAddr && !walletIsOwner
              ? callout('red', 'This wallet is not the owner', h('p', null, `The connected wallet is ${walletAddr}. The owner of this pocket is ${st.owner}. Owner actions below will not go through until the owner wallet is connected, or choose the test owner account.`))
              : !walletAddr
                ? h('p', { class: 'hint' }, 'Connect the owner’s Varial wallet to unlock owner actions.')
                : h('p', { class: 'hint' }, 'This is the owner wallet. Varial asks you to approve each owner action.'),
          ]
        : [
            testAccountNote(cfg, 'Your test owner is signed by the KNOCK server for demos. Never send real money to it.'),
            st.owner !== cfg.testAccounts.owner.publicKey
              ? callout('amber', 'This pocket belongs to someone else', h('p', null, 'Your test owner is not the owner of this pocket, so accepting, refusing and spending will not work from this browser.'))
              : null,
          ],
    );

    // ------------------------------------------------------- action panels
    const actionBlocks: HTMLElement[] = [];

    if (st.state === 'Waiting') {
      const canAcceptAnyway = fresh && !st.expired && flagged && Boolean(data.look);
      const buyerLink = activeFragment ? fullUrl(payLink(pocket, activeFragment)) : null;
      actionBlocks.push(
        card(
          'Money is waiting at the door',
          callout(
            'amber',
            'Nothing is yours until you accept',
            h('p', null, `${fmtAmount(st.price)} from `, h('code', { class: 'wrap' }, st.buyer || '—'), ' is waiting. You can accept, refuse (send it back to the buyer), or take no action — the buyer can take it back until you accept.'),
          ),
          !fresh
            ? callout('amber', 'List is old', h('p', null, 'The list was last confirmed more than an hour ago (or has no usable version). Accept is refused with “list is old” until a keeper confirms the list is fresh. Refusing still works.'), refreshListButton(load))
            : null,
          st.expired
            ? callout('amber', 'Past the last day', h('p', null, 'The last day has passed. An unpaid pocket closes: accepting is refused and the buyer can take the money back. Refusing returns it now.'))
            : null,
          fresh ? h('p', { class: 'hint', 'data-testid': 'list-age' }, `The warning list was confirmed ${ago(data.list.confirmed, now)}.`) : null,
          flagged
            ? callout('red', 'This buyer is on the test list', h('p', null, `Reason code ${data.look?.reason}. A plain Accept will be refused by the contract. You may still refuse and return the money. Accepting anyway is possible only behind the second step below, and the note will record the warning forever.`))
            : null,
          h(
            'div',
            { class: 'row gap wrap' },
            btn('Accept the payment', 'btn btn-primary btn-big', 'Accepting…', 'door-accept', () =>
              act('open', { evenIfFlagged: false }, 'Payment accepted. The dated note is written and can never change.'),
            ),
            btn('Refuse and return it to the buyer', 'btn', 'Returning it to the buyer…', 'door-refuse', () =>
              act('back', {}, 'Refused. The waiting money went back to the buyer. No note was written.'),
            ),
          ),
          h('p', { class: 'hint' }, 'Accept checks list freshness and the deal fingerprint, then writes the note with Stellar’s time. Refuse sends the waiting money back to the buyer — and only to the buyer.'),
          flagged
            ? h(
                'div',
                { class: 'second-step' },
                h('h3', null, 'Second step: accept anyway (only overrides the list warning)'),
                !canAcceptAnyway
                  ? h('p', { class: 'hint' }, 'Accept anyway is not available right now: it cannot override an old list or a past last day. Refusing still works.')
                  : !confirmAcceptAnyway
                    ? h(
                        'div',
                        { class: 'row gap wrap' },
                        btn('Accept anyway…', 'btn btn-warn', 'Opening second step…', 'door-accept-anyway-open', async () => {
                          confirmAcceptAnyway = true;
                          paint();
                        }),
                      )
                    : h(
                        'div',
                        { class: 'stack-sm' },
                        callout(
                          'red',
                          'Are you sure? This writes a permanent warning into the note',
                          h('p', null, 'The buyer is on the test list. If you accept anyway, the note says a warning was shown and that you accepted anyway. The note can never be changed or rewritten, even if the buyer is later unflagged.'),
                        ),
                        h(
                          'div',
                          { class: 'row gap wrap' },
                          btn('Yes, accept anyway and write the warned note', 'btn btn-danger', 'Accepting anyway…', 'door-accept-anyway-confirm', () =>
                            act('open', { evenIfFlagged: true }, 'Accepted anyway. The note records that a warning was shown and that you accepted anyway.'),
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              class: 'btn btn-ghost',
                              onclick: () => {
                                confirmAcceptAnyway = false;
                                paint();
                              },
                            },
                            'Cancel',
                          ),
                        ),
                      ),
              )
            : null,
          displayDeal ? notMyBuyer(displayDeal) : null,
          buyerLink
            ? linkBox('Buyer link (share this with the buyer)', buyerLink, 'The buyer sees the deal, pays, or takes the money back before you accept. The part after # carries the deal text and secret.')
            : null,
        ),
      );
    }

    if (st.state === 'Empty') {
      const buyerLink = activeFragment ? fullUrl(payLink(pocket, activeFragment)) : null;
      actionBlocks.push(
        card(
          'Nothing at the door yet',
          h('p', null, 'No payment has arrived. Share the buyer link with the buyer. When they pay the exact price, the money waits here until you accept or refuse.'),
          buyerLink
            ? linkBox('Buyer link (share this with the buyer)', buyerLink, 'The part after # carries the deal text and secret; browsers do not send it to the server.')
            : h('p', { class: 'hint' }, 'Open the full owner link (with the deal data after #) or create the deal on this device to get the buyer link.'),
        ),
      );
    }

    if (st.state === 'Returned') {
      actionBlocks.push(
        card(
          'This pocket is closed',
          h('p', null, st.note
            ? 'The remainder went back to the buyer. The dated note stays exactly as it was.'
            : 'The money went back to the buyer. Nothing was accepted, so no note was written.'),
        ),
      );
    }

    if (st.note) {
      actionBlocks.push(card('The dated note', noteCard(st.note)));
    }

    if (st.state === 'Accepted' && st.note) {
      const known = st.note.from.kind === 'known';
      const returnable = known ? (BigInt(st.left) < BigInt(st.real) ? BigInt(st.left) : BigInt(st.real)) : 0n;
      const canPayNow = !known || (fresh && Boolean(data.look) && !flagged);
      actionBlocks.push(
        card(
          'Accepted money — spend it or return what is left',
          !known
            ? callout(
                'amber',
                'Sender unknown',
                h('p', null, 'This money was pushed straight to the pocket address (or was extra above the price). The note says “sender unknown” forever. There is no buyer to check against the list and no address to return it to.'),
              )
            : null,
          known && flagged
            ? callout(
                'red',
                'Spending is stopped while this buyer is on the test list',
                h('p', null, 'The note stays unchanged. Other pockets with other buyers still work. You can still return what is left to the buyer — this works even while flagged.'),
              )
            : null,
          known && !fresh
            ? callout('amber', 'List is old — spending is refused', h('p', null, 'Spending is refused until a keeper confirms the list is fresh. Returning what is left to the buyer still works.'), refreshListButton(load))
            : null,
          unknownNote,
          BigInt(st.unknown) > 0n && st.note.from.kind === 'known'
            ? callout('amber', 'Extra money above the price — sender unknown', h('p', null, `${fmtAmount(st.unknown)} is more than the recorded payment. It is never counted as the buyer’s payment. It is shown as “sender unknown”.`))
            : null,
          h(
            'div',
            { class: 'row gap wrap' },
            h('a', { href: spendLink(pocket), class: 'btn btn-primary' }, canPayNow ? 'Spend from this pocket' : 'Open Spend page (spending is refused now)'),
          ),
          known
            ? returnable > 0n
              ? !confirmReturn
                ? h(
                    'div',
                    { class: 'second-step' },
                    h('h3', null, `Return ${fmtAmount(returnable.toString())} to the buyer`),
                    h('p', { class: 'hint' }, 'Sends what is left to the buyer and closes the pocket. Works even when the buyer is flagged or the list is old. The note stays unchanged. This cannot be undone.'),
                    h(
                      'div',
                      { class: 'row gap wrap' },
                      btn('Return what is left…', 'btn', 'Opening second step…', 'door-return-open', async () => {
                        confirmReturn = true;
                        paint();
                      }),
                    ),
                  )
                : h(
                    'div',
                    { class: 'second-step' },
                    callout('amber', 'Confirm: return and close this pocket?', h('p', null, `This sends ${fmtAmount(returnable.toString())} to the buyer and closes the pocket. The note stays unchanged. It cannot be undone.`)),
                    h(
                      'div',
                      { class: 'row gap wrap' },
                      btn('Yes, return it to the buyer', 'btn btn-primary', 'Returning to the buyer…', 'door-return-confirm', () =>
                        act('return', {}, 'What was left went back to the buyer. The pocket is closed and the note stayed unchanged.'),
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'btn btn-ghost',
                          onclick: () => {
                            confirmReturn = false;
                            paint();
                          },
                        },
                        'Cancel',
                      ),
                    ),
                  )
              : h('p', { class: 'hint' }, 'Nothing is left to return.')
            : h('p', { class: 'hint' }, 'Money accepted as “sender unknown” cannot be returned: there is no address to send it to.'),
        ),
      );
    }

    // Money pushed straight to the address with no buyer payment / no note.
    const canAcceptUnknown = (st.state === 'Empty' || (st.state === 'Returned' && !st.note)) && BigInt(st.real) > 0n;
    if (canAcceptUnknown) {
      actionBlocks.push(
        card(
          'Money pushed straight to this address — sender unknown',
          callout(
            'amber',
            'There is no trusted sender',
            h('p', null, `The pocket holds ${fmtAmount(st.real)}, but nobody knocked and no buyer is recorded. A contract is not told who sent coins straight in, so the sender can never be known.`),
            h('p', null, 'You may accept it, but the note will say “sender unknown” forever. It cannot be returned (there is no address) and it is never checked against the list.'),
          ),
          !confirmUnknown
            ? h(
                'div',
                { class: 'row gap wrap' },
                btn('Accept unknown money…', 'btn btn-warn', 'Opening second step…', 'door-unknown-open', async () => {
                  confirmUnknown = true;
                  paint();
                }),
              )
            : h(
                'div',
                { class: 'second-step' },
                callout('red', 'Accept as “sender unknown”?', h('p', null, `This writes a note for ${fmtAmount(st.real)} that says sender unknown, with no buyer address and no list check. It can never be changed.`)),
                h(
                  'div',
                  { class: 'row gap wrap' },
                  btn('Yes, accept as sender unknown', 'btn btn-danger', 'Accepting unknown money…', 'door-unknown-confirm', () =>
                    act('accept_unknown', {}, 'Accepted. The note says “sender unknown” and can never be changed.'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-ghost',
                      onclick: () => {
                        confirmUnknown = false;
                        paint();
                      },
                    },
                    'Cancel',
                  ),
                ),
              ),
        ),
      );
    }

    // Extra pushed money when a known buyer's payment is waiting/accepted is
    // labelled here too so it is never mistaken for the buyer's payment.
    if (
      BigInt(st.unknown) > 0n &&
      st.state !== 'Accepted' &&
      !(st.state === 'Returned' && !st.note && BigInt(st.real) > 0n)
    ) {
      // Shown in the state card rows already; add one clear sentence.
      actionBlocks.push(
        callout(
          'amber',
          'Extra money above the price — sender unknown',
          h('p', null, `${fmtAmount(st.unknown)} is sitting in this pocket beyond what is recorded. It is never counted as the buyer’s payment and cannot be spent. It is shown as “sender unknown”.`),
        ),
      );
    }

    // ------------------------------------------------------------- assemble
    const topResult = last ? resultView(last.result, cfg, last.okText) : null;
    // Prefer the transaction that just went through, then the one that created the pocket.
    const proofTx = (last?.result.ok && (last.result.txHash || last.result.hash)) || saved?.tx || null;
    const linksRow = h(
      'div',
      { class: 'row gap wrap' },
      h('a', { href: proofLink(pocket, activeFragment, proofTx), class: 'btn' }, 'Open proof page'),
      h('a', { href: spendLink(pocket), class: 'btn btn-ghost' }, 'Spend page'),
      h('a', { href: doorLink(pocket, activeFragment), class: 'btn btn-ghost' }, 'Reload this page'),
      h('a', { href: '#/pockets', class: 'btn btn-ghost' }, 'All pockets'),
    );

    mount(
      root,
      h(
        'div',
        { class: 'page-head' },
        h('div', null, h('h1', null, 'At the door'), h('p', { class: 'lead' }, 'Money waits here until you say yes. Check the deal, the list and the buyer — then accept or refuse.')),
        stateBadge(st.state, st.expired),
      ),
      topResult,
      newLinkCard(),
      actionBlocks[0] || null,
      dealCard,
      lookCard,
      stateCard,
      unknownNote,
      authCard,
      ...actionBlocks.slice(1),
      h(
        'div',
        { class: 'card card-quiet' },
        h('h2', { class: 'card-title' }, 'Pocket links'),
        linksRow,
        saved?.tx ? h('p', { class: 'hint' }, 'Create transaction: ', h('a', { href: `${cfg.explorer}/tx/${saved.tx}`, target: '_blank', rel: 'noopener noreferrer', class: 'tx-link' }, saved.tx)) : null,
      ),
      callout(
        'blue',
        'What the list can and cannot tell you',
        h('p', null, 'Green means “not on this list at this time”. It never means safe or clean. KNOCK cannot know money is stolen before someone reports it, and it cannot stop a freeze. Three keepers run the test list; two must agree. Keepers cannot move money, open pockets or change notes.'),
        h('p', null, 'Public on-chain: the pocket address, owner, buyer, amounts and times. The deal text and its secret are not on-chain.'),
      ),
    );
  }

  const off = onWalletChange(() => paint());
  window.addEventListener('hashchange', off, { once: true });

  mount(root, card('At the door', h('p', { class: 'loading' }, 'Reading the pocket…')));
  await load();
}
