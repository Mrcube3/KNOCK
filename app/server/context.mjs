// What every part of the server shares: keys, chain clients, addresses and
// input checks. Secrets stay in this process.
import { StrKey } from '@stellar/stellar-sdk';
import { existsSync, readFileSync } from 'node:fs';
import * as C from '../../scripts/lib/chain.mjs';

export { C };

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function stop(message) {
  console.error(message);
  process.exit(1);
}

export const deployments = C.loadDeployments() ?? stop('Missing deployments/testnet.json. Run `npm run deploy` first.');
export const demo = existsSync(C.DEMO_PATH)
  ? JSON.parse(readFileSync(C.DEMO_PATH, 'utf8'))
  : stop('Missing deployments/demo.json. Run `npm run deploy:demo` first.');

const env = C.loadEnv();
export const KEY = {};
for (const name of ['DEPLOYER_SECRET', 'ISSUER_SECRET', 'KEEPER1_SECRET', 'KEEPER2_SECRET', ...C.DEMO_SECRET_NAMES]) {
  if (!env[name]) stop(`Missing ${name} in .env. Run \`npm run deploy\` first.`);
  KEY[name] = C.keypairOf(env, name);
}
export const PUB = Object.fromEntries(Object.entries(KEY).map(([n, k]) => [n, k.publicKey()]));
if (deployments.testDollar.issuer !== PUB.ISSUER_SECRET || demo.coin.issuer !== PUB.DEMO_ISSUER_SECRET) {
  stop('The keys in .env do not match the files in deployments/. Run `npm run deploy` first.');
}

export const server = C.getServer();
export const { list: LIST, factory: FACTORY, testDollar: COIN, pocketWasmHash: POCKET_HASH } = deployments.contracts;
export const DEMO_COIN = demo.coin.contract;

const DOLLAR = 10_000_000n;
export const dollars = (n) => BigInt(n) * DOLLAR;
export const DAY = 86_400;
export const nowSec = () => Math.floor(Date.now() / 1000);

/** Read a contract. Reads are free and need no signature. */
export const read = (contract, fn, args = []) => C.readContract(server, PUB.DEPLOYER_SECRET, contract, fn, args);

export async function readLook(who) {
  return C.decodeLook(await read(LIST, 'look', [C.argAddress(who)]));
}
export async function readListMeta() {
  const [version, confirmed] = await Promise.all([read(LIST, 'version'), read(LIST, 'confirmed_at')]);
  return { version: Number(version), confirmed: Number(confirmed) };
}
export async function balanceOf(address, coin = COIN) {
  return BigInt(await read(coin, 'balance', [C.argAddress(address)]));
}

/** The result of a chain action, or an error that says what failed. */
export function ok(r, what) {
  if (!r?.ok) throw new HttpError(502, `${what} failed: ${r?.error ? r.error.message : 'unknown error'}`);
  return r;
}
export const withLink = (r) => ({ ...r, link: r.hash ? C.txLink(r.hash) : undefined });

// ------------------------------------------------------------ input checks

const isAccount = (s) => typeof s === 'string' && StrKey.isValidEd25519PublicKey(s);
const isContract = (s) => typeof s === 'string' && StrKey.isValidContract(s);

function need(valid, message) {
  if (!valid) throw new HttpError(400, message);
}
export function needAccount(s, what = 'address') {
  need(isAccount(s), `${what} must be a Stellar account address (G...)`);
  return s;
}
export function needContract(s, what = 'contract') {
  need(isContract(s), `${what} must be a contract address (C...)`);
  return s;
}
export function needAddress(s, what = 'address') {
  need(isAccount(s) || isContract(s), `${what} must be a Stellar account or contract address`);
  return s;
}
export function needHex32(s, what) {
  need(typeof s === 'string' && /^[0-9a-fA-F]{64}$/.test(s), `${what} must be 32 bytes of hex`);
  return s.toLowerCase();
}
export function needPositiveInt(s, what, max = 10n ** 18n) {
  need(typeof s === 'string' && /^[0-9]{1,30}$/.test(s), `${what} must be a whole number of base units, written as a string`);
  const n = BigInt(s);
  need(n > 0n, `${what} must be more than zero`);
  need(n <= max, `${what} is too large`);
  return n;
}
export function needLastDay(n) {
  need(Number.isInteger(n) && n > nowSec(), 'last day must be a future unix time in seconds');
  return n;
}
/** The checked terms of a new deal in our test dollar. */
export function needDeal(body, maxPrice) {
  const coin = needContract(body.coin, 'coin');
  need(coin === COIN, 'this build only supports our test dollar (KNOCKUSD)');
  return {
    deal: needHex32(body.deal, 'deal fingerprint'),
    coin,
    price: needPositiveInt(body.price, 'price', maxPrice),
    lastDay: needLastDay(body.lastDay),
  };
}
