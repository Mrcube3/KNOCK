// Test accounts. Each visitor and each run gets its own, so two people never
// disturb each other. They are all derived from one secret seed, which means
// there is one secret to protect and nothing to store.
import { createHmac } from 'node:crypto';
import { Asset, Keypair, Operation } from '@stellar/stellar-sdk';
import { C, COIN, FACTORY, KEY, LIST, PUB, demo, deployments, ok, server } from './context.mjs';
import { createArgs } from './pockets.mjs';
import { dealFingerprintHex, encodeDealFragment, randomSecretHex } from '../../scripts/lib/deal.mjs';

export const TEST_DOLLAR = { asset: C.testDollarAsset(deployments.testDollar.issuer), issuer: KEY.ISSUER_SECRET, contract: COIN };
export const DEMO_DOLLAR = {
  asset: new Asset(demo.coin.code, demo.coin.issuer),
  issuer: KEY.DEMO_ISSUER_SECRET,
  contract: demo.coin.contract,
};

export function derive(group, id, role) {
  const seed = createHmac('sha256', KEY.DEMO_MASTER_SECRET.rawSecretKey()).update(`${group}:${id}:${role}`).digest();
  return Keypair.fromRawEd25519Seed(seed);
}
export const deriveAll = (group, id, roles) => Object.fromEntries(roles.map((r) => [r, derive(group, id, r)]));

/**
 * Create accounts in one transaction, paid by the demo's own funder.
 * `wants`: [{ key, xlm, money? }] - `money` also opens a trustline and pays
 * that much of the coin.
 */
export async function openAccounts(wants, coin) {
  const ops = wants.map(({ key, xlm }) => Operation.createAccount({ destination: key.publicKey(), startingBalance: String(xlm) }));
  const signers = [];
  for (const { key, money } of wants) {
    if (money === undefined) continue;
    signers.push(key);
    ops.push(Operation.changeTrust({ asset: coin.asset, source: key.publicKey() }));
    if (money > 0) {
      ops.push(Operation.payment({ destination: key.publicKey(), asset: coin.asset, amount: String(money), source: coin.issuer.publicKey() }));
    }
  }
  return ok(await C.sendClassic(server, KEY.DEPLOYER_SECRET, ops, [...signers, coin.issuer]), 'creating test accounts');
}

/** Pay new test coins to an account that already accepts them. */
export async function mint(coin, to, amount) {
  return ok(await C.invokeAs(server, coin.issuer, coin.contract, 'mint', [C.argAddress(to), C.argI128(amount)]), 'test dollars');
}

/** Create one pocket for `owner`, with a new random deal secret. */
export async function openPocket(owner, terms) {
  const deal = { ...terms, price: String(terms.price), secret: randomSecretHex() };
  const fp = dealFingerprintHex(deal);
  const r = ok(
    await C.invokeAs(server, owner, FACTORY, 'create', createArgs(owner.publicKey(), { ...terms, deal: fp }, C.randomSaltHex()), { kind: 'factory' }),
    'creating a pocket',
  );
  return { pocket: String(r.value), deal: { ...deal, fp, fragment: encodeDealFragment(deal) }, tx: r.hash };
}

// ---------------------------------------------------------------- keepers
// Keepers only ever flag addresses this server derived. `payer` sends the
// transaction, so keepers acting for two visitors do not wait for each other.

const twoKeepers = [C.argAddress(PUB.KEEPER1_SECRET), C.argAddress(PUB.KEEPER2_SECRET)];
const keeperKeys = { [PUB.KEEPER1_SECRET]: KEY.KEEPER1_SECRET, [PUB.KEEPER2_SECRET]: KEY.KEEPER2_SECRET };

export async function keepersFlag(who, reason, ends, payer) {
  const args = [...twoKeepers, C.argAddress(who.publicKey()), C.argU32(reason), C.argU64(ends)];
  return ok(await C.invokeAs(server, payer, LIST, 'flag', args, { signers: keeperKeys, kind: 'list' }), 'keepers flag');
}

export async function keeperConfirm() {
  const args = [C.argAddress(PUB.KEEPER1_SECRET)];
  return ok(await C.invokeAs(server, KEY.KEEPER1_SECRET, LIST, 'confirm', args, { kind: 'list' }), 'keeper confirm');
}
