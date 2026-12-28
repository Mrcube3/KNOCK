// KNOCK local server: serves the built pages + reads chain state + signs only
// specific testnet actions with throwaway keys from .env.
// Secrets never leave this process. Nothing here touches mainnet.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { extname, join, normalize, resolve } from 'node:path';
import { Contract, Operation, StrKey, TransactionBuilder, rpc, scValToNative } from '@stellar/stellar-sdk';
import * as C from '../../scripts/lib/chain.mjs';
import { dealFingerprintHex, encodeDealFragment, randomSecretHex } from '../../scripts/lib/deal.mjs';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DIST = resolve(C.ROOT, 'app', 'dist');

const deployments = C.loadDeployments();
if (!deployments) {
  console.error('Missing deployments/testnet.json. Run `npm run deploy` first.');
  process.exit(1);
}
const env = C.loadEnv();
const KEY = {};
for (const name of C.SECRET_NAMES) {
  if (!env[name]) {
    console.error(`Missing ${name} in .env. Run \`npm run deploy\` first.`);
    process.exit(1);
  }
  KEY[name] = C.keypairOf(env, name);
}
const PUB = Object.fromEntries(Object.entries(KEY).map(([n, k]) => [n, k.publicKey()]));
if (deployments.accounts.judgeOwner !== PUB.JUDGE_OWNER_SECRET) {
  console.error('The keys in .env do not match deployments/testnet.json. Run `npm run deploy` first.');
  process.exit(1);
}
const server = C.getServer();
const horizon = C.getHorizon();
const DOLLAR = 10_000_000n;
const dollars = (n) => BigInt(n) * DOLLAR;
const DAY = 86_400;
const nowSec = () => Math.floor(Date.now() / 1000);

const COIN = deployments.contracts.testDollar;
const LIST = deployments.contracts.list;
const FACTORY = deployments.contracts.factory;

// ------------------------------------------------------------------ helpers

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const isAccount = (s) => typeof s === 'string' && StrKey.isValidEd25519PublicKey(s);
const isContract = (s) => typeof s === 'string' && StrKey.isValidContract(s);
const isAddress = (s) => isAccount(s) || isContract(s);

function needAccount(s, what = 'address') {
  if (!isAccount(s)) throw new HttpError(400, `${what} must be a Stellar account address (G...)`);
  return s;
}
function needContract(s, what = 'contract') {
  if (!isContract(s)) throw new HttpError(400, `${what} must be a contract address (C...)`);
  return s;
}
function needAddress(s, what = 'address') {
  if (!isAddress(s)) throw new HttpError(400, `${what} must be a Stellar account or contract address`);
  return s;
}
function needHex32(s, what) {
  if (typeof s !== 'string' || !/^[0-9a-fA-F]{64}$/.test(s)) {
    throw new HttpError(400, `${what} must be 32 bytes of hex`);
  }
  return s.toLowerCase();
}
function needPositiveInt(s, what, max = 10n ** 18n) {
  if (typeof s !== 'string' || !/^[0-9]+$/.test(s)) {
    throw new HttpError(400, `${what} must be a whole number of base units, written as a string`);
  }
  const n = BigInt(s);
  if (n <= 0n) throw new HttpError(400, `${what} must be more than zero`);
  if (n > max) throw new HttpError(400, `${what} is too large`);
  return n;
}
function needLastDay(n) {
  if (!Number.isInteger(n) || n <= nowSec()) throw new HttpError(400, 'last day must be a future unix time in seconds');
  return n;
}

function ok(r, what) {
  if (!r || !r.ok) {
    throw new HttpError(502, `${what} failed: ${r && r.error ? r.error.message : 'unknown error'}`);
  }
  return r;
}

async function readStatus(pocket) {
  return C.decodeStatus(await C.readContract(server, PUB.DEPLOYER_SECRET, pocket, 'status', []));
}
/** The address the factory gives this owner and salt. */
async function predictPocket(owner, saltHex) {
  return String(
    await C.readContract(server, PUB.DEPLOYER_SECRET, FACTORY, 'address_for', [
      C.argAddress(owner),
      C.argBytes32(saltHex),
    ]),
  );
}
async function readLook(who) {
  return C.decodeLook(await C.readContract(server, PUB.DEPLOYER_SECRET, LIST, 'look', [C.argAddress(who)]));
}
async function readDollar(address) {
  const v = await C.readContract(server, PUB.DEPLOYER_SECRET, COIN, 'balance', [C.argAddress(address)]);
  return String(v);
}
async function readListMeta() {
  const [version, confirmed] = await Promise.all([
    C.readContract(server, PUB.DEPLOYER_SECRET, LIST, 'version', []),
    C.readContract(server, PUB.DEPLOYER_SECRET, LIST, 'confirmed_at', []),
  ]);
  return { version: Number(version), confirmed: Number(confirmed) };
}

function instrumented(r, label) {
  return {
    ok: true,
    label,
    ...(r.hash ? { txHash: r.hash, link: C.txLink(r.hash) } : {}),
    ...(r.value !== undefined ? { value: r.value } : {}),
  };
}

async function ensureTestDollars(name, minimum) {
  const bal = BigInt(await readDollar(PUB[name]));
  if (bal < minimum) {
    const r = await C.invokeAs(server, KEY.ISSUER_SECRET, COIN, 'mint', [
      C.argAddress(PUB[name]),
      C.argI128(dollars(1000)),
    ]);
    ok(r, `top up ${name}`);
  }
}

async function refreshTestDollars(names) {
  // Top up throwaway judge accounts if they ran low during earlier judge runs.
  for (const name of names) {
    await ensureTestDollars(name, dollars(200));
  }
}

// ------------------------------------------------------- wallet (Freighter)

async function prepareWalletTx(body) {
  const action = String(body.action || '');
  const from = needAccount(body.address, 'wallet address');
  let contractId;
  let fn;
  let args;
  let kind = 'pocket';
  let extra = {};

  // Read-only lookups the action needs happen before the simulation.
  if (action === 'create') {
    const deal = needHex32(body.deal, 'deal fingerprint');
    const coin = needContract(body.coin, 'coin');
    if (coin !== COIN) throw new HttpError(400, 'this build only supports our test dollar (KNOCKUSD)');
    const price = needPositiveInt(body.price, 'price');
    const lastDay = needLastDay(body.lastDay);
    const salt = body.salt ? needHex32(body.salt, 'salt') : C.randomSaltHex();
    contractId = FACTORY;
    fn = 'create';
    args = [
      C.argAddress(from),
      C.argBytes32(deal),
      C.argAddress(coin),
      C.argI128(price),
      C.argU64(lastDay),
      C.argBytes32(salt),
    ];
    kind = 'factory';
    extra.pocket = await predictPocket(from, salt);
  } else if (action === 'knock') {
    const pocket = needContract(body.pocket, 'pocket');
    contractId = pocket;
    fn = 'knock';
    args = [C.argAddress(from)];
  } else if (action === 'back') {
    const pocket = needContract(body.pocket, 'pocket');
    contractId = pocket;
    fn = 'back';
    args = [C.argAddress(from)];
  } else if (action === 'open') {
    const pocket = needContract(body.pocket, 'pocket');
    const st = await readStatus(pocket);
    contractId = pocket;
    fn = 'open';
    args = [C.argBytes32(st.deal), C.argBool(Boolean(body.evenIfFlagged))];
  } else if (action === 'pay') {
    const pocket = needContract(body.pocket, 'pocket');
    const to = needAddress(body.to, 'recipient');
    const amount = needPositiveInt(body.amount, 'amount');
    contractId = pocket;
    fn = 'pay';
    args = [C.argAddress(to), C.argI128(amount)];
  } else if (action === 'return') {
    const pocket = needContract(body.pocket, 'pocket');
    contractId = pocket;
    fn = 'return_to_sender';
    args = [];
  } else if (action === 'accept_unknown') {
    const pocket = needContract(body.pocket, 'pocket');
    contractId = pocket;
    fn = 'accept_unknown';
    args = [];
  } else {
    throw new HttpError(400, `unknown action: ${action}`);
  }

  let account;
  try {
    account = await C.getAccount(server, from);
  } catch {
    throw new HttpError(400, 'This account is not funded yet. Use "Get test XLM" first.');
  }
  const tx = new TransactionBuilder(account, {
    fee: '100000',
    networkPassphrase: C.NETWORK_PASSPHRASE,
  })
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(90)
    .build();
  const sim = await C.retryTransient(async () => {
    const s = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(s)) {
      const err = C.describeSimError(s, kind);
      if (C.isTransientRpcError(err.raw || err.message)) throw new Error(err.raw || err.message);
    }
    return s;
  });
  if (!rpc.Api.isSimulationSuccess(sim)) {
    return { ok: false, refused: true, sent: false, error: C.describeSimError(sim, kind) };
  }
  const assembled = rpc.assembleTransaction(tx, sim).build();
  return { ok: true, xdr: assembled.toXDR(), ...extra };
}

async function submitWalletTx(body) {
  const signedXdr = String(body.signedXdr || '');
  if (!signedXdr || signedXdr.length > 200_000) throw new HttpError(400, 'missing signed transaction');
  let tx;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, C.NETWORK_PASSPHRASE);
  } catch {
    throw new HttpError(400, 'could not read the signed transaction');
  }
  let sent;
  try {
    sent = await server.sendTransaction(tx);
  } catch (e) {
    return { ok: false, sent: false, error: { message: `RPC send failed: ${e.message}` } };
  }
  if (sent.status === 'ERROR') {
    return { ok: false, sent: false, error: { message: 'the network rejected the transaction' } };
  }
  let final;
  try {
    final = await C.pollTx(server, sent.hash, tx);
  } catch (e) {
    return { ok: false, sent: true, hash: sent.hash, link: C.txLink(sent.hash), error: { message: e.message } };
  }
  if (final.status !== 'SUCCESS') {
    return {
      ok: false,
      failedOnChain: true,
      hash: sent.hash,
      txHash: sent.hash,
      link: C.txLink(sent.hash),
      error: { message: 'transaction failed on chain' },
    };
  }
  let value = null;
  if (final.returnValue !== undefined) value = scValToNative(final.returnValue);
  return { ok: true, hash: sent.hash, txHash: sent.hash, status: 'SUCCESS', link: C.txLink(sent.hash), value };
}

// ------------------------------------------------------ throwaway test acts

const TEST_ACCOUNTS = {
  buyer1: { key: 'JUDGE_BUYER1_SECRET', label: 'test buyer 1 (clean)' },
  buyer2: { key: 'JUDGE_BUYER2_SECRET', label: 'test buyer 2 (separate pocket)' },
  thief: { key: 'JUDGE_THIEF_SECRET', label: 'test thief (on the test list)' },
  merchant: { key: 'JUDGE_MERCHANT_SECRET', label: 'test merchant (gets paid)' },
};
const OWNER_KEY = 'JUDGE_OWNER_SECRET';

function testAccountKey(name) {
  const a = TEST_ACCOUNTS[name];
  if (!a) throw new HttpError(400, `unknown test account: ${name}`);
  return a.key;
}

async function testCreate(body) {
  const deal = needHex32(body.deal, 'deal fingerprint');
  const coin = needContract(body.coin, 'coin');
  if (coin !== COIN) throw new HttpError(400, 'this build only supports our test dollar (KNOCKUSD)');
  const price = needPositiveInt(body.price, 'price');
  const lastDay = needLastDay(body.lastDay);
  const salt = body.salt ? needHex32(body.salt, 'salt') : C.randomSaltHex();
  const owner = PUB[OWNER_KEY];
  const predicted = await predictPocket(owner, salt);
  const r = ok(
    await C.invokeAs(
      server,
      KEY[OWNER_KEY],
      FACTORY,
      'create',
      [C.argAddress(owner), C.argBytes32(deal), C.argAddress(coin), C.argI128(price), C.argU64(lastDay), C.argBytes32(salt)],
      { kind: 'factory' },
    ),
    'factory.create',
  );
  return { ok: true, pocket: predicted, txHash: r.hash, link: C.txLink(r.hash) };
}

async function testAction(body) {
  const action = String(body.action || '');
  const pocket = needContract(body.pocket, 'pocket');
  if (action === 'knock') {
    const name = String(body.account || '');
    const kp = KEY[testAccountKey(name)];
    // Top up the throwaway test account if earlier judge runs spent its test dollars.
    const before = await readStatus(pocket);
    await ensureTestDollars(testAccountKey(name), BigInt(before.price));
    const r = await C.invokeAs(server, kp, pocket, 'knock', [C.argAddress(kp.publicKey())]);
    return { ...r, link: r.hash ? C.txLink(r.hash) : undefined };
  }
  if (action === 'back') {
    const name = String(body.account || '');
    const kp = name === 'owner' ? KEY[OWNER_KEY] : KEY[testAccountKey(name)];
    const r = await C.invokeAs(server, kp, pocket, 'back', [C.argAddress(kp.publicKey())]);
    return { ...r, link: r.hash ? C.txLink(r.hash) : undefined };
  }
  if (action === 'open') {
    const st = await readStatus(pocket);
    const r = await C.invokeAs(server, KEY[OWNER_KEY], pocket, 'open', [
      C.argBytes32(st.deal),
      C.argBool(Boolean(body.evenIfFlagged)),
    ]);
    return { ...r, link: r.hash ? C.txLink(r.hash) : undefined };
  }
  if (action === 'pay') {
    const to = needAddress(body.to, 'recipient');
    const amount = needPositiveInt(body.amount, 'amount');
    const r = await C.invokeAs(server, KEY[OWNER_KEY], pocket, 'pay', [C.argAddress(to), C.argI128(amount)]);
    return { ...r, link: r.hash ? C.txLink(r.hash) : undefined };
  }
  if (action === 'return') {
    const r = await C.invokeAs(server, KEY[OWNER_KEY], pocket, 'return_to_sender', []);
    return { ...r, link: r.hash ? C.txLink(r.hash) : undefined };
  }
  if (action === 'accept_unknown') {
    const r = await C.invokeAs(server, KEY[OWNER_KEY], pocket, 'accept_unknown', []);
    return { ...r, link: r.hash ? C.txLink(r.hash) : undefined };
  }
  throw new HttpError(400, `unknown test action: ${action}`);
}

// ------------------------------------------------------------- judge runs

const runs = new Map();
const RUN_TTL_MS = 3 * 60 * 60 * 1000;

function cleanupRuns() {
  const now = Date.now();
  for (const [id, r] of runs) if (now - r.createdAtMs > RUN_TTL_MS) runs.delete(id);
}

function newDeal(what, price, coin, lastDay) {
  const secret = randomSecretHex();
  const deal = { what, price: String(price), coin, lastDay, secret };
  return { ...deal, fp: dealFingerprintHex(deal), fragment: encodeDealFragment(deal) };
}

async function judgeCreatePocket(run, ownerKp, label, price, what) {
  const owner = ownerKp.publicKey();
  const lastDay = nowSec() + 7 * DAY;
  const deal = newDeal(what, price, COIN, lastDay);
  const saltHex = C.randomSaltHex();
  const predicted = await predictPocket(owner, saltHex);
  const r = ok(
    await C.invokeAs(
      server,
      ownerKp,
      FACTORY,
      'create',
      [C.argAddress(owner), C.argBytes32(deal.fp), C.argAddress(COIN), C.argI128(price), C.argU64(lastDay), C.argBytes32(saltHex)],
      { kind: 'factory' },
    ),
    `create judge pocket ${label}`,
  );
  return { pocket: predicted, deal, createTx: r.hash };
}

async function keeperFlag(who, reason, ends) {
  return ok(
    await C.invokeAs(
      server,
      KEY.KEEPER1_SECRET,
      LIST,
      'flag',
      [
        C.argAddress(PUB.KEEPER1_SECRET),
        C.argAddress(PUB.KEEPER2_SECRET),
        C.argAddress(who),
        C.argU32(reason),
        C.argU64(ends),
      ],
      { signers: { [PUB.KEEPER2_SECRET]: KEY.KEEPER2_SECRET }, kind: 'list' },
    ),
    'keeper flag',
  );
}

async function keeperUnflagIfNeeded(who) {
  const r = await C.invokeAs(
    server,
    KEY.KEEPER1_SECRET,
    LIST,
    'unflag',
    [C.argAddress(PUB.KEEPER1_SECRET), C.argAddress(PUB.KEEPER2_SECRET), C.argAddress(who)],
    { signers: { [PUB.KEEPER2_SECRET]: KEY.KEEPER2_SECRET }, kind: 'list' },
  );
  if (r.ok) return { tx: r.hash, did: true };
  if (r.refused && r.error.name === 'NoActiveWarning') return { tx: null, did: false };
  throw new HttpError(502, `keeper unflag failed: ${r.error ? r.error.message : 'unknown'}`);
}

async function keeperConfirm() {
  return ok(
    await C.invokeAs(
      server,
      KEY.KEEPER1_SECRET,
      LIST,
      'confirm',
      [C.argAddress(PUB.KEEPER1_SECRET)],
      { kind: 'list' },
    ),
    'keeper confirm',
  );
}

async function judgeSnapshot(run) {
  const keys = ['A', 'B', 'C'];
  const [stA, stB, stC, lookB1, lookB2, lookThief, balMerchant, balBuyer1, balBuyer2, balThief] = await Promise.all([
    readStatus(run.pockets.A),
    readStatus(run.pockets.B),
    readStatus(run.pockets.C),
    readLook(PUB.JUDGE_BUYER1_SECRET),
    readLook(PUB.JUDGE_BUYER2_SECRET),
    readLook(PUB.JUDGE_THIEF_SECRET),
    readDollar(PUB.JUDGE_MERCHANT_SECRET),
    readDollar(PUB.JUDGE_BUYER1_SECRET),
    readDollar(PUB.JUDGE_BUYER2_SECRET),
    readDollar(PUB.JUDGE_THIEF_SECRET),
  ]);
  const pockets = { A: run.pockets.A, B: run.pockets.B, C: run.pockets.C };
  const deals = {};
  for (const k of keys) deals[k] = run.deals[k];
  return {
    runId: run.id,
    startedAt: run.startedAt,
    now: nowSec(),
    owner: PUB[OWNER_KEY],
    merchant: PUB.JUDGE_MERCHANT_SECRET,
    accounts: {
      buyer1: PUB.JUDGE_BUYER1_SECRET,
      buyer2: PUB.JUDGE_BUYER2_SECRET,
      thief: PUB.JUDGE_THIEF_SECRET,
    },
    pockets,
    deals,
    steps: run.steps,
    txs: run.txs,
    list: { version: lookB1.version, confirmed: lookB1.confirmed },
    looks: { buyer1: lookB1, buyer2: lookB2, thief: lookThief },
    statuses: { A: stA, B: stB, C: stC },
    balances: {
      merchant: balMerchant,
      buyer1: balBuyer1,
      buyer2: balBuyer2,
      thief: balThief,
    },
  };
}

function pagePaths(pocket, deal, tx) {
  const base = `#/proof/${pocket}?deal=${deal.fragment}`;
  return {
    buyer: `#/pay/${pocket}?deal=${deal.fragment}`,
    door: `#/door/${pocket}?deal=${deal.fragment}`,
    proof: tx ? `${base}&tx=${tx}` : base,
  };
}

async function judgeStart() {
  cleanupRuns();
  const ownerKp = KEY[OWNER_KEY];
  await refreshTestDollars(['JUDGE_BUYER1_SECRET', 'JUDGE_BUYER2_SECRET', 'JUDGE_THIEF_SECRET', 'JUDGE_MERCHANT_SECRET']);
  const unflagBuyer1 = await keeperUnflagIfNeeded(PUB.JUDGE_BUYER1_SECRET);
  const unflagThief = await keeperUnflagIfNeeded(PUB.JUDGE_THIEF_SECRET);
  const confirm = await keeperConfirm();

  const price = dollars(25);
  const A = await judgeCreatePocket(
    null,
    ownerKp,
    'A',
    price,
    'Judge deal A: a second-hand camera, paid in test dollars',
  );
  const B = await judgeCreatePocket(
    null,
    ownerKp,
    'B',
    price,
    'Judge deal B: a bike repair, paid in test dollars',
  );
  const C = await judgeCreatePocket(
    null,
    ownerKp,
    'C',
    price,
    'Judge deal C: a festival ticket, paid in test dollars',
  );

  // The thief is put on the test list by two keepers. This also refreshes the
  // list's "confirmed" time, so open() checks are fresh.
  const flagThief = await keeperFlag(PUB.JUDGE_THIEF_SECRET, 1, nowSec() + 3600);

  const id = randomBytes(12).toString('hex');
  const run = {
    id,
    createdAtMs: Date.now(),
    startedAt: new Date().toISOString(),
    pockets: { A: A.pocket, B: B.pocket, C: C.pocket },
    deals: { A: A.deal, B: B.deal, C: C.deal },
    price: String(price),
    payAmount: String(dollars(10)),
    pushAmount: String(dollars(30)),
    steps: {
      start: {
        done: true,
        unflagBuyer1,
        unflagThief,
        confirmTx: confirm.hash,
        flagThiefTx: flagThief.hash,
      },
      thiefPay: { done: false },
      thiefRefuse: { done: false },
      cleanPay: { done: false },
      flagLater: { done: false },
      returnRest: { done: false },
      pushUnknown: { done: false },
    },
    txs: {
      confirm: confirm.hash,
      flagThief: flagThief.hash,
      createA: A.createTx,
      createB: B.createTx,
      createC: C.createTx,
    },
    noteA: null,
    created: { A: { deal: A.deal, tx: A.createTx }, B: { deal: B.deal, tx: B.createTx }, C: { deal: C.deal, tx: C.createTx } },
  };
  for (const k of ['A', 'B', 'C']) {
    run.steps.start[`create${k}Tx`] = run.created[k].tx;
    run.steps.start[`paths${k}`] = pagePaths(run.pockets[k], run.created[k].deal, run.created[k].tx);
  }
  runs.set(id, run);
  const snap = await judgeSnapshot(run);
  return { ok: true, snapshot: snap };
}

function needRun(body) {
  const run = runs.get(String(body.runId || ''));
  if (!run) throw new HttpError(404, 'This judge run is no longer in memory. Press "Start over".');
  return run;
}

function needStep(run, prev, step, next) {
  if (!run.steps[prev].done) throw new HttpError(409, `Finish the previous step first (${prev}).`);
  if (run.steps[step].done) throw new HttpError(409, 'This step already ran in this run. Press "Start over" to watch it again.');
  if (next !== undefined) void next;
}

async function judgeThiefPay(body) {
  const run = needRun(body);
  needStep(run, 'start', 'thiefPay');
  const r = ok(
    await C.invokeAs(server, KEY.JUDGE_THIEF_SECRET, run.pockets.C, 'knock', [C.argAddress(PUB.JUDGE_THIEF_SECRET)]),
    'thief knock',
  );
  run.steps.thiefPay = { done: true, tx: r.hash, link: C.txLink(r.hash) };
  return { ok: true, snapshot: await judgeSnapshot(run) };
}

async function judgeThiefRefuse(body) {
  const run = needRun(body);
  needStep(run, 'thiefPay', 'thiefRefuse');
  const dealC = run.deals.C;
  const refused = await C.invokeAs(server, KEY[OWNER_KEY], run.pockets.C, 'open', [
    C.argBytes32(dealC.fp),
    C.argBool(false),
  ]);
  if (!refused.refused || refused.error.name !== 'Flagged') {
    throw new HttpError(502, `plain accept was expected to be refused with Flagged, got ${JSON.stringify(refused)}`);
  }
  const back = ok(
    await C.invokeAs(server, KEY[OWNER_KEY], run.pockets.C, 'back', [C.argAddress(PUB[OWNER_KEY])]),
    'owner refuses thief (back)',
  );
  const st = await readStatus(run.pockets.C);
  if (st.state !== 'Returned' || st.note !== null || st.left !== '0' || st.real !== '0') {
    throw new HttpError(502, 'pocket C is not cleanly returned to the thief after refusing');
  }
  run.steps.thiefRefuse = {
    done: true,
    refused: { simulationOnly: true, sent: false, error: refused.error.message, code: refused.error.code },
    backTx: back.hash,
    backLink: C.txLink(back.hash),
  };
  return { ok: true, snapshot: await judgeSnapshot(run) };
}

async function judgeCleanPay(body) {
  const run = needRun(body);
  needStep(run, 'thiefRefuse', 'cleanPay');
  const dealA = run.deals.A;
  const knock = ok(
    await C.invokeAs(server, KEY.JUDGE_BUYER1_SECRET, run.pockets.A, 'knock', [C.argAddress(PUB.JUDGE_BUYER1_SECRET)]),
    'buyer1 knock',
  );
  const open = ok(
    await C.invokeAs(server, KEY[OWNER_KEY], run.pockets.A, 'open', [C.argBytes32(dealA.fp), C.argBool(false)]),
    'owner accepts pocket A',
  );
  const st = await readStatus(run.pockets.A);
  if (st.state !== 'Accepted' || !st.note || st.note.from.address !== PUB.JUDGE_BUYER1_SECRET) {
    throw new HttpError(502, 'pocket A was not accepted cleanly');
  }
  run.noteA = st.note;
  run.steps.cleanPay = {
    done: true,
    knockTx: knock.hash,
    knockLink: C.txLink(knock.hash),
    openTx: open.hash,
    openLink: C.txLink(open.hash),
  };
  return { ok: true, snapshot: await judgeSnapshot(run) };
}

async function judgeFlagLater(body) {
  const run = needRun(body);
  needStep(run, 'cleanPay', 'flagLater');
  const dealB = run.deals.B;
  const flag = await keeperFlag(PUB.JUDGE_BUYER1_SECRET, 2, nowSec() + 3600);
  // Pocket A: owner tries to spend 1 test dollar. Refused because buyer1 is flagged.
  const refused = await C.invokeAs(server, KEY[OWNER_KEY], run.pockets.A, 'pay', [
    C.argAddress(PUB.JUDGE_MERCHANT_SECRET),
    C.argI128(dollars(1)),
  ]);
  if (!refused.refused || refused.error.name !== 'Flagged') {
    throw new HttpError(502, `spending pocket A was expected to be refused with Flagged, got ${JSON.stringify(refused)}`);
  }
  const stA = await readStatus(run.pockets.A);
  if (JSON.stringify(stA.note) !== JSON.stringify(run.noteA)) {
    throw new HttpError(502, 'the note of pocket A changed after buyer1 was flagged later');
  }
  // Pocket B: buyer2 is not flagged. Payment, acceptance and spending work.
  const knockB = ok(
    await C.invokeAs(server, KEY.JUDGE_BUYER2_SECRET, run.pockets.B, 'knock', [C.argAddress(PUB.JUDGE_BUYER2_SECRET)]),
    'buyer2 knock',
  );
  const openB = ok(
    await C.invokeAs(server, KEY[OWNER_KEY], run.pockets.B, 'open', [C.argBytes32(dealB.fp), C.argBool(false)]),
    'owner accepts pocket B',
  );
  const payB = ok(
    await C.invokeAs(server, KEY[OWNER_KEY], run.pockets.B, 'pay', [
      C.argAddress(PUB.JUDGE_MERCHANT_SECRET),
      C.argI128(dollars(10)),
    ]),
    'owner spends from pocket B',
  );
  const stB = await readStatus(run.pockets.B);
  if (stB.state !== 'Accepted' || stB.left !== String(dollars(15)) || stB.spent !== String(dollars(10))) {
    throw new HttpError(502, 'pocket B did not keep paying while pocket A was stopped');
  }
  run.steps.flagLater = {
    done: true,
    flagTx: flag.hash,
    flagLink: C.txLink(flag.hash),
    refused: { simulationOnly: true, sent: false, error: refused.error.message, code: refused.error.code },
    noteUnchanged: true,
    knockBTx: knockB.hash,
    knockBLink: C.txLink(knockB.hash),
    openBTx: openB.hash,
    openBLink: C.txLink(openB.hash),
    payBTx: payB.hash,
    payBLink: C.txLink(payB.hash),
  };
  return { ok: true, snapshot: await judgeSnapshot(run) };
}

async function judgeReturnRest(body) {
  const run = needRun(body);
  needStep(run, 'flagLater', 'returnRest');
  const ret = ok(
    await C.invokeAs(server, KEY[OWNER_KEY], run.pockets.A, 'return_to_sender', []),
    'owner returns what is left of pocket A',
  );
  const stA = await readStatus(run.pockets.A);
  if (stA.state !== 'Returned' || stA.left !== '0' || stA.returned !== run.price || stA.real !== '0') {
    throw new HttpError(502, `pocket A did not return the full price: ${JSON.stringify(stA)}`);
  }
  if (JSON.stringify(stA.note) !== JSON.stringify(run.noteA)) {
    throw new HttpError(502, 'return_to_sender changed the note of pocket A');
  }
  run.steps.returnRest = {
    done: true,
    tx: ret.hash,
    link: C.txLink(ret.hash),
    returned: run.price,
    noteUnchanged: true,
  };
  return { ok: true, snapshot: await judgeSnapshot(run) };
}

async function judgePushUnknown(body) {
  const run = needRun(body);
  needStep(run, 'returnRest', 'pushUnknown');
  const push = ok(
    await C.invokeAs(server, KEY.JUDGE_THIEF_SECRET, COIN, 'transfer', [
      C.argAddress(PUB.JUDGE_THIEF_SECRET),
      C.argAddress(run.pockets.C),
      C.argI128(dollars(30)),
    ]),
    'thief pushes test dollars straight to pocket C',
  );
  const before = await readStatus(run.pockets.C);
  if (before.real !== String(dollars(30)) || before.unknown !== String(dollars(30)) || before.note !== null) {
    throw new HttpError(502, `pushed money not shown as unknown: ${JSON.stringify(before)}`);
  }
  const accepted = ok(
    await C.invokeAs(server, KEY[OWNER_KEY], run.pockets.C, 'accept_unknown', []),
    'owner accepts unknown money on pocket C',
  );
  const after = await readStatus(run.pockets.C);
  if (
    after.state !== 'Accepted' ||
    !after.note ||
    after.note.from.kind !== 'unknown' ||
    after.note.amount !== String(dollars(30)) ||
    after.note.knocked !== 0 ||
    after.note.list_version !== 0
  ) {
    throw new HttpError(502, `unknown money was not accepted with the sender-unknown note: ${JSON.stringify(after.note)}`);
  }
  run.steps.pushUnknown = {
    done: true,
    pushTx: push.hash,
    pushLink: C.txLink(push.hash),
    acceptTx: accepted.hash,
    acceptLink: C.txLink(accepted.hash),
    unknownBefore: before.unknown,
  };
  return { ok: true, snapshot: await judgeSnapshot(run) };
}

// ------------------------------------------------------------- http wiring

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, body) {
  const text = JSON.stringify(body, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) {
        reject(new HttpError(413, 'request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolveBody({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolveBody(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new HttpError(400, 'invalid JSON body'));
      }
    });
    req.on('error', (e) => reject(e));
  });
}

function configPayload() {
  return {
    network: 'testnet',
    networkPassphrase: C.NETWORK_PASSPHRASE,
    rpcUrl: C.RPC_URL,
    horizonUrl: C.HORIZON_URL,
    explorer: C.EXPLORER,
    contracts: deployments.contracts,
    links: deployments.links,
    testDollar: deployments.testDollar,
    accounts: deployments.accounts,
    keepers: [
      { name: 'Keeper 1', publicKey: deployments.accounts.keeper1 },
      { name: 'Keeper 2', publicKey: deployments.accounts.keeper2 },
      { name: 'Keeper 3', publicKey: deployments.accounts.keeper3 },
    ],
    testAccounts: {
      owner: { label: 'test owner', publicKey: PUB[OWNER_KEY] },
      buyer1: { label: TEST_ACCOUNTS.buyer1.label, publicKey: PUB.JUDGE_BUYER1_SECRET },
      buyer2: { label: TEST_ACCOUNTS.buyer2.label, publicKey: PUB.JUDGE_BUYER2_SECRET },
      thief: { label: TEST_ACCOUNTS.thief.label, publicKey: PUB.JUDGE_THIEF_SECRET },
      merchant: { label: TEST_ACCOUNTS.merchant.label, publicKey: PUB.JUDGE_MERCHANT_SECRET },
    },
    flows: deployments.flows,
    generatedAt: deployments.generatedAt,
    demoAccountsNote:
      'Test accounts are disposable Stellar testnet accounts signed by this local server. Test dollars have no real value. The list is made-up and uses our own test accounts only.',
  };
}

async function handleApi(req, res, url) {
  const path = url.pathname;
  const method = req.method || 'GET';

  if (method === 'GET' && path === '/api/config') return sendJson(res, 200, configPayload());

  if (method === 'GET' && path === '/api/health') {
    const h = await server.getHealth();
    return sendJson(res, 200, { ok: true, rpc: h.status, latestLedger: h.latestLedger, now: nowSec() });
  }

  if (method === 'GET' && path === '/api/look') {
    const address = needAccount(url.searchParams.get('address') || '', 'address');
    const [look, list] = await Promise.all([readLook(address), readListMeta()]);
    return sendJson(res, 200, { look, list, now: nowSec() });
  }

  if (method === 'GET' && path.startsWith('/api/pocket/')) {
    const pocket = needContract(decodeURIComponent(path.slice('/api/pocket/'.length)), 'pocket');
    const lookFor = url.searchParams.get('lookFor');
    const tasks = [readStatus(pocket), readListMeta()];
    if (lookFor) tasks.push(readLook(needAccount(lookFor, 'lookFor')));
    const [status, listMeta, look] = await Promise.all(tasks);
    return sendJson(res, 200, { status, list: listMeta, look: look || null, now: nowSec() });
  }

  if (method === 'GET' && path === '/api/pockets') {
    const owner = needAccount(url.searchParams.get('owner') || '', 'owner');
    const page = Math.max(0, Math.min(100000, Number(url.searchParams.get('page') || 0) || 0));
    const pageSize = Math.max(0, Math.min(50, Number(url.searchParams.get('pageSize') || 10) || 0));
    const newestFirst = url.searchParams.get('newest') === '1';

    async function readFactoryPage(p, size) {
      return C.decodePage(
        await C.readContract(server, PUB.DEPLOYER_SECRET, FACTORY, 'pockets', [
          C.argAddress(owner),
          C.argU32(p),
          C.argU32(size),
        ]),
      );
    }

    let raw = await readFactoryPage(page, pageSize);
    if (newestFirst) {
      // The factory appends each new pocket, so the newest is on the last
      // page. Page 0 means "newest first" here.
      const size = raw.page_size || pageSize || 20;
      const totalPages = Math.ceil(raw.total / size);
      const contractPage = totalPages - 1 - page;
      if (contractPage < 0) {
        raw = { ...raw, items: [], page };
      } else if (totalPages > 1) {
        const target = await readFactoryPage(contractPage, size);
        raw = { ...target, items: [...target.items].reverse(), page };
      } else {
        raw = { ...raw, items: [...raw.items].reverse(), page };
      }
    }
    const items = await Promise.all(
      raw.items.map(async (pocket) => {
        const status = await readStatus(pocket);
        const look = status.buyer ? await readLook(status.buyer) : null;
        return { pocket, status, look };
      }),
    );
    return sendJson(res, 200, { ...raw, items, now: nowSec(), list: await readListMeta() });
  }

  if (method === 'GET' && path === '/api/balance') {
    const address = needAccount(url.searchParams.get('address') || '', 'address');
    let xlm = '0';
    let funded = false;
    let hasTrustline = false;
    try {
      const acc = await horizon.loadAccount(address);
      funded = true;
      xlm = (acc.balances.find((b) => b.asset_type === 'native') || { balance: '0' }).balance;
      hasTrustline = acc.balances.some(
        (b) =>
          b.asset_type !== 'native' &&
          b.asset_code === deployments.testDollar.code &&
          b.asset_issuer === deployments.testDollar.issuer,
      );
    } catch {
      funded = false;
    }
    const testDollars = funded && hasTrustline ? await readDollar(address) : '0';
    return sendJson(res, 200, { address, funded, xlm, hasTrustline, testDollars });
  }

  if (method === 'GET' && path.startsWith('/api/tx/')) {
    const hash = decodeURIComponent(path.slice('/api/tx/'.length));
    if (!/^[0-9a-fA-F]{64}$/.test(hash)) throw new HttpError(400, 'transaction hash must be 64 hex characters');
    const r = await fetch(`${C.HORIZON_URL}/transactions/${hash}`);
    if (r.status === 404) return sendJson(res, 200, { found: false, hash, link: C.txLink(hash) });
    if (!r.ok) throw new HttpError(502, `Horizon answered HTTP ${r.status}`);
    const tx = await r.json();
    const pocket = url.searchParams.get('pocket');
    const pocketAction = pocket
      ? await C.pocketActionIn(C.contractCallsIn(tx.envelope_xdr), {
          pocket: needContract(pocket, 'pocket'),
          factory: FACTORY,
          coin: COIN,
          addressFor: predictPocket,
        })
      : null;
    return sendJson(res, 200, {
      pocketAction,
      found: true,
      hash,
      successful: Boolean(tx.successful),
      ledger: tx.ledger_attr ?? tx.ledger,
      createdAt: tx.created_at,
      sourceAccount: tx.source_account,
      operationCount: tx.operation_count,
      link: C.txLink(hash),
    });
  }

  if (method !== 'POST') throw new HttpError(405, 'method not allowed');
  const body = await readBody(req);

  if (path === '/api/tx/prepare') return sendJson(res, 200, await prepareWalletTx(body));
  if (path === '/api/tx/submit') return sendJson(res, 200, await submitWalletTx(body));

  if (path === '/api/wallet/fund') {
    const address = needAccount(body.address, 'address');
    const newlyFunded = await C.fundWithXlm(address);
    return sendJson(res, 200, { ok: true, newlyFunded });
  }

  if (path === '/api/wallet/trustline/prepare') {
    const address = needAccount(body.address, 'address');
    let acc;
    try {
      acc = await horizon.loadAccount(address);
    } catch {
      throw new HttpError(400, 'This account is not funded yet. Use "Get test XLM" first.');
    }
    const asset = C.testDollarAsset(deployments.testDollar.issuer);
    const has = acc.balances.some(
      (b) => b.asset_type !== 'native' && b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer(),
    );
    if (has) return sendJson(res, 200, { ok: true, hasTrustline: true });
    const tx = new TransactionBuilder(acc, { fee: '100000', networkPassphrase: C.NETWORK_PASSPHRASE })
      .addOperation(Operation.changeTrust({ asset }))
      .setTimeout(90)
      .build();
    return sendJson(res, 200, { ok: true, hasTrustline: false, xdr: tx.toXDR() });
  }

  if (path === '/api/wallet/trustline/submit') {
    const signed = String(body.signedXdr || '');
    if (!signed || signed.length > 200_000) throw new HttpError(400, 'missing signed transaction');
    try {
      const r = await horizon.submitTransaction(signed);
      return sendJson(res, 200, { ok: true, hash: r.hash, link: C.txLink(r.hash) });
    } catch (e) {
      const codes = e && e.response && e.response.data && e.response.data.extras && e.response.data.extras.result_codes;
      return sendJson(res, 200, {
        ok: false,
        error: { message: codes ? `Horizon refused the trustline transaction: ${JSON.stringify(codes)}` : 'Horizon refused the trustline transaction' },
      });
    }
  }

  if (path === '/api/wallet/test-dollars') {
    const address = needAccount(body.address, 'address');
    if (!(await C.accountExists(address))) throw new HttpError(400, 'Get test XLM first.');
    const asset = C.testDollarAsset(deployments.testDollar.issuer);
    const acc = await horizon.loadAccount(address);
    const has = acc.balances.some(
      (b) => b.asset_type !== 'native' && b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer(),
    );
    if (!has) return sendJson(res, 200, { ok: false, needsTrustline: true, error: { message: 'Add the KNOCKUSD trustline first.' } });
    const r = ok(
      await C.invokeAs(server, KEY.ISSUER_SECRET, COIN, 'mint', [C.argAddress(address), C.argI128(dollars(1000))]),
      'mint test dollars',
    );
    return sendJson(res, 200, { ok: true, hash: r.hash, link: C.txLink(r.hash), amount: String(dollars(1000)) });
  }

  // Throwaway test actions signed by the server (clearly labelled on screen).
  if (path === '/api/test/create') return sendJson(res, 200, await testCreate(body));
  if (path === '/api/test/action') return sendJson(res, 200, await testAction(body));

  // Test list helpers. The pages offer keeper-confirm when the list is old;
  // flag/unflag put the list in a known state for Playwright, and only accept
  // our own throwaway test accounts.
  if (path === '/api/test/keeper-confirm') {
    const r = await keeperConfirm();
    return sendJson(res, 200, { ok: true, txHash: r.hash, link: C.txLink(r.hash) });
  }
  if (path === '/api/test/flag' || path === '/api/test/unflag') {
    const map = { buyer1: 'JUDGE_BUYER1_SECRET', buyer2: 'JUDGE_BUYER2_SECRET', thief: 'JUDGE_THIEF_SECRET' };
    const name = String(body.account || '');
    const key = map[name];
    if (!key) throw new HttpError(400, 'account must be buyer1, buyer2 or thief');
    if (path === '/api/test/unflag') {
      const r = await keeperUnflagIfNeeded(PUB[key]);
      return sendJson(res, 200, { ok: true, did: r.did, txHash: r.tx, link: r.tx ? C.txLink(r.tx) : null });
    }
    const cur = await readLook(PUB[key]);
    // Always write a fresh warning with a full hour left. Reusing an old
    // warning could let it expire in the middle of a test run.
    let unflagTx = null;
    if (cur.flagged) {
      const u = await keeperUnflagIfNeeded(PUB[key]);
      unflagTx = u.tx;
    }
    const reason = Number(body.reason || 1);
    const r = await keeperFlag(PUB[key], reason, nowSec() + 3600);
    return sendJson(res, 200, { ok: true, already: false, refreshed: Boolean(unflagTx), txHash: r.hash, link: C.txLink(r.hash) });
  }

  // Judge page actions.
  if (path === '/api/judge/start') return sendJson(res, 200, await judgeStart());
  if (path === '/api/judge/state') {
    const run = needRun(body);
    return sendJson(res, 200, { ok: true, snapshot: await judgeSnapshot(run) });
  }
  if (path === '/api/judge/thief-pay') return sendJson(res, 200, await judgeThiefPay(body));
  if (path === '/api/judge/thief-refuse') return sendJson(res, 200, await judgeThiefRefuse(body));
  if (path === '/api/judge/clean-pay') return sendJson(res, 200, await judgeCleanPay(body));
  if (path === '/api/judge/flag-later') return sendJson(res, 200, await judgeFlagLater(body));
  if (path === '/api/judge/return-rest') return sendJson(res, 200, await judgeReturnRest(body));
  if (path === '/api/judge/push-unknown') return sendJson(res, 200, await judgePushUnknown(body));

  throw new HttpError(404, 'unknown API path');
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'content-type': 'text/plain' });
    return res.end('method not allowed');
  }
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    return res.end('bad path');
  }
  if (rel === '/') rel = '/index.html';
  const candidate = normalize(join(DIST, rel));
  if (!candidate.startsWith(DIST)) {
    res.writeHead(403);
    return res.end('forbidden');
  }
  let file = candidate;
  if (!existsSync(file) || !statSync(file).isFile()) {
    // Single page app: unknown paths open index.html (routing is in the # fragment).
    file = join(DIST, 'index.html');
  }
  if (!existsSync(file)) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('The pages are not built yet. Run `npm run build` (or `npm start`).');
  }
  const type = MIME[extname(file)] || 'application/octet-stream';
  res.writeHead(200, {
    'content-type': type,
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

const httpServer = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    const started = Date.now();
    try {
      await handleApi(req, res, url);
      console.log(`${req.method} ${url.pathname} -> ${res.statusCode} (${Date.now() - started} ms)`);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (!(e instanceof HttpError)) console.error(`API error on ${url.pathname}:`, e.message);
      if (!res.headersSent) {
        sendJson(res, status, { error: { message: e.message, ...(e.extra || {}) } });
      } else {
        res.end();
      }
      console.log(`${req.method} ${url.pathname} -> ${status} (${Date.now() - started} ms)`);
    }
    return;
  }
  serveStatic(req, res, url);
});

httpServer.listen(PORT, HOST, () => {
  console.log(`KNOCK server on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Network: Stellar TESTNET only. Contracts: factory ${FACTORY}, list ${LIST}, test dollar ${COIN}`);
  console.log('Secrets stay in .env and are never sent to the browser.');
});
