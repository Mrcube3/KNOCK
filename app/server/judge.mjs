// "Try to break it": six steps, each with its own fresh accounts. Refused
// steps are sent on purpose, so Stellar records them as failed transactions.
import { randomBytes } from 'node:crypto';
import { C, COIN, DAY, HttpError, LIST, balanceOf, dollars, nowSec, ok, readListMeta, readLook, server } from './context.mjs';
import { TEST_DOLLAR, deriveAll, keeperConfirm, keepersFlag, openAccounts, openPocket } from './accounts.mjs';
import { ROLES, peopleWants } from './desk.mjs';
import { allow } from './limits.mjs';
import { realPocket } from './pockets.mjs';

const runs = new Map();
const KEEP_MS = 3 * 3_600_000;
const MAX_RUNS = 200;
const PRICE = dollars(25);

const DEALS = {
  A: 'Judge deal A: a second-hand camera, paid in test dollars',
  B: 'Judge deal B: a bike repair, paid in test dollars',
  C: 'Judge deal C: a festival ticket, paid in test dollars',
};

function forgetOldRuns() {
  for (const [id, r] of runs) if (Date.now() - r.createdAtMs > KEEP_MS) runs.delete(id);
}

export async function judgeStart(visitor) {
  forgetOldRuns();
  if (runs.size >= MAX_RUNS) throw new HttpError(429, 'Too many runs are open right now. Try again in a few minutes.');
  allow('setup', visitor);
  const id = randomBytes(12).toString('hex');
  const keys = deriveAll('judge', id, ROLES);
  await openAccounts(peopleWants(keys), TEST_DOLLAR);
  const lastDay = nowSec() + 7 * DAY;
  const makePockets = async () => {
    const made = {};
    for (const k of ['A', 'B', 'C']) made[k] = await openPocket(keys.owner, { what: DEALS[k], price: PRICE, coin: COIN, lastDay });
    return made;
  };
  const [made, flagThief, confirm] = await Promise.all([
    makePockets(),
    keepersFlag(keys.thief, 1, nowSec() + 6 * 3600, keys.thief),
    keeperConfirm(),
  ]);
  const each = (pick) => Object.fromEntries(Object.entries(made).map(([k, m]) => [k, pick(m)]));
  const run = {
    id,
    visitor: visitor.id,
    keys,
    createdAtMs: Date.now(),
    startedAt: new Date().toISOString(),
    pockets: each((m) => m.pocket),
    deals: each((m) => m.deal),
    txs: { confirm: confirm.hash, flagThief: flagThief.hash, createA: made.A.tx, createB: made.B.tx, createC: made.C.tx },
    steps: { start: { done: true } },
    noteA: null,
    busy: false,
  };
  runs.set(id, run);
  return { ok: true, snapshot: await snapshot(run) };
}

async function snapshot(run) {
  const { owner, buyer1, buyer2, thief, merchant } = Object.fromEntries(ROLES.map((r) => [r, run.keys[r].publicKey()]));
  const [statuses, looks, balances, list] = await Promise.all([
    Promise.all(['A', 'B', 'C'].map((k) => realPocket(run.pockets[k]))),
    Promise.all([buyer1, buyer2, thief].map((a) => readLook(a))),
    Promise.all([merchant, buyer1, buyer2, thief].map((a) => balanceOf(a))),
    readListMeta(),
  ]);
  return {
    runId: run.id,
    startedAt: run.startedAt,
    now: nowSec(),
    owner,
    merchant,
    accounts: { buyer1, buyer2, thief },
    pockets: run.pockets,
    deals: run.deals,
    steps: run.steps,
    txs: run.txs,
    list,
    statuses: { A: statuses[0], B: statuses[1], C: statuses[2] },
    looks: { buyer1: looks[0], buyer2: looks[1], thief: looks[2] },
    balances: { merchant: String(balances[0]), buyer1: String(balances[1]), buyer2: String(balances[2]), thief: String(balances[3]) },
  };
}

const wrong = (what) => new HttpError(502, what);
const done = (extra) => ({ done: true, ...extra });
const tx = (r) => ({ tx: r.hash, link: C.txLink(r.hash) });

/** Everything one step may use, with short names. */
function tools(run) {
  const { keys, pockets } = run;
  const names = {
    ...Object.fromEntries(Object.entries(pockets).map(([k, p]) => [p, `pocket ${k}`])),
    [LIST]: 'the warning list',
    [COIN]: 'the test coin',
    [keys.owner.publicKey()]: 'the owner',
    [keys.thief.publicKey()]: 'the thief',
  };
  const act = (who, k, fn, args = []) => C.invokeAs(server, keys[who], pockets[k], fn, args);
  return {
    act,
    must: async (who, k, fn, args, what) => ok(await act(who, k, fn, args), what),
    address: (who) => C.argAddress(keys[who].publicKey()),
    /** Put a refusal on Stellar. sendRefused fails loudly if the contract lets it through. */
    refuse: async (who, k, fn, args, resources, expected) => {
      const { hash, link, reason, steps, rule } = await C.sendRefused(server, keys[who], pockets[k], fn, args, resources, names);
      if (rule !== expected) throw wrong(`${fn} on pocket ${k} was refused for another reason: ${reason}`);
      return { tx: hash, link, reason, steps, rule };
    },
    record: (k, fn, args) => C.recordResources(server, keys.owner.publicKey(), pockets[k], fn, args),
  };
}

const STEPS = {
  async thiefPay(run) {
    const { must, address } = tools(run);
    return done(tx(await must('thief', 'C', 'knock', [address('thief')], 'the thief pays')));
  },

  async thiefRefuse(run) {
    const { must, address, refuse, record } = tools(run);
    const deal = C.argBytes32(run.deals.C.fp);
    const resources = await record('C', 'open', [deal, C.argBool(true)]);
    const refused = await refuse('owner', 'C', 'open', [deal, C.argBool(false)], resources, 'Flagged');
    const back = await must('owner', 'C', 'back', [address('owner')], 'the owner refuses');
    const st = await realPocket(run.pockets.C);
    if (st.state !== 'Returned' || st.note !== null || st.left !== '0' || st.real !== '0') throw wrong('pocket C was not returned cleanly');
    return done({ refused, backTx: back.hash });
  },

  async cleanPay(run) {
    const { must, address, refuse, record } = tools(run);
    const knock = await must('buyer1', 'A', 'knock', [address('buyer1')], 'buyer 1 pays');
    const open = await must('owner', 'A', 'open', [C.argBytes32(run.deals.A.fp), C.argBool(false)], 'the owner accepts pocket A');
    const st = await realPocket(run.pockets.A);
    if (st.state !== 'Accepted' || st.note?.from.address !== run.keys.buyer1.publicKey()) throw wrong('pocket A was not accepted cleanly');
    run.noteA = JSON.stringify(st.note);
    const steal = [address('thief'), C.argI128(dollars(1))];
    const stranger = await refuse('thief', 'A', 'pay', steal, await record('A', 'pay', steal), 'NotSigned');
    return done({ knockTx: knock.hash, openTx: open.hash, stranger });
  },

  async flagLater(run) {
    const { must, address, refuse, record } = tools(run);
    const { keys } = run;
    const one = [address('merchant'), C.argI128(dollars(1))];
    const resources = await record('A', 'pay', one); // while it is still allowed
    const flag = await keepersFlag(keys.buyer1, 2, nowSec() + 6 * 3600, keys.buyer1);
    const [refused, b] = await Promise.all([
      refuse('owner', 'A', 'pay', one, resources, 'Flagged'),
      must('buyer2', 'B', 'knock', [address('buyer2')], 'buyer 2 pays').then(async (knock) => {
        const open = await must('owner', 'B', 'open', [C.argBytes32(run.deals.B.fp), C.argBool(false)], 'the owner accepts pocket B');
        const pay = await must('owner', 'B', 'pay', [address('merchant'), C.argI128(dollars(10))], 'the owner spends from pocket B');
        return { knock, open, pay };
      }),
    ]);
    const [stA, stB] = await Promise.all([realPocket(run.pockets.A), realPocket(run.pockets.B)]);
    if (JSON.stringify(stA.note) !== run.noteA) throw wrong('the note of pocket A changed after buyer 1 was flagged');
    if (stB.state !== 'Accepted' || stB.left !== String(dollars(15)) || stB.spent !== String(dollars(10))) throw wrong('pocket B did not keep paying');
    return done({ flagTx: flag.hash, refused, noteUnchanged: true, knockBTx: b.knock.hash, openBTx: b.open.hash, payBTx: b.pay.hash });
  },

  async returnRest(run) {
    const { must } = tools(run);
    const back = await must('owner', 'A', 'return_to_sender', [], 'the owner returns the rest of pocket A');
    const st = await realPocket(run.pockets.A);
    if (st.state !== 'Returned' || st.left !== '0' || st.returned !== String(PRICE) || st.real !== '0') throw wrong('pocket A did not return the full price');
    if (JSON.stringify(st.note) !== run.noteA) throw wrong('returning the money changed the note of pocket A');
    return done({ ...tx(back), returned: String(PRICE), noteUnchanged: true });
  },

  async pushUnknown(run) {
    const { must, address } = tools(run);
    const pushed = dollars(30);
    const push = ok(
      await C.invokeAs(server, run.keys.thief, COIN, 'transfer', [address('thief'), C.argAddress(run.pockets.C), C.argI128(pushed)]),
      'the thief pushes test dollars to pocket C',
    );
    const before = await realPocket(run.pockets.C);
    if (before.unknown !== String(pushed) || before.note !== null) throw wrong('pushed money was not shown as unknown');
    const accept = await must('owner', 'C', 'accept_unknown', [], 'the owner accepts unknown money');
    const { state, note } = await realPocket(run.pockets.C);
    if (state !== 'Accepted' || note?.from.kind !== 'unknown' || note.amount !== String(pushed)) throw wrong('the note does not say sender unknown');
    return done({ pushTx: push.hash, acceptTx: accept.hash, unknownBefore: before.unknown });
  },
};
const ORDER = ['start', ...Object.keys(STEPS)];

/** The visitor's own run. Somebody else's run number is treated as unknown. */
function runOf(visitor, runId) {
  const run = runs.get(String(runId || ''));
  if (!run || run.visitor !== visitor.id) throw new HttpError(404, 'This judge run is no longer in memory. Press "Start over".');
  return run;
}

export async function judgeState(visitor, runId) {
  return { ok: true, snapshot: await snapshot(runOf(visitor, runId)) };
}

export async function judgeStep(visitor, runId, name) {
  if (!Object.hasOwn(STEPS, name)) throw new HttpError(404, 'unknown step');
  const run = runOf(visitor, runId);
  const previous = ORDER[ORDER.indexOf(name) - 1];
  if (!run.steps[previous]?.done) throw new HttpError(409, 'Finish the previous step first.');
  if (run.steps[name]?.done) throw new HttpError(409, 'This step already ran. Press "Start over" to watch it again.');
  if (run.busy) throw new HttpError(409, 'A step is already running.');
  allow('send', visitor);
  run.busy = true;
  try {
    run.steps[name] = await STEPS[name](run);
  } catch (e) {
    console.error(`judge step ${name}:`, e.message);
    throw new HttpError(502, 'Stellar did not answer as expected, so this step stopped half way. Press "Start over" for a fresh run.');
  } finally {
    run.busy = false;
  }
  return { ok: true, snapshot: await snapshot(run) };
}
