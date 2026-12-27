// Judge page (#/judge) — "Try to break it". Every step is a real Stellar
// testnet transaction signed by labelled throwaway test accounts. Refused
// actions are the contract's simulated answer; nothing is sent for them.
import type { Config, JudgeSnapshot, Look } from '../api';
import { judgeCall } from '../api';
import type { Route } from '../router';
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
  listIsFresh,
  mount,
  stateBadge,
  txAnchor,
} from '../ui';

const RUN_KEY = 'knock.v1.judgeRunId';

interface StepDef {
  key: string;
  prev: string;
  title: string;
  description: string;
  button: string;
  path: string;
  testid: string;
}

const STEPS: StepDef[] = [
  {
    key: 'thiefPay',
    prev: 'start',
    title: '1. Let the flagged thief pay pocket C',
    description:
      'Two keepers put the test thief on the test list. The thief pays the exact price. Money can wait at the door even when the sender is flagged — it is not the owner’s yet.',
    button: 'Test thief pays pocket C',
    path: '/api/judge/thief-pay',
    testid: 'step-thief-pay',
  },
  {
    key: 'thiefRefuse',
    prev: 'thiefPay',
    title: '2. Owner tries a plain Accept, then refuses',
    description:
      'A plain Accept must be refused by the contract because the buyer is on the test list. Then the owner refuses: the waiting money goes back to the thief and no note is written.',
    button: 'Owner tries Accept, then refuses',
    path: '/api/judge/thief-refuse',
    testid: 'step-thief-refuse',
  },
  {
    key: 'cleanPay',
    prev: 'thiefRefuse',
    title: '3. Clean buyer 1 pays pocket A; owner accepts',
    description:
      'Buyer 1 is not on the test list. They pay the exact price and the owner accepts. The contract writes the dated note once and for all.',
    button: 'Buyer 1 pays pocket A, owner accepts',
    path: '/api/judge/clean-pay',
    testid: 'step-clean-pay',
  },
  {
    key: 'flagLater',
    prev: 'cleanPay',
    title: '4. Flag buyer 1 later: pocket A stops, pocket B still pays',
    description:
      'After acceptance, two keepers flag buyer 1. Spending from pocket A must be refused and its note must stay unchanged. At the same time buyer 2 pays pocket B, the owner accepts and spends 10 test dollars — a separate pocket with a separate buyer still works.',
    button: 'Flag buyer 1 later, try A, use B',
    path: '/api/judge/flag-later',
    testid: 'step-flag-later',
  },
  {
    key: 'returnRest',
    prev: 'flagLater',
    title: '5. Owner returns what is left of pocket A to buyer 1',
    description:
      'Returning works even though buyer 1 is flagged. It sends what is left to the buyer and closes pocket A. The note stays exactly as it was.',
    button: 'Return the rest of pocket A',
    path: '/api/judge/return-rest',
    testid: 'step-return-rest',
  },
  {
    key: 'pushUnknown',
    prev: 'returnRest',
    title: '6. Push 30 test dollars straight to pocket C, around the door',
    description:
      'Nobody calls knock. The coins just land at the pocket address, so there is no trusted sender. The page shows the money as sender unknown. The owner may accept it, but the note must say “sender unknown” forever.',
    button: 'Push 30 to C, owner accepts unknown money',
    path: '/api/judge/push-unknown',
    testid: 'step-push-unknown',
  },
];

const POCKET_TITLES: Record<'A' | 'B' | 'C', string> = {
  A: 'Pocket A — clean payment, then flagged later',
  B: 'Pocket B — separate buyer keeps paying',
  C: 'Pocket C — flagged thief and push-around-the-door',
};

function refusedBlock(r: { error?: string; code?: number }, detail: string): HTMLElement {
  return callout(
    'amber',
    'Refused by the contract — simulation only, nothing was sent',
    h('p', { 'data-testid': 'refusal-text' }, r.error || 'the contract refused this action'),
    h('p', { class: 'hint' }, detail),
  );
}

function pocketLookBadge(snap: JudgeSnapshot, who: string | null): HTMLElement {
  if (!who) return badge('gray', 'no buyer yet');
  const look: Look | null =
    who === snap.accounts.buyer1 ? snap.looks.buyer1 : who === snap.accounts.buyer2 ? snap.looks.buyer2 : who === snap.accounts.thief ? snap.looks.thief : null;
  if (!look) return badge('gray', 'buyer is not a test account');
  if (!listIsFresh(snap.list, snap.now)) return badge('amber', 'list is old for this buyer');
  if (look.flagged) return badge('red', `buyer on the test list (reason ${look.reason})`);
  return badge('green', 'buyer not on this list at this time');
}

function pocketSummary(snap: JudgeSnapshot, key: 'A' | 'B' | 'C', cfg: Config): HTMLElement {
  const st = snap.statuses[key];
  const deal = snap.deals[key];
  const pocket = snap.pockets[key];
  const rows: [string, any][] = [
    ['Pocket contract', h('code', { class: 'wrap' }, pocket)],
    ['State', stateBadge(st.state, st.expired)],
    ['Real balance in the pocket', fmtAmount(st.real)],
    ['Recorded for the buyer (left)', fmtAmount(st.left)],
    ['Spent', fmtAmount(st.spent)],
    ['Returned', fmtAmount(st.returned)],
  ];
  if (BigInt(st.unknown) > 0n) rows.push(['Sender unknown', fmtAmount(st.unknown)]);
  if (st.note) {
    rows.push([
      'Dated note',
      st.note.from.kind === 'unknown'
        ? h('strong', null, `sender unknown · ${fmtAmount(st.note.amount)} · accepted ${fmtDate(st.note.accepted)}`)
        : h('span', null, `from ${st.note.from.address === snap.accounts.buyer1 ? 'buyer 1' : st.note.from.address === snap.accounts.buyer2 ? 'buyer 2' : st.note.from.address === snap.accounts.thief ? 'the thief' : st.note.from.address} · ${fmtAmount(st.note.amount)} · accepted ${fmtDate(st.note.accepted)} · warned: ${st.note.warned ? 'yes' : 'no'}${st.note.accepted_anyway ? ' · accepted anyway: yes' : ''}`),
    ]);
  } else {
    rows.push(['Dated note', h('span', { class: 'muted' }, 'none — nothing accepted')]);
  }

  const proofs: Record<'A' | 'B' | 'C', string | undefined> = {
    A: snap.steps.returnRest?.tx || snap.steps.cleanPay?.openTx || snap.txs.createA,
    B: snap.steps.flagLater?.payBTx || snap.steps.flagLater?.openBTx || snap.txs.createB,
    C: snap.steps.pushUnknown?.acceptTx || snap.steps.pushUnknown?.pushTx || snap.txs.createC,
  };
  const frag = deal.fragment;
  const tx = proofs[key];

  return h(
    'article',
    { class: 'pocket-card', 'data-testid': `judge-pocket-${key}` },
    h(
      'div',
      { class: 'pocket-head' },
      h('h3', null, POCKET_TITLES[key]),
      h('div', { class: 'row gap wrap' }, stateBadge(st.state, st.expired), pocketLookBadge(snap, st.buyer)),
    ),
    h('p', { class: 'hint' }, deal.what),
    kv(rows),
    h(
      'div',
      { class: 'row gap wrap' },
      h('a', { href: `#/door/${pocket}?deal=${frag}`, class: 'btn btn-small' }, 'At the door'),
      h('a', { href: `#/pay/${pocket}?deal=${frag}`, class: 'btn btn-small btn-ghost' }, 'Buyer page'),
      h('a', { href: `#/proof/${pocket}?deal=${frag}${tx ? `&tx=${tx}` : ''}`, class: 'btn btn-small' }, 'Proof'),
    ),
  );
}

export async function renderJudge(root: HTMLElement, _route: Route, cfg: Config): Promise<void> {
  let snap: JudgeSnapshot | null = null;
  let runId: string | null = null;
  try {
    runId = sessionStorage.getItem(RUN_KEY);
  } catch {
    runId = null;
  }
  let busy: string | null = null;
  let busyStart = 0;
  let err: string | null = null;
  let timer: number | null = null;

  function stopTimer(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }
  window.addEventListener(
    'hashchange',
    () => {
      stopTimer();
    },
    { once: true },
  );

  function setRunId(id: string | null): void {
    runId = id;
    try {
      if (id) sessionStorage.setItem(RUN_KEY, id);
      else sessionStorage.removeItem(RUN_KEY);
    } catch {
      // ignore
    }
  }

  async function startRun(): Promise<void> {
    if (busy) return;
    busy = 'start';
    busyStart = Date.now();
    err = null;
    paint();
    try {
      const r = await judgeCall('/api/judge/start', {});
      snap = r.snapshot;
      setRunId(snap.runId);
    } catch (e: any) {
      err = errorText(e);
    }
    busy = null;
    paint();
  }

  async function runStep(step: StepDef): Promise<void> {
    if (busy || !runId) return;
    busy = step.key;
    busyStart = Date.now();
    err = null;
    paint();
    try {
      const r = await judgeCall(step.path, { runId });
      snap = r.snapshot;
    } catch (e: any) {
      err = errorText(e);
      if ((e && e.status === 404) || /no longer in memory/i.test(errorText(e))) {
        snap = null;
        setRunId(null);
      }
    }
    busy = null;
    paint();
  }

  async function refreshState(): Promise<void> {
    if (busy || !runId) return;
    busy = 'refresh';
    busyStart = Date.now();
    err = null;
    paint();
    try {
      const r = await judgeCall('/api/judge/state', { runId });
      snap = r.snapshot;
    } catch (e: any) {
      err = errorText(e);
      if (/no longer in memory/i.test(errorText(e))) {
        snap = null;
        setRunId(null);
      }
    }
    busy = null;
    paint();
  }

  function busyCallout(): HTMLElement | null {
    if (!busy) return null;
    return callout(
      'blue',
      'Working on Stellar testnet…',
      h('p', null, 'This sends real testnet transactions and waits for each one. Some steps take 20–60 seconds. Please keep this tab open.'),
      h('p', { class: 'mono-line', 'data-busy-timer': '1' }, `Working on testnet… ${Math.round((Date.now() - busyStart) / 1000)}s`),
    );
  }

  function stepDetail(step: StepDef): HTMLElement | null {
    if (!snap) return null;
    const s = snap.steps[step.key];
    if (!s || !s.done) return null;
    switch (step.key) {
      case 'thiefPay':
        return h(
          'div',
          { class: 'step-detail', 'data-testid': 'detail-thief-pay' },
          h('p', null, 'The thief’s payment went through and now waits at the door. Pocket C holds ', h('strong', null, fmtAmount(snap.statuses.C.real)), '. No note exists. The test list says the thief is flagged.'),
          h('p', { class: 'mono-line' }, 'Thief payment: ', txAnchor(cfg, s.tx, s.tx)),
        );
      case 'thiefRefuse':
        return h(
          'div',
          { class: 'step-detail', 'data-testid': 'detail-thief-refuse' },
          refusedBlock(s.refused, 'The owner tried a plain Accept. This is the contract’s real simulated answer; no transaction was sent for it.'),
          h('p', null, 'Then the owner refused. Pocket C is now ', h('strong', null, 'Returned'), ': the 25 test dollars went back to the thief, the real balance is 0 and no note was written.'),
          h('p', { class: 'mono-line' }, 'Owner refuses (returns to thief): ', txAnchor(cfg, s.backTx, s.backTx)),
        );
      case 'cleanPay':
        return h(
          'div',
          { class: 'step-detail', 'data-testid': 'detail-clean-pay' },
          h('p', null, 'Pocket A is now ', h('strong', null, 'Accepted'), '. The contract wrote the dated note once: from buyer 1, 25 test dollars, list version ', String(snap.statuses.A.note?.list_version ?? '—'), ', warned: no. No plain Accept on a flagged buyer was involved here.'),
          h('p', { class: 'mono-line' }, 'Buyer 1 pays: ', txAnchor(cfg, s.knockTx, s.knockTx)),
          h('p', { class: 'mono-line' }, 'Owner accepts: ', txAnchor(cfg, s.openTx, s.openTx)),
        );
      case 'flagLater':
        return h(
          'div',
          { class: 'step-detail', 'data-testid': 'detail-flag-later' },
          h('p', null, 'Two keepers flagged buyer 1 after acceptance.'),
          h('p', { class: 'mono-line' }, 'Flag buyer 1: ', txAnchor(cfg, s.flagTx, s.flagTx)),
          refusedBlock(s.refused, 'The owner tried to spend 1 test dollar from pocket A. The buyer is flagged, so the contract refused. Pocket A’s note is unchanged (checked by the server against the note written at accept).'),
          h('p', null, 'Pocket A still holds ', h('strong', null, fmtAmount(snap.statuses.A.left)), ' recorded for the buyer; nothing was spent from it.'),
          h('p', null, 'Meanwhile buyer 2 paid pocket B, the owner accepted, and spent 10 test dollars. Pocket B: ', h('strong', null, 'Accepted'), ', left ', h('strong', null, fmtAmount(snap.statuses.B.left)), ', spent ', h('strong', null, fmtAmount(snap.statuses.B.spent)), '.'),
          h('p', { class: 'mono-line' }, 'Buyer 2 pays: ', txAnchor(cfg, s.knockBTx, s.knockBTx)),
          h('p', { class: 'mono-line' }, 'Owner accepts B: ', txAnchor(cfg, s.openBTx, s.openBTx)),
          h('p', { class: 'mono-line' }, 'Owner spends 10 from B: ', txAnchor(cfg, s.payBTx, s.payBTx)),
        );
      case 'returnRest':
        return h(
          'div',
          { class: 'step-detail', 'data-testid': 'detail-return-rest' },
          h('p', null, 'Pocket A is now ', h('strong', null, 'Returned'), '. The owner sent the remaining ', h('strong', null, fmtAmount(s.returned)), ' back to buyer 1 even though buyer 1 is flagged. The note is unchanged.'),
          h('p', { class: 'mono-line' }, 'Owner returns the rest: ', txAnchor(cfg, s.tx, s.tx)),
        );
      case 'pushUnknown':
        return h(
          'div',
          { class: 'step-detail', 'data-testid': 'detail-push-unknown' },
          h('p', null, 'The thief sent 30 test dollars straight to pocket C’s address without calling knock. The pocket showed ', h('strong', null, fmtAmount(s.unknownBefore)), ' as sender unknown. The owner accepted it.'),
          h('p', null, 'Pocket C is now ', h('strong', null, 'Accepted'), ' with a note that says ', h('strong', null, 'sender unknown'), ' forever: no buyer address, no deal fingerprint and no list check.'),
          h('p', { class: 'mono-line' }, 'Push around the door: ', txAnchor(cfg, s.pushTx, s.pushTx)),
          h('p', { class: 'mono-line' }, 'Owner accepts unknown money: ', txAnchor(cfg, s.acceptTx, s.acceptTx)),
        );
      default:
        return null;
    }
  }

  function paint(): void {
    stopTimer();
    const hasSnap = Boolean(snap);

    // --------------------------------------------------------------- intro
    const startCard = card(
      hasSnap ? 'The run so far' : 'Start the run',
      h('p', null, hasSnap
        ? `Run started ${new Date(snap!.startedAt).toLocaleString()}. Each button below sends a new real testnet transaction with throwaway test accounts.`
        : 'Press Start. The local server will create three fresh pockets for the throwaway test owner (A, B and C), confirm the test list, and put the test thief on the made-up test list. That takes about 40 seconds and sends real Stellar testnet transactions.'),
      h('p', { class: 'hint' }, 'Every account here is a throwaway Stellar TESTNET account signed by the local server. The “stolen-money list” is a made-up test list with our own test accounts only — no real people, no real wallet addresses, no real money.'),
      !hasSnap
        ? h('div', { class: 'row gap wrap' }, startButton('Start the run', 'btn btn-primary btn-big'))
        : h(
            'div',
            { class: 'row gap wrap' },
            h(
              'button',
              { type: 'button', class: 'btn btn-small btn-ghost', disabled: Boolean(busy), 'data-testid': 'judge-refresh', onclick: () => void refreshState() },
              'Refresh balances and state',
            ),
            h('span', { class: 'hint' }, `Run ${snap!.runId.slice(0, 8)}… · test list version ${snap!.list.version}, last confirmed ${fmtDate(snap!.list.confirmed)}`),
          ),
    );

    // --------------------------------------------------------------- steps
    const stepsCard = card(
      'Press the buttons in order',
      h('p', null, 'Each step is one press. Refused actions never become transactions: they are the contract’s real simulated answer and are shown as refused, with no transaction link.'),
      h(
        'ol',
        { class: 'steps-list' },
        STEPS.map((step, idx) => {
          const done = Boolean(snap && snap.steps[step.key] && snap.steps[step.key].done);
          const prevDone = step.prev === 'start' ? hasSnap : Boolean(snap && snap.steps[step.prev] && snap.steps[step.prev].done);
          const running = busy === step.key;
          const disabled = Boolean(busy) || !prevDone || done;
          const button = h(
            'button',
            {
              type: 'button',
              class: `btn${!done && prevDone ? ' btn-primary' : ''}`,
              disabled,
              'data-testid': step.testid,
              onclick: () => void runStep(step),
            },
            running ? 'Working on testnet…' : done ? 'Done — ran on testnet' : step.button,
          );
          return h(
            'li',
            { class: `step-item${done ? ' is-done' : ''}`, 'data-step': step.key },
            h(
              'div',
              { class: 'step-head' },
              h('h3', null, step.title),
              done ? badge('green', 'done on testnet') : idx === 0 || prevDone ? badge('amber', 'ready') : badge('gray', 'waiting'),
            ),
            h('p', null, step.description),
            !done ? button : stepDetail(step),
          );
        }),
      ),
    );

    // ------------------------------------------------------------ accounts
    const accountsCard = hasSnap
      ? card(
          'Throwaway test accounts (testnet only)',
          h('p', { class: 'hint' }, 'All are throwaway Stellar testnet accounts. The local server holds their testnet keys in the git-ignored .env so the judge can press one button. Test dollars are our own test token (KNOCKUSD) with no real value.'),
          h(
            'dl',
            { class: 'kv' },
            h('dt', null, 'Test owner'),
            h('dd', null, h('code', { class: 'wrap' }, snap!.owner), ' ', h('span', { class: 'muted' }, 'throwaway test owner')),
            h('dt', null, 'Buyer 1'),
            h('dd', null, h('code', { class: 'wrap' }, snap!.accounts.buyer1), ' · test dollars: ', fmtDollars(snap!.balances.buyer1), ' · ', pocketLookBadge(snap!, snap!.accounts.buyer1)),
            h('dt', null, 'Buyer 2'),
            h('dd', null, h('code', { class: 'wrap' }, snap!.accounts.buyer2), ' · test dollars: ', fmtDollars(snap!.balances.buyer2), ' · ', pocketLookBadge(snap!, snap!.accounts.buyer2)),
            h('dt', null, 'Test thief'),
            h('dd', null, h('code', { class: 'wrap' }, snap!.accounts.thief), ' · test dollars: ', fmtDollars(snap!.balances.thief), ' · ', pocketLookBadge(snap!, snap!.accounts.thief)),
            h('dt', null, 'Test merchant (gets paid)'),
            h('dd', null, h('code', { class: 'wrap' }, snap!.merchant), ' · test dollars: ', fmtDollars(snap!.balances.merchant)),
            h('dt', null, 'Test list contract'),
            h('dd', null, addrAnchor(cfg, cfg.contracts.list)),
            h('dt', null, 'Keepers (2 of 3 must agree)'),
            h(
              'dd',
              null,
              h(
                'ul',
                { class: 'plain-list' },
                cfg.keepers.map((k) => h('li', null, `${k.name}: `, h('code', { class: 'wrap small' }, k.publicKey))),
              ),
            ),
            h('dt', null, 'Factory contract'),
            h('dd', null, addrAnchor(cfg, cfg.contracts.factory)),
          ),
        )
      : null;

    const pocketCards = hasSnap
      ? [
          card('What happened to each pocket', h('p', { class: 'hint' }, 'Three pockets, three separate contract addresses. A later flag stops only the pocket whose buyer is flagged; the others keep working.')),
          h('div', { class: 'pocket-grid' }, (['A', 'B', 'C'] as const).map((k) => pocketSummary(snap!, k, cfg))),
        ]
      : [];

    mount(
      root,
      h(
        'div',
        { class: 'page-head' },
        h('div', null, h('h1', null, 'Try to break it'), h('p', { class: 'lead' }, 'Be the judge: play a flagged thief whose money is refused, send clean money that is accepted, then flag that sender later and watch only that one pocket stop while another still pays.')),
        badge('amber', 'real Stellar testnet · throwaway accounts'),
      ),
      callout(
        'blue',
        'No stand-in, no mock: every step is real testnet',
        h('p', null, 'This page drives the real contracts on Stellar testnet with throwaway test accounts signed by the local server. Accepted and refused steps use the same contracts and the same test list. A step marked “refused” is the contract’s real simulated answer — no transaction was sent and no money moved.'),
      ),
      busyCallout(),
      err ? callout('red', 'That step did not finish', h('p', { 'data-testid': 'judge-error' }, err)) : null,
      startCard,
      stepsCard,
      ...pocketCards,
      accountsCard,
      hasSnap
        ? h(
            'div',
            { class: 'card card-quiet' },
            h('h2', { class: 'card-title' }, 'Start over'),
            h('p', { class: 'hint' }, 'Starting over creates three new pockets, confirms the list and flags the test thief again. Real testnet transactions; the old pockets stay on testnet untouched.'),
            h('div', { class: 'row gap wrap' }, startButton('Start over with fresh pockets', 'btn')),
          )
        : null,
      callout(
        'blue',
        'What this page does and does not prove',
        h('p', null, 'It proves on testnet that: a flagged buyer’s plain accept is refused; a clean payment is accepted with a dated note; flagging that buyer later stops spending from that pocket while another pocket still pays; the owner can still return the remaining money to the buyer; and money pushed straight to a pocket is labelled sender unknown forever.'),
        h('p', null, 'It does not prove the money was stolen or clean. KNOCK cannot know that before someone reports it, and it cannot stop a freeze. This does not stop a freeze and is not legal advice.'),
      ),
    );

    if (busy) {
      timer = window.setInterval(() => {
        const el = root.querySelector('[data-busy-timer]');
        if (el) el.textContent = `Working on testnet… ${Math.round((Date.now() - busyStart) / 1000)}s`;
      }, 500);
    }
  }

  function startButton(label: string, cls: string): HTMLButtonElement {
    return h(
      'button',
      { type: 'button', class: cls, disabled: Boolean(busy), 'data-testid': 'judge-start', onclick: () => void startRun() },
      busy === 'start' ? 'Starting on testnet…' : label,
    );
  }

  mount(
    root,
    h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Try to break it'), h('p', { class: 'lead' }, 'Loading the judge page…'))),
    card(null, h('p', { class: 'loading' }, 'Checking for an earlier run…')),
  );

  if (runId) {
    busy = 'refresh';
    busyStart = Date.now();
    try {
      const r = await judgeCall('/api/judge/state', { runId });
      snap = r.snapshot;
      err = null;
    } catch (e: any) {
      // The server forgets runs on restart (kept in memory for 3 hours).
      snap = null;
      setRunId(null);
      err = null;
    }
    busy = null;
  }
  paint();
}
