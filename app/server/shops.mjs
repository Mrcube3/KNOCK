// "Same stolen money. Two shops." One press, two real results on testnet.
//
// Before the press, in the background: three buyers pay an ordinary shop (one
// account) and a KNOCK shop (one pocket each), and the KNOCK shop accepts.
// After the press: the coin's company freezes the two addresses that hold
// buyer 3's money, and both shops try to pay their supplier.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Operation } from '@stellar/stellar-sdk';
import { C, DAY, HttpError, LIST, dollars, nowSec, ok, read, server } from './context.mjs';
import { DEMO_DOLLAR, deriveAll, openAccounts, openPocket } from './accounts.mjs';
import { allow } from './limits.mjs';
import { realPocket } from './pockets.mjs';

const BUYERS = ['buyer1', 'buyer2', 'buyer3'];
const PRICE = 500;
const READY_SETS = Number(process.env.SHOPS_READY || 2);
const MAX_WAITING = 10;
const KEEP_MS = 3 * 3_600_000;
export const RECORDED_PATH = join(C.ROOT, 'deployments', 'recorded-shops.json');

const COIN = DEMO_DOLLAR.contract;
const inUnits = dollars(PRICE);

export function newSet() {
  const id = randomBytes(12).toString('hex');
  return {
    id,
    keys: deriveAll('shops', id, ['owner', 'shop', 'supplier', ...BUYERS]),
    stage: 'preparing',
    progress: [],
    preparedAt: null,
    visitor: null,
    txs: {},
    pockets: [],
    result: null,
    error: null,
    madeAtMs: Date.now(),
  };
}

const say = (set, text) => set.progress.push(text);
const sign = (kp) => ({ [kp.publicKey()]: kp });

/** Six payments, three pockets, three accepted notes. About a minute. */
export async function prepareSet(set) {
  const { owner, shop, supplier, ...buyers } = set.keys;
  say(set, 'Opening two shops, three buyers and a supplier');
  await openAccounts(
    [
      { key: owner, xlm: 4 },
      { key: shop, xlm: 2.5, money: 0 },
      { key: supplier, xlm: 2.5, money: 0 },
      ...BUYERS.map((b) => ({ key: buyers[b], xlm: 4, money: PRICE * 2 })),
    ],
    DEMO_DOLLAR,
  );
  say(set, 'Three buyers pay the ordinary shop');
  const paid = ok(
    await C.sendClassic(
      server,
      buyers.buyer1,
      BUYERS.map((b) =>
        Operation.payment({ destination: shop.publicKey(), asset: DEMO_DOLLAR.asset, amount: String(PRICE), source: buyers[b].publicKey() }),
      ),
      BUYERS.map((b) => buyers[b]),
    ),
    'paying the ordinary shop',
  );
  set.txs.ordinaryPaid = paid.hash;

  say(set, 'The KNOCK shop opens one pocket for each buyer');
  for (const [i, b] of BUYERS.entries()) {
    const made = await openPocket(owner, {
      what: `Two shops demo: order ${i + 1}, paid in demo dollars`,
      price: inUnits,
      coin: COIN,
      lastDay: nowSec() + 7 * DAY,
    });
    set.pockets.push({ buyer: b, address: made.pocket, deal: made.deal });
  }
  say(set, 'The same three buyers pay the KNOCK shop, and it accepts');
  await Promise.all(
    set.pockets.map(async (p) => {
      const buyer = buyers[p.buyer];
      p.knockTx = ok(await C.invokeAs(server, buyer, p.address, 'knock', [C.argAddress(buyer.publicKey())]), 'a buyer pays').hash;
      const args = [C.argBytes32(p.deal.fp), C.argBool(false)];
      p.openTx = ok(await C.invokeAs(server, buyer, p.address, 'open', args, { signers: sign(owner) }), 'the shop accepts').hash;
    }),
  );
  set.stage = 'ready';
  set.preparedAt = new Date().toISOString();
}

const isAllowed = (address) => read(COIN, 'authorized', [C.argAddress(address)]);

/** The part a visitor watches: the freeze, then both shops trying to pay. */
export async function runSet(set) {
  const { owner, shop, supplier, ...buyers } = set.keys;
  const stolen = set.pockets[2];
  const pay = [C.argAddress(supplier.publicKey()), C.argI128(inUnits)];
  set.pressedAt = new Date().toISOString();

  set.stage = 'freezing';
  say(set, 'Buyer 3 is reported. The coin’s company freezes the address that holds that money, in both shops');
  const resources = await C.recordResources(server, owner.publicKey(), stolen.address, 'pay', pay);
  const freeze = async (address, payer) =>
    ok(
      await C.invokeAs(server, payer, COIN, 'set_authorized', [C.argAddress(address), C.argBool(false)], { signers: sign(DEMO_DOLLAR.issuer) }),
      'the freeze',
    ).hash;
  const [ordinaryFreeze, pocketFreeze] = await Promise.all([
    freeze(shop.publicKey(), supplier),
    freeze(stolen.address, buyers.buyer3),
  ]);

  set.stage = 'spending';
  say(set, 'Each shop tries to pay its supplier');
  const names = { [stolen.address]: 'the pocket', [LIST]: 'the warning list', [COIN]: 'the demo coin' };
  const [ordinary, first, second, refused] = await Promise.all([
    C.sendClassic(server, shop, [
      Operation.payment({ destination: supplier.publicKey(), asset: DEMO_DOLLAR.asset, amount: String(PRICE) }),
    ]),
    C.invokeAs(server, buyers.buyer1, set.pockets[0].address, 'pay', pay, { signers: sign(owner) }),
    C.invokeAs(server, buyers.buyer2, set.pockets[1].address, 'pay', pay, { signers: sign(owner) }),
    C.sendRefused(server, owner, stolen.address, 'pay', pay, resources, names),
  ]);
  if (!ordinary.failedOnChain) throw new Error('the frozen shop was expected to be stopped');

  // Read the result back from Stellar. Nothing below is assumed.
  const [shopOpen, statuses, open, supplierHas] = await Promise.all([
    isAllowed(shop.publicKey()),
    Promise.all(set.pockets.map((p) => realPocket(p.address))),
    Promise.all(set.pockets.map((p) => isAllowed(p.address))),
    read(COIN, 'balance', [C.argAddress(supplier.publicKey())]),
  ]);
  const shopHolds = BigInt(await read(COIN, 'balance', [C.argAddress(shop.publicKey())]));
  const spent = statuses.reduce((sum, st) => sum + BigInt(st.spent), 0n);
  const stillFree = statuses.reduce((sum, st, i) => sum + (open[i] ? BigInt(st.left) : 0n), 0n);
  if (spent !== BigInt(supplierHas)) throw new Error('the supplier did not receive what the pockets say they paid');

  set.result = {
    total: String(inUnits * 3n),
    ordinary: {
      address: shop.publicKey(),
      holds: String(shopHolds),
      canSpend: String(shopOpen ? shopHolds : 0n),
      paidIn: set.txs.ordinaryPaid,
      freezeTx: ordinaryFreeze,
      payTx: ordinary.hash,
      reason: 'The coin’s company froze this address, so the coin refused to move.',
    },
    knock: {
      owner: owner.publicKey(),
      canSpend: String(spent + stillFree),
      paidSupplier: String(supplierHas),
      freezeTx: pocketFreeze,
      pockets: set.pockets.map((p, i) => ({
        address: p.address,
        frozen: !open[i],
        spent: statuses[i].spent,
        left: statuses[i].left,
        accepted: statuses[i].note.accepted,
        payTx: [first.hash, second.hash, refused.hash][i],
        reason: i === 2 ? refused.reason : null,
        steps: i === 2 ? refused.steps : null,
        proof: `#/proof/${p.address}?deal=${p.deal.fragment}&tx=${p.openTx}`,
      })),
    },
  };
  ok(first, 'pocket 1 pays the supplier');
  ok(second, 'pocket 2 pays the supplier');
  set.stage = 'done';
  set.finishedAt = new Date().toISOString();
  say(set, 'Done');
}

export const viewOf = ({ id, stage, progress, preparedAt, pressedAt, finishedAt, result, error }) => ({
  id,
  stage,
  progress,
  preparedAt,
  pressedAt,
  finishedAt,
  result: stage === 'done' ? result : null,
  error,
});

// ------------------------------------------------------------------- pool

const pool = []; // sets nobody has pressed yet, oldest first
const pressed = new Map();
let refilling = null;

function fail(set, e) {
  console.error('two shops:', e.message);
  set.stage = 'failed';
  set.error = 'Stellar did not answer as expected, so this run stopped.';
}

/** Keep a few sets ready. One at a time, and it gives up quietly if testnet is down. */
function refill() {
  refilling ??= (async () => {
    while (pool.length < READY_SETS) {
      const set = newSet();
      pool.push(set);
      set.prepared = prepareSet(set);
      try {
        await set.prepared;
      } catch (e) {
        fail(set, e);
        const at = pool.indexOf(set);
        if (at >= 0) pool.splice(at, 1);
        return;
      }
    }
  })().finally(() => {
    refilling = null;
  });
}

export function startShops() {
  if (READY_SETS <= 0) return;
  refill();
  setInterval(() => {
    for (const [id, s] of pressed) if (Date.now() - s.madeAtMs > KEEP_MS) pressed.delete(id);
    // Dates on a set must stay recent, so an old unused one is replaced.
    while (pool[0]?.stage === 'ready' && Date.now() - pool[0].madeAtMs > 24 * 3_600_000) pool.shift();
    refill();
  }, 60_000).unref();
}

/** Give the visitor a set of their own and start it. Each set is used once. */
export function pressShops(visitor) {
  const waiting = [...pressed.values()].filter((s) => !['done', 'failed'].includes(s.stage));
  if (waiting.some((s) => s.visitor === visitor.id)) throw new HttpError(409, 'Your two shops are already running.');
  if (waiting.length >= MAX_WAITING) throw new HttpError(429, 'Many people are pressing right now. Try again in a minute.');
  allow('shops', visitor);
  // A ready set, or else the one being prepared right now, or else a new one.
  const set = pool.find((s) => s.stage === 'ready') ?? pool[0] ?? newSet();
  if (pool.includes(set)) pool.splice(pool.indexOf(set), 1);
  set.prepared ??= prepareSet(set);
  set.visitor = visitor.id;
  pressed.set(set.id, set);
  void (async () => {
    await set.prepared;
    await runSet(set);
  })().catch((e) => fail(set, e));
  refill();
  return viewOf(set);
}

export function shopsState(visitor, id) {
  const set = pressed.get(String(id || ''));
  if (!set || set.visitor !== visitor.id) throw new HttpError(404, 'This run is no longer in memory. Press the button again.');
  return viewOf(set);
}

export function recordedShops() {
  if (!existsSync(RECORDED_PATH)) throw new HttpError(404, 'No recorded run.');
  return JSON.parse(readFileSync(RECORDED_PATH, 'utf8'));
}
export const shopsReady = () => pool.filter((s) => s.stage === 'ready').length;
