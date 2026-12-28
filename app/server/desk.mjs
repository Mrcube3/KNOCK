// The one-press test accounts on the New deal, buyer, door and spend pages.
// Each visitor has their own owner, buyers, thief and merchant.
import { C, HttpError, balanceOf, dollars, needDeal, needPositiveInt, nowSec, ok, readLook, server, withLink, FACTORY } from './context.mjs';
import { TEST_DOLLAR, deriveAll, keepersFlag, mint, openAccounts } from './accounts.mjs';
import { allow } from './limits.mjs';
import { createArgs, realPocket } from './pockets.mjs';

const BUYERS = ['buyer1', 'buyer2', 'thief'];
const ROLES = ['owner', ...BUYERS, 'merchant'];
export const LABELS = {
  owner: 'test owner',
  buyer1: 'test buyer 1 (clean)',
  buyer2: 'test buyer 2 (separate pocket)',
  thief: 'test thief (on the test list)',
  merchant: 'test merchant (gets paid)',
};
export const MAX_PRICE = dollars(500);
const WARNING_HOURS = 6;

export const deskKeys = (visitor) => deriveAll('desk', visitor.id, ROLES);

/** The accounts a run needs: an owner, three buyers and a merchant. */
export const peopleWants = (keys) => [
  { key: keys.owner, xlm: 8, money: undefined },
  ...BUYERS.map((b) => ({ key: keys[b], xlm: 4, money: 1000 })),
  { key: keys.merchant, xlm: 2, money: 0 },
];
export { ROLES };

const setups = new Map(); // visitor id -> { until, promise }

/** Make sure the visitor's accounts exist and their thief is on the list. */
async function ready(visitor) {
  const cur = setups.get(visitor.id);
  if (cur && cur.until > Date.now()) return cur.promise;
  const promise = (async () => {
    const keys = deskKeys(visitor);
    if (!(await C.accountExists(keys.owner.publicKey(), server))) {
      allow('setup', visitor);
      await openAccounts(peopleWants(keys), TEST_DOLLAR);
    }
    const look = await readLook(keys.thief.publicKey());
    if (!look.flagged || look.ends < nowSec() + 3600) {
      await keepersFlag(keys.thief, 1, nowSec() + WARNING_HOURS * 3600, keys.thief);
    }
    return keys;
  })();
  setups.set(visitor.id, { until: Date.now() + (WARNING_HOURS - 1) * 3_600_000, promise });
  promise.catch(() => setups.delete(visitor.id));
  return promise;
}
setInterval(() => {
  for (const [id, s] of setups) if (s.until <= Date.now()) setups.delete(id);
}, 600_000).unref();

/** What the list says about the visitor's buyers, or null before their first use. */
export async function deskLooks(visitor) {
  const keys = deskKeys(visitor);
  if (!(await C.accountExists(keys.owner.publicKey(), server))) return { ready: false, looks: null };
  const looks = await Promise.all(BUYERS.map((b) => readLook(keys[b].publicKey())));
  return { ready: true, looks: Object.fromEntries(BUYERS.map((b, i) => [b, looks[i]])) };
}

export async function deskCreate(visitor, body) {
  const terms = needDeal(body, MAX_PRICE);
  allow('send', visitor);
  const { owner } = await ready(visitor);
  const r = ok(
    await C.invokeAs(server, owner, FACTORY, 'create', createArgs(owner.publicKey(), terms, C.randomSaltHex()), { kind: 'factory' }),
    'factory.create',
  );
  return { ok: true, pocket: String(r.value), txHash: r.hash, link: C.txLink(r.hash) };
}

const OWNER_ACTIONS = ['open', 'pay', 'return', 'accept_unknown'];

/** One action by one of the visitor's own test accounts. The server picks the key; the contract still decides. */
export async function deskAction(visitor, body) {
  const action = String(body.action || '');
  const who = OWNER_ACTIONS.includes(action) ? 'owner' : String(body.account || '');
  const status = await realPocket(body.pocket);
  const pocket = body.pocket;
  if (status.coin !== TEST_DOLLAR.contract) throw new HttpError(400, 'test accounts only use test dollars');
  if (who === 'owner' && status.owner !== deskKeys(visitor).owner.publicKey()) {
    throw new HttpError(403, 'This pocket does not belong to your test owner, so this browser cannot act for its owner.');
  }
  allow('send', visitor);
  const keys = await ready(visitor);
  const send = async (key, fn, args) => withLink(await C.invokeAs(server, key, pocket, fn, args));

  if (action === 'knock' && BUYERS.includes(who)) {
    const price = BigInt(status.price);
    if (price > MAX_PRICE) throw new HttpError(400, 'Test buyers can pay up to 500 test dollars.');
    if ((await balanceOf(keys[who].publicKey())) < price) await mint(TEST_DOLLAR, keys[who].publicKey(), dollars(1000));
    return send(keys[who], 'knock', [C.argAddress(keys[who].publicKey())]);
  }
  if (action === 'back' && (who === 'owner' || BUYERS.includes(who))) {
    return send(keys[who], 'back', [C.argAddress(keys[who].publicKey())]);
  }
  if (action === 'open') return send(keys.owner, 'open', [C.argBytes32(status.deal), C.argBool(body.evenIfFlagged === true)]);
  if (action === 'pay') {
    if (body.to !== keys.merchant.publicKey()) throw new HttpError(400, 'The test owner can only pay your test merchant.');
    return send(keys.owner, 'pay', [C.argAddress(body.to), C.argI128(needPositiveInt(body.amount, 'amount'))]);
  }
  if (action === 'return') return send(keys.owner, 'return_to_sender', []);
  if (action === 'accept_unknown') return send(keys.owner, 'accept_unknown', []);
  throw new HttpError(400, 'unknown test action');
}
