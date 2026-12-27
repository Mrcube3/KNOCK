// New deal page (#/ and #/new): price, coin, what is sold, last day.
// Creates one pocket contract for the owner on Stellar testnet and builds the
// links. The deal text and secret stay in the link fragment (after #).
import type { Config } from '../api';
import { testCreate } from '../api';
import { dealFingerprintHex, encodeDealFragment, randomSecretHex, type Deal } from '../deal';
import { payLink, doorLink, proofLink, type Route } from '../router';
import { rememberDeal } from '../saved';
import {
  addrAnchor,
  callout,
  card,
  errorText,
  fullUrl,
  h,
  linkBox,
  mount,
  parseDollars,
  resultView,
  setBusy,
  txAnchor,
} from '../ui';
import { connectedWallet, walletBar } from '../walletState';
import { walletAction } from '../wallet';

function localDateTimeValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function demoLinkRow(cfg: Config, label: string, pocket: string, paths: Record<string, string>, txs: { label: string; hash: string }[]): HTMLElement {
  const pageLinks: HTMLElement[] = [];
  if (paths.buyer) pageLinks.push(h('a', { href: paths.buyer, class: 'btn btn-small' }, 'Buyer page'));
  if (paths.door) pageLinks.push(h('a', { href: paths.door, class: 'btn btn-small' }, 'At the door'));
  if (paths.proof) pageLinks.push(h('a', { href: paths.proof, class: 'btn btn-small' }, 'Proof'));
  return h(
    'li',
    { class: 'demo-row' },
    h('div', { class: 'demo-title' }, label),
    h('div', { class: 'row gap wrap' }, pageLinks),
    h('div', { class: 'row gap wrap small' }, h('span', { class: 'muted' }, 'Pocket '), h('code', { class: 'wrap' }, pocket)),
    txs.length
      ? h(
          'div',
          { class: 'row gap wrap small' },
          h('span', { class: 'muted' }, 'Txs '),
          txs.flatMap((t, i) => [i ? ' ' : '', txAnchor(cfg, t.hash, t.label)]),
        )
      : null,
  );
}

export async function renderNewDeal(root: HTMLElement, _route: Route, cfg: Config): Promise<void> {
  let secret = randomSecretHex();
  let lastResult: { result: any; okText: string } | null = null;

  const resultArea = h('div', { class: 'result-area', 'data-testid': 'deal-result' });
  const sourceHint = h('div', { class: 'hint' });
  const walletHolder = h('div', { class: 'stack-sm' });

  const whatInput = h('textarea', {
    id: 'what',
    'data-testid': 'what-input',
    rows: '2',
    maxlength: '400',
    placeholder: 'e.g. One used bicycle, picked up in Lagos',
  });
  const priceInput = h('input', {
    id: 'price',
    'data-testid': 'price-input',
    type: 'text',
    inputmode: 'decimal',
    autocomplete: 'off',
    value: '25',
    placeholder: '25',
  });
  const lastDayInput = h('input', {
    id: 'lastday',
    'data-testid': 'lastday-input',
    type: 'datetime-local',
    value: localDateTimeValue(Date.now() + 7 * 86_400 * 1000),
  });
  const sourceSelect = h(
    'select',
    { id: 'owner-source', 'data-testid': 'owner-source' },
    h('option', { value: 'test' }, 'Throwaway test owner account (server signs; testnet only)'),
    h('option', { value: 'wallet' }, 'My Freighter wallet (you sign in Freighter)'),
  );
  const createBtn = h('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'create-deal' }, 'Create the pocket and build the links');

  function paintSource(): void {
    if (sourceSelect.value === 'wallet') {
      sourceHint.replaceChildren('The pocket owner will be your connected Freighter address. Set Freighter to Testnet.');
      mount(walletHolder, walletBar());
    } else {
      sourceHint.replaceChildren(
        'The pocket owner will be the labelled throwaway test owner account: ',
        h('code', { class: 'wrap' }, cfg.testAccounts.owner.publicKey),
        '. This local server signs for that testnet-only test account. Never use real money or a personal wallet with it.',
      );
      mount(walletHolder);
    }
  }
  sourceSelect.addEventListener('change', paintSource);
  paintSource();

  function showResult(): void {
    if (!lastResult) {
      mount(resultArea);
      return;
    }
    const { result, okText } = lastResult;
    const box = h('div', { class: 'stack' }, resultView(result, cfg, okText));
    const pocket = result.pocket as string | undefined;
    if (result.ok && pocket) {
      const txHash = (result.txHash || result.hash) as string | undefined;
      // result.deal carries the exact deal that was created (see handleCreate).
      const deal: Deal | undefined = result.deal;
      if (deal) {
        const fragment = result.fragment as string;
        const buyerUrl = fullUrl(payLink(pocket, fragment));
        const doorUrl = fullUrl(doorLink(pocket, fragment));
        const proofUrl = fullUrl(proofLink(pocket, fragment, txHash));
        box.append(
          h(
            'div',
            { class: 'link-grid' },
            linkBox(
              '1. Send this link to the buyer',
              buyerUrl,
              'The part after # carries the deal text and its 32-byte secret. Browsers do not send it to the server. Anyone with this link can read the deal.',
            ),
            linkBox(
              '2. Your owner link: at the door',
              doorUrl,
              'Shows green, red or “list is old”, and lets you accept, refuse, or accept anyway behind a second step.',
            ),
            linkBox(
              '3. Proof link (share only if you choose)',
              proofUrl,
              'The note, the check that the deal text matches the fingerprint, and the create transaction.',
            ),
          ),
          h(
            'div',
            { class: 'row gap wrap' },
            h('a', { href: doorLink(pocket, fragment), class: 'btn btn-primary' }, 'Open at the door'),
            h('a', { href: payLink(pocket, fragment), class: 'btn' }, 'Open buyer page'),
            h('a', { href: proofLink(pocket, fragment, txHash), class: 'btn' }, 'Open proof'),
            h('a', { href: '#/pockets', class: 'btn btn-ghost' }, 'See pockets'),
          ),
        );
      }
    }
    mount(resultArea, box);
  }

  async function handleCreate(): Promise<void> {
    const what = whatInput.value.trim();
    const price = parseDollars(priceInput.value);
    const ms = new Date(lastDayInput.value).getTime();
    const lastDay = Math.floor(ms / 1000);
    const now = Math.floor(Date.now() / 1000);
    if (!what) return setError('Write what is sold.');
    if (what.length > 400) return setError('Deal text must be 400 characters or fewer (it travels inside the link).');
    if (price === null) return setError('Price must be a positive amount of test dollars, like 25 or 12.5 (up to 7 decimals).');
    if (!Number.isFinite(ms)) return setError('Choose a last day.');
    if (lastDay <= now + 30) return setError('The last day must be in the future.');
    if (lastDay > now + 10 * 365 * 86_400) return setError('The last day is too far away.');

    const deal: Deal = { what, price: price.toString(), coin: cfg.testDollar.contract, lastDay, secret };
    const fingerprint = dealFingerprintHex(deal);

    setBusy(createBtn, true, sourceSelect.value === 'wallet' ? 'Approve in Freighter…' : 'Creating the pocket on testnet…');
    lastResult = null;
    showResult();
    try {
      let result: any;
      if (sourceSelect.value === 'wallet') {
        const addr = connectedWallet();
        if (!addr) {
          lastResult = { result: { ok: false, error: { message: 'Connect your Freighter wallet first (testnet only), or choose the throwaway test owner account.' } }, okText: '' };
          return;
        }
        result = await walletAction(
          'create',
          { deal: fingerprint, coin: cfg.testDollar.contract, price: price.toString(), lastDay },
          addr,
          cfg.networkPassphrase,
        );
      } else {
        result = await testCreate({ deal: fingerprint, coin: cfg.testDollar.contract, price: price.toString(), lastDay });
      }
      if (result.ok && result.pocket) {
        rememberDeal(result.pocket, deal, result.txHash || result.hash);
        lastResult = {
          result: { ...result, deal, fragment: encodeDealFragment(deal) },
          okText: `Pocket created at ${result.pocket}. Its address is fixed and only this deal can use it.`,
        };
        secret = randomSecretHex();
      } else {
        lastResult = { result, okText: '' };
      }
    } catch (e: any) {
      lastResult = { result: { ok: false, error: { message: errorText(e) } }, okText: '' };
    } finally {
      setBusy(createBtn, false);
      showResult();
    }
  }

  function setError(text: string): void {
    const el = root.querySelector('.form-error');
    if (el) el.textContent = text;
  }

  createBtn.addEventListener('click', () => void handleCreate());

  const formError = h('div', { class: 'form-error', role: 'alert' });

  const formCard = card(
    'New deal',
    h('p', null, 'Fill in the deal. KNOCK deploys one small pocket contract for it, owned by you. Nothing about the deal text goes on-chain — only a fingerprint that includes a long random secret.'),
    h(
      'div',
      { class: 'form-grid' },
      h('label', { for: 'what' }, 'What is sold'),
      whatInput,
      h('label', { for: 'price' }, 'Price (test dollars)'),
      h('div', { class: 'input-suffix' }, priceInput, h('span', null, 'test dollars')),
      h('label', null, 'Coin'),
      h(
        'div',
        { class: 'fixed-field' },
        h('strong', null, 'test dollars (KNOCKUSD)'),
        h('div', { class: 'hint' }, 'This build uses only our test dollar on testnet. XLM is not supported. Contract: ', h('code', { class: 'wrap' }, cfg.testDollar.contract)),
      ),
      h('label', { for: 'lastday' }, 'Last day (after this, an unpaid pocket closes)'),
      lastDayInput,
      h('label', { for: 'owner-source' }, 'Who owns the pocket'),
      sourceSelect,
      sourceHint,
      walletHolder,
    ),
    formError,
    h('div', { class: 'row gap wrap' }, createBtn),
    h(
      'p',
      { class: 'hint' },
      'Who can pay: ',
      'wallets that can sign Stellar testnet contract calls (this build connects Freighter). Exchange support is not claimed. Buyers need a little test XLM and test dollars.',
    ),
    resultArea,
  );
  // Enter in the price field submits (the textarea keeps Enter for new lines).
  priceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void handleCreate();
  });

  showResult();

  const flows = cfg.flows;
  const demoCard = card(
    'Already on testnet: real flows you can open right now',
    h('p', null, 'These pockets were created and used by the deploy script with real testnet transactions. Refused actions are real simulation answers; nothing was sent for them.'),
    h(
      'ul',
      { class: 'demo-list' },
      demoLinkRow(cfg, 'Accepted: buyer 1 pays 25, owner accepts, owner spends 10 to the merchant.', flows.accepted.pocket, flows.accepted.pagePaths, [
        { label: 'knock', hash: flows.accepted.txs.knock },
        { label: 'accept', hash: flows.accepted.txs.open },
        { label: 'spend', hash: flows.accepted.txs.pay },
      ]),
      demoLinkRow(cfg, 'Flagged thief: money waits at the door, plain accept is refused, owner refuses and returns it.', flows.refused.pocket, flows.refused.pagePaths, [
        { label: 'thief pays', hash: flows.refused.knockTx },
        { label: 'returned to thief', hash: flows.refused.backTx },
      ]),
      demoLinkRow(cfg, 'Flagged later: buyer 1 is flagged after acceptance. Pocket 1 stops (note unchanged); pocket 2 (buyer 2) still pays.', flows.flaggedLater.stopped.pocket, flows.flaggedLater.stopped.pagePaths, [
        { label: 'flag buyer 1', hash: flows.flaggedLater.stopped.flagTx },
        { label: 'return rest', hash: flows.flaggedLater.stopped.returnTx },
      ]),
      demoLinkRow(cfg, 'Same moment, separate pocket (buyer 2): pays, accepts and spends normally.', flows.flaggedLater.stillPays.pocket, flows.flaggedLater.stillPays.pagePaths, [
        { label: 'knock', hash: flows.flaggedLater.stillPays.txs.knock },
        { label: 'accept', hash: flows.flaggedLater.stillPays.txs.open },
        { label: 'spend', hash: flows.flaggedLater.stillPays.txs.pay },
      ]),
    ),
    h('p', { class: 'hint' }, 'Want buttons for the whole thief → clean → flag-later story? '),
    h('div', { class: 'row gap wrap' }, h('a', { href: '#/judge', class: 'btn btn-primary' }, 'Try to break it (judge page)')),
  );

  const contractCard = card(
    'On this testnet deployment',
    h(
      'dl',
      { class: 'kv' },
      h('dt', null, 'Factory contract'),
      h('dd', null, addrAnchor(cfg, cfg.contracts.factory)),
      h('dt', null, 'Test list contract'),
      h('dd', null, addrAnchor(cfg, cfg.contracts.list)),
      h('dt', null, 'Test dollar contract'),
      h('dd', null, addrAnchor(cfg, cfg.contracts.testDollar)),
      h('dt', null, 'Pocket code hash (fixed, no upgrade)'),
      h('dd', null, h('code', { class: 'wrap' }, cfg.contracts.pocketWasmHash)),
      h('dt', null, 'Network'),
      h('dd', null, 'Stellar testnet only — deploy passphrase “', cfg.networkPassphrase, '”'),
    ),
  );

  mount(
    root,
    h(
      'div',
      { class: 'hero' },
      h('h1', null, 'Money waits at the door until you say yes.'),
      h('p', { class: 'lead' }, 'Nobody can drop stolen money into the money you spend. Each accepted payment lives alone at its own address, with a dated note written by Stellar.'),
      h(
        'div',
        { class: 'row gap wrap' },
        h('a', { href: '#/judge', class: 'btn btn-primary' }, 'Play the judge: try to break it'),
        h('span', { class: 'hint' }, 'or create a deal below'),
      ),
    ),
    formCard,
    callout(
      'blue',
      'Privacy and warnings — read before sharing a link',
      h('p', null, 'The deal text stays off-chain. Only its fingerprint goes on-chain, and that fingerprint includes a long random secret so simple deals cannot be guessed. The link after # holds the deal text and secret; browsers do not send it to the server. Anyone with the full link can read the deal.'),
      h('p', null, 'On-chain, the pocket address, owner, buyer (once someone pays), amounts and times are public.'),
      h('p', null, 'Green means “not on this list at this time”. It never means safe or clean. KNOCK cannot know money is stolen before someone reports it, cannot stop a freeze, and no court or exchange has agreed to accept this proof. Two dishonest people can still write a false deal.'),
    ),
    demoCard,
    contractCard,
  );
}
