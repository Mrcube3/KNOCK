// Pockets page (#/pockets): the owner's pockets, paged by the factory
// contract. Each payment lives at its own address; this page shows what is
// left, any warning, and links to the door / spend / proof pages.
import type { Config, PocketListItem, PocketPage } from '../api';
import { getPockets } from '../api';
import { doorLink, proofLink, payLink, spendLink, type Route } from '../router';
import { findSavedDeal, forgetSavedDeals, getSavedDeals } from '../saved';
import {
  badge,
  callout,
  card,
  errorText,
  fmtAmount,
  fmtDate,
  fmtDollars,
  h,
  kv,
  listIsFresh,
  mount,
  short,
  stateBadge,
} from '../ui';
import { connectedWallet, onWalletChange, walletBar } from '../walletState';

const PAGE_SIZE = 10;

function listChip(look: { flagged: boolean; reason: number } | null, list: { version: number; confirmed: number }, now: number): HTMLElement | null {
  if (!look) return null;
  if (!listIsFresh(list, now)) return badge('amber', 'list is old for this buyer');
  if (look.flagged) return badge('red', `buyer on the test list (reason ${look.reason})`);
  return badge('green', 'buyer not on this list at this time');
}

function pocketCard(item: PocketListItem, cfg: Config, list: { version: number; confirmed: number }, now: number): HTMLElement {
  const st = item.status;
  const saved = findSavedDeal(item.pocket);
  const frag = saved?.fragment || null;
  const title = saved ? saved.deal.what : `Pocket ${short(item.pocket)}`;
  const warning = listChip(item.look, list, now);

  const rows: [string, any][] = [
    ['Pocket contract', h('code', { class: 'wrap' }, item.pocket)],
    ['Price fixed at creation', fmtAmount(st.price)],
    ['Recorded for the buyer (left)', fmtAmount(st.left)],
    ['Real balance', fmtAmount(st.real)],
    ['Spent', fmtAmount(st.spent)],
    ['Returned', fmtAmount(st.returned)],
  ];
  if (st.note) {
    rows.push(['Accepted (Stellar time)', fmtDate(st.note.accepted)]);
    rows.push(['From', st.note.from.kind === 'unknown' ? h('strong', null, 'sender unknown') : h('code', { class: 'wrap' }, st.note.from.address || '—')]);
    rows.push(['Note warning', st.note.warned ? (st.note.accepted_anyway ? 'warning shown — owner accepted anyway' : 'warning shown') : 'none']);
  }
  if (BigInt(st.taken_back) > 0n) rows.push(['Taken back by the coin’s issuer', h('strong', { class: 'red-text' }, fmtAmount(st.taken_back))]);
  if (BigInt(st.unknown) > 0n) rows.push(['Sender unknown (extra / pushed money)', fmtAmount(st.unknown)]);

  const links = h(
    'div',
    { class: 'row gap wrap' },
    h('a', { href: doorLink(item.pocket, frag), class: 'btn btn-small' }, 'At the door'),
    st.state === 'Accepted' && BigInt(st.left) > 0n
      ? h('a', { href: spendLink(item.pocket), class: 'btn btn-small btn-primary' }, `Spend (${fmtDollars(st.left)} left)`)
      : null,
    h('a', { href: proofLink(item.pocket, frag, saved?.tx), class: 'btn btn-small' }, 'Proof'),
    frag ? h('a', { href: payLink(item.pocket, frag), class: 'btn btn-small btn-ghost' }, 'Buyer page') : null,
  );

  return h(
    'article',
    { class: 'pocket-card', 'data-testid': 'pocket-card' },
    h(
      'div',
      { class: 'pocket-head' },
      h('h3', null, title),
      h('div', { class: 'row gap wrap' }, stateBadge(st.state, st.expired), warning, st.state === 'Waiting' ? badge('amber', 'money waiting') : null),
    ),
    st.state === 'Empty' && BigInt(st.real) === 0n
      ? h('p', { class: 'hint' }, 'Empty — no payment yet.')
      : kv(rows),
    st.state === 'Waiting'
      ? h('p', { class: 'hint' }, 'Money is waiting at the door. It is not the owner’s until the owner accepts. The buyer or owner can still send it back.')
      : null,
    st.state === 'Accepted' && st.note && st.note.from.kind === 'known'
      ? h('p', { class: 'hint' }, 'Each accepted payment lives alone at this address. A later flag stops spending from this pocket only; the note stays unchanged.')
      : null,
    links,
    !frag
      ? h('p', { class: 'hint' }, 'The deal text is not on-chain and this browser has no saved copy for this pocket. The links still work; open a full link from the seller to see the deal text.')
      : null,
  );
}

export async function renderPockets(root: HTMLElement, _route: Route, cfg: Config): Promise<void> {
  let mode: 'test' | 'wallet' = connectedWallet() ? 'wallet' : 'test';
  let page = 0;
  let data: PocketPage | null = null;
  let loadErr: string | null = null;
  let loading = false;
  let confirmForget = false;

  function ownerAddress(): string | null {
    if (mode === 'test') return cfg.testAccounts.owner.publicKey;
    return connectedWallet();
  }

  async function load(): Promise<void> {
    const owner = ownerAddress();
    if (!owner) {
      data = null;
      loadErr = null;
      paint();
      return;
    }
    loading = true;
    paint();
    try {
      const r = await getPockets(owner, page, PAGE_SIZE);
      // If this page became empty because a filter changed, step back once.
      if (r.items.length === 0 && page > 0 && r.total > 0) {
        page = Math.max(0, Math.ceil(r.total / Math.max(1, r.page_size || PAGE_SIZE)) - 1);
        const again = await getPockets(owner, page, PAGE_SIZE);
        data = again;
      } else {
        data = r;
      }
      loadErr = null;
    } catch (e) {
      loadErr = errorText(e);
      data = null;
    }
    loading = false;
    paint();
  }

  function paint(): void {
    const savedCount = getSavedDeals().length;
    const owner = ownerAddress();

    const modeCard = card(
      'Whose pockets?',
      h(
        'div',
        { class: 'auth-modes' },
        h(
          'label',
          { class: `auth-mode${mode === 'wallet' ? ' is-picked' : ''}` },
          h('input', {
            type: 'radio',
            name: 'pockets-source',
            value: 'wallet',
            checked: mode === 'wallet',
            'data-testid': 'pockets-source-wallet',
            onchange: () => {
              mode = 'wallet';
              page = 0;
              void load();
            },
          }),
          h('span', null, h('strong', null, 'My Freighter wallet'), ' — you sign; testnet only'),
        ),
        h(
          'label',
          { class: `auth-mode${mode === 'test' ? ' is-picked' : ''}` },
          h('input', {
            type: 'radio',
            name: 'pockets-source',
            value: 'test',
            checked: mode === 'test',
            'data-testid': 'pockets-source-test',
            onchange: () => {
              mode = 'test';
              page = 0;
              void load();
            },
          }),
          h('span', null, h('strong', null, 'Throwaway test owner account'), ' — server signs; testnet only'),
        ),
      ),
      mode === 'wallet' ? walletBar() : h('p', { class: 'hint' }, 'Owner address: ', h('code', { class: 'wrap' }, cfg.testAccounts.owner.publicKey)),
    );

    const savedCard = card(
      'Deal links saved in this browser',
      h(
        'p',
        null,
        savedCount === 0
          ? 'No deals from this browser are saved. The deal text and secret live only in the links, never on-chain. Open a full link from the seller to see the deal text here.'
          : `${savedCount} deal link${savedCount === 1 ? '' : 's'} created on this browser ${savedCount === 1 ? 'is' : 'are'} remembered locally so the cards below can offer full links. Nothing is sent to the server.`,
      ),
      savedCount > 0
        ? !confirmForget
          ? h(
              'div',
              { class: 'row gap wrap' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-small btn-ghost',
                  onclick: () => {
                    confirmForget = true;
                    paint();
                  },
                },
                'Forget saved deal links…',
              ),
            )
          : h(
              'div',
              { class: 'row gap wrap' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-small btn-danger',
                  'data-testid': 'forget-saved-confirm',
                  onclick: () => {
                    forgetSavedDeals();
                    confirmForget = false;
                    paint();
                  },
                },
                `Yes, forget ${savedCount} saved link${savedCount === 1 ? '' : 's'} on this browser`,
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-small btn-ghost',
                  onclick: () => {
                    confirmForget = false;
                    paint();
                  },
                },
                'Cancel',
              ),
              h('p', { class: 'hint' }, 'Once forgotten, the deal text cannot be recovered on this device unless you still have a link. The chain keeps the fingerprint and notes.'),
            )
        : null,
    );

    // ------------------------------------------------------------- results
    let body: HTMLElement[] = [];
    if (loading) {
      body = [card(null, h('p', { class: 'loading' }, 'Reading pockets from Stellar testnet…'))];
    } else if (mode === 'wallet' && !connectedWallet()) {
      body = [
        card(
          null,
          callout('amber', 'Connect Freighter to see your pockets', h('p', null, 'Connect the owner wallet above (set Freighter to Testnet), or switch to the throwaway test owner account.')),
        ),
      ];
    } else if (loadErr) {
      body = [
        card(
          null,
          callout('red', 'Could not read pockets from testnet', h('p', null, loadErr)),
          h('button', { type: 'button', class: 'btn', onclick: () => void load() }, 'Try again'),
        ),
      ];
    } else if (data) {
      const list = data.list;
      const fresh = listIsFresh(list, data.now);
      const totalPages = Math.max(1, Math.ceil(data.total / Math.max(1, data.page_size || PAGE_SIZE)));
      const head = card(
        `Pockets of ${short(owner || '', 6)}`,
        h(
          'p',
          null,
          data.total === 0
            ? 'No pockets for this account yet. Create a deal to make the first one.'
            : `${data.total} pocket${data.total === 1 ? '' : 's'} in total · page ${data.page + 1} of ${totalPages} · each pocket is a separate contract address.`,
        ),
        h(
          'p',
          { class: 'hint' },
          `Test list version ${list.version}, last confirmed ${fmtDate(list.confirmed)}. `,
          fresh ? 'Fresh (within one hour).' : 'OLD — accepting or spending is refused until a keeper confirms the list is fresh.',
        ),
        !fresh
          ? callout('amber', 'The test list is old', h('p', null, 'No pocket can accept or spend for a known buyer right now. Returning what is left to the buyer still works. A keeper must confirm the list again.'))
          : null,
        h(
          'div',
          { class: 'row gap wrap' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-small',
              disabled: data.page === 0,
              onclick: () => {
                page = Math.max(0, data!.page - 1);
                void load();
              },
            },
            'Previous page',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-small',
              disabled: data.page + 1 >= totalPages,
              onclick: () => {
                page = data!.page + 1;
                void load();
              },
            },
            'Next page',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-small btn-ghost',
              onclick: () => void load(),
            },
            'Refresh',
          ),
          h('a', { href: '#/', class: 'btn btn-small btn-primary' }, 'New deal'),
        ),
      );
      body = [
        head,
        ...(data.items.length
          ? data.items.map((item) => pocketCard(item, cfg, list, data!.now))
          : [card(null, h('p', { class: 'hint' }, 'This page is empty.'))]),
      ];
    }

    mount(
      root,
      h(
        'div',
        { class: 'page-head' },
        h('div', null, h('h1', null, 'Pockets'), h('p', { class: 'lead' }, 'Every accepted payment lives alone at its own address. See what is left and any warning.')),
      ),
      modeCard,
      savedCard,
      ...body,
      callout(
        'blue',
        'Remember what green means',
        h('p', null, 'Green means “not on this list at this time”. It never means safe or clean. The list is a made-up test list run by three keepers on testnet; two must agree to flag or unflag. Keepers cannot move money, open pockets or change notes. A later flag stops spending from that one pocket only and never rewrites its note.'),
      ),
    );
  }

  const off = onWalletChange(() => {
    if (mode === 'wallet') {
      page = 0;
      void load();
    }
  });
  window.addEventListener('hashchange', off, { once: true });

  await load();
}
