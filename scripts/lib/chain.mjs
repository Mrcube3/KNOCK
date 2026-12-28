// Shared Stellar testnet helpers for the deploy script and the local server.
// Every key used here is a throwaway testnet key read from .env (git-ignored).
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Address,
  Asset,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '..', '..');
export const ENV_PATH = join(ROOT, '.env');
export const DEPLOYMENTS_PATH = join(ROOT, 'deployments', 'testnet.json');

export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const FRIENDBOT_URL = 'https://friendbot.stellar.org';
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const EXPLORER = 'https://stellar.expert/explorer/testnet';

/**
 * The most we offer to get into a ledger, in stroops (0.01 test XLM). Stellar
 * charges the going rate, not the offer. The 100 stroop minimum is dropped
 * when testnet is busy.
 */
const INCLUSION_FEE = '100000';

export const TEST_DOLLAR = { code: 'KNOCKUSD', decimals: 7 };

export const SECRET_NAMES = [
  'DEPLOYER_SECRET',
  'ISSUER_SECRET',
  'KEEPER1_SECRET',
  'KEEPER2_SECRET',
  'KEEPER3_SECRET',
  'JUDGE_OWNER_SECRET',
  'JUDGE_BUYER1_SECRET',
  'JUDGE_BUYER2_SECRET',
  'JUDGE_THIEF_SECRET',
  'JUDGE_MERCHANT_SECRET',
];

export const POCKET_ERRORS = {
  1: 'NotBuyerOrOwner',
  2: 'WrongState',
  3: 'WrongDeal',
  4: 'Flagged',
  5: 'OldList',
  6: 'BadList',
  7: 'Expired',
  8: 'NotExactPrice',
  9: 'NothingToReturn',
  10: 'NotEnough',
  11: 'ZeroAmount',
  12: 'UnknownSender',
  13: 'NotAccepted',
  14: 'TransferMismatch',
  15: 'NoPayment',
};

export const LIST_ERRORS = {
  1: 'NotKeeper',
  2: 'SameKeeper',
  3: 'ReasonRequired',
  4: 'EndNotInFuture',
  5: 'NoActiveWarning',
};

export const FACTORY_ERRORS = {
  1: 'ZeroPrice',
  2: 'LastDayPassed',
  3: 'AlreadyCreated',
};

export const STATE_NAMES = ['Empty', 'Waiting', 'Accepted', 'Returned'];

// ----------------------------------------------------------------- env file

export function readEnvFile() {
  const out = {};
  if (!existsSync(ENV_PATH)) return out;
  for (const line of readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export function loadEnv() {
  return { ...readEnvFile(), ...pickProcessEnv() };
}

function pickProcessEnv() {
  const out = {};
  for (const k of [...SECRET_NAMES, 'PORT']) {
    if (process.env[k]) out[k] = process.env[k];
  }
  return out;
}

export function saveEnv(updates) {
  let lines = existsSync(ENV_PATH)
    ? readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)
    : [
        '# Throwaway TESTNET keys only. Never commit this file.',
        `STELLAR_RPC_URL=${RPC_URL}`,
        `STELLAR_HORIZON_URL=${HORIZON_URL}`,
        `STELLAR_NETWORK_PASSPHRASE=${NETWORK_PASSPHRASE}`,
        `STELLAR_FRIENDBOT_URL=${FRIENDBOT_URL}`,
      ];
  for (const [key, value] of Object.entries(updates)) {
    const idx = lines.findIndex((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
    if (idx >= 0) lines[idx] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
  }
  writeFileSync(ENV_PATH, lines.join('\n'));
  try {
    chmodSync(ENV_PATH, 0o600);
  } catch {
    // chmod is best effort; the file is git-ignored either way.
  }
}

/** Create any missing throwaway keys in .env. Returns { env, made }. */
export function ensureThrowawayKeys() {
  const env = loadEnv();
  const made = [];
  const updates = {};
  for (const name of SECRET_NAMES) {
    if (!env[name]) {
      const kp = Keypair.random();
      updates[name] = kp.secret();
      env[name] = updates[name];
      made.push(name);
    } else if (!StrKey.isValidEd25519SecretSeed(env[name])) {
      throw new Error(`${name} in .env is not a valid Stellar secret seed`);
    }
  }
  if (Object.keys(updates).length) saveEnv(updates);
  return { env, made };
}

export function keypairOf(env, name) {
  const secret = env[name];
  if (!secret) throw new Error(`missing ${name} in .env`);
  return Keypair.fromSecret(secret);
}

export function publicOf(env, name) {
  return keypairOf(env, name).publicKey();
}

export function loadDeployments() {
  if (!existsSync(DEPLOYMENTS_PATH)) return null;
  return JSON.parse(readFileSync(DEPLOYMENTS_PATH, 'utf8'));
}

export function saveDeployments(d) {
  writeFileSync(DEPLOYMENTS_PATH, JSON.stringify(d, null, 2) + '\n');
}

// ------------------------------------------------------------------ network

export function getServer() {
  return new rpc.Server(RPC_URL, { allowHttp: false, timeout: 30000 });
}

export function getHorizon() {
  return new Horizon.Server(HORIZON_URL);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** True for testnet RPC congestion/transport errors that are safe to retry. */
export function isTransientRpcError(err) {
  const msg = typeof err === 'string' ? err : String((err && err.message) || err || '');
  return /preflight queue full|try again|retry later|try_again_later|timed out|timeout|econnreset|econnrefused|socket hang up|fetch failed|network error|rate limit|too many requests|http 429|http 502|http 503|http 504|service unavailable|temporarily unavailable|overloaded|rpc send failed/i.test(
    msg,
  );
}

/**
 * Retry a transient RPC operation with short exponential backoff.
 * Only call this for operations that have not sent a transaction yet, or
 * where a thrown error is marked `retryable` (the network rejected it).
 */
export async function retryTransient(fn, { attempts = 6, baseMs = 700, maxMs = 4000 } = {}) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn(i);
    } catch (e) {
      lastError = e;
      if (i === attempts - 1 || !(e && (e.retryable || isTransientRpcError(e)))) throw e;
      await sleep(Math.min(maxMs, baseMs * 2 ** i) + Math.floor(Math.random() * 200));
    }
  }
  throw lastError;
}

function retryableError(message) {
  const e = new Error(message);
  e.retryable = true;
  return e;
}

const RETRYABLE_TX_RESULTS = new Set(['txBadSeq', 'txTooEarly', 'txTooLate', 'txInternalError']);

export async function accountExists(address) {
  const res = await fetch(`${HORIZON_URL}/accounts/${address}`);
  return res.ok;
}

/** Friendbot funds a new testnet account with test XLM. No-op if it exists. */
export async function fundWithXlm(address) {
  if (await accountExists(address)) return false;
  const res = await fetch(`${FRIENDBOT_URL}/?addr=${encodeURIComponent(address)}`);
  if (!res.ok && res.status !== 400) {
    throw new Error(`friendbot refused ${address}: HTTP ${res.status}`);
  }
  for (let i = 0; i < 20; i++) {
    if (await accountExists(address)) return true;
    await sleep(1000);
  }
  throw new Error(`friendbot funded ${address} but Horizon does not show the account yet`);
}

export async function ensureTruslineFor(kp, asset) {
  const horizon = getHorizon();
  const acc = await horizon.loadAccount(kp.publicKey());
  const has = (acc.balances || []).some(
    (b) =>
      b.asset_type !== 'native' &&
      b.asset_code === asset.getCode() &&
      b.asset_issuer === asset.getIssuer(),
  );
  if (has) return null;
  const tx = new TransactionBuilder(acc, { fee: INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.changeTrust({ asset }))
    .setTimeout(60)
    .build();
  tx.sign(kp);
  const r = await horizon.submitTransaction(tx);
  return r.hash;
}

export function testDollarAsset(issuerPublic) {
  return new Asset(TEST_DOLLAR.code, issuerPublic);
}

// ------------------------------------------------------------------- encode

export function argAddress(a) {
  return Address.fromString(a).toScVal();
}

export function argI128(v) {
  return nativeToScVal(BigInt(v), { type: 'i128' });
}

export function argU64(v) {
  return nativeToScVal(BigInt(v), { type: 'u64' });
}

export function argU32(v) {
  return nativeToScVal(Number(v), { type: 'u32' });
}

export function argBool(v) {
  return nativeToScVal(Boolean(v), { type: 'bool' });
}

export function argBytes(hex) {
  const clean = String(hex).replace(/^0x/, '');
  if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2 !== 0) {
    throw new Error('expected hex bytes');
  }
  return nativeToScVal(Buffer.from(clean, 'hex'), { type: 'bytes' });
}

export function argBytes32(hex) {
  const clean = String(hex).replace(/^0x/, '');
  if (clean.length !== 64) throw new Error('expected 32 bytes of hex');
  return argBytes(clean);
}

export function hexOf(buf) {
  return Buffer.from(buf).toString('hex');
}

export function randomSaltHex() {
  return randomBytes(32).toString('hex');
}

// ------------------------------------------------------------------- errors

export function describeSimError(sim, kind = 'pocket') {
  const raw = sim && sim.error ? String(sim.error) : 'simulation failed';
  const m = raw.match(/Error\(Contract, #(\d+)\)/);
  const table = kind === 'list' ? LIST_ERRORS : kind === 'factory' ? FACTORY_ERRORS : POCKET_ERRORS;
  if (m) {
    const code = Number(m[1]);
    const name = table[code] || `ContractError${code}`;
    return { message: `${name} (${kind} contract error ${code})`, code, name, raw };
  }
  const m2 = raw.match(/Error\(Auth, ([^)]+)\)/);
  if (m2) return { message: `not authorized: ${m2[1].toLowerCase()}`, raw };
  return { message: raw.replace(/^HostError:\s*/, ''), raw };
}

// --------------------------------------------------------------- simulation

export async function getAccount(server, publicKey) {
  return retryTransient(() => server.getAccount(publicKey), { attempts: 5, baseMs: 400, maxMs: 3000 });
}

export async function readContract(server, sourcePublic, contractId, fn, args = []) {
  return retryTransient(async () => {
    const account = await getAccount(server, sourcePublic);
    const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
      .addOperation(new Contract(contractId).call(fn, ...args))
      .setTimeout(60)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(sim) || sim.result === undefined) {
      const err = describeSimError(sim);
      if (isTransientRpcError(err.raw || err.message)) throw retryableError(err.raw || err.message);
      throw new Error(`read ${fn} failed: ${JSON.stringify(err)}`);
    }
    return scValToNative(sim.result.retval);
  });
}

export async function pollTx(server, hash, signedTx = null, timeoutMs = 100_000) {
  const maxTime = Number(signedTx?.timeBounds?.maxTime || 0);
  const start = Date.now();
  let lastResend = start;
  for (;;) {
    let r = null;
    try {
      r = await server.getTransaction(hash);
    } catch (e) {
      // A read error while waiting is not proof the transaction failed.
      if (!isTransientRpcError(e)) throw e;
    }
    if (r && r.status !== 'NOT_FOUND') return r;
    // A ledger closed after the transaction's time limit and it is in none of
    // them, so it can never run. Building a new one cannot pay twice.
    if (r && maxTime && Number(r.latestLedgerCloseTime) > maxTime) {
      throw retryableError(`transaction ${hash} expired before the network included it`);
    }
    const now = Date.now();
    if (now - start > timeoutMs) throw new Error(`transaction ${hash} not confirmed after ${timeoutMs} ms`);
    // Re-broadcast the exact same signed transaction (same hash, cannot run
    // twice) when testnet RPC drops it. This is safe and helps under load.
    if (signedTx && now - lastResend >= 12_000) {
      lastResend = now;
      try {
        await server.sendTransaction(signedTx);
      } catch {
        // keep polling; getTransaction is the source of truth
      }
    }
    await sleep(900);
  }
}

/**
 * Simulate an invocation with `sourceKp` as transaction source.
 * `signers` maps address -> Keypair for any extra address auth entries.
 * Returns real chain results and real refusal answers; never fakes one.
 */
export async function invokeAs(server, sourceKp, contractId, fn, args = [], opts = {}) {
  return retryTransient(() => invokeAsOnce(server, sourceKp, contractId, fn, args, opts));
}

async function invokeAsOnce(server, sourceKp, contractId, fn, args = [], opts = {}) {
  const { signers = {}, kind = 'pocket' } = opts;
  const account = await getAccount(server, sourceKp.publicKey());
  const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) {
    const err = describeSimError(sim, kind);
    if (isTransientRpcError(err.raw || err.message)) throw retryableError(err.raw || err.message);
    return { ok: false, refused: true, sent: false, error: err };
  }
  const rawAuth = (sim.result && sim.result.auth) || [];
  const all = new Map([[sourceKp.publicKey(), sourceKp]]);
  for (const [addr, kp] of Object.entries(signers)) all.set(addr, kp);

  let auth = [];
  for (const entry of rawAuth) {
    const creds = entry.credentials;
    if (creds.type === 'sorobanCredentialsAddress' || creds.type === 'sorobanCredentialsAddressV2') {
      const addr = Address.fromScAddress(creds.value.address).toString();
      const kp = all.get(addr);
      if (!kp) throw new Error(`missing signer for authorization entry of ${addr}`);
      auth.push(await authorizeEntry(entry, kp, sim.latestLedger + 100, NETWORK_PASSPHRASE));
    } else {
      auth.push(entry);
    }
  }

  const op = tx.operations[0];
  let builder = rpc.assembleTransaction(tx, sim);
  if (rawAuth.length > 0) {
    builder = builder.clearOperations().addOperation(
      Operation.invokeHostFunction({
        source: sourceKp.publicKey(),
        func: op.func,
        auth,
      }),
    );
  }
  const finalTx = builder.build();
  finalTx.sign(sourceKp);

  let sent;
  try {
    sent = await server.sendTransaction(finalTx);
  } catch (e) {
    return { ok: false, sent: false, error: { message: `RPC send failed: ${e.message}` } };
  }
  if (sent.status === 'ERROR') {
    const code = sent.errorResult && sent.errorResult.result ? sent.errorResult.result.type : '';
    const detail = sent.errorResult ? sent.errorResult.toXDR('hex').slice(0, 80) : 'rejected by RPC';
    // These mean the network rejected the tx before including it, so a fresh
    // account sequence + simulation can be tried without moving money twice.
    if (RETRYABLE_TX_RESULTS.has(code)) throw retryableError(`transaction rejected (${code}): ${detail}`);
    return { ok: false, sent: false, hash: sent.hash, error: { message: `transaction rejected: ${detail}` } };
  }
  if (sent.status === 'TRY_AGAIN_LATER') throw retryableError('RPC asked to try again later');
  const final = await pollTx(server, sent.hash, finalTx);
  if (final.status !== 'SUCCESS') {
    return {
      ok: false,
      sent: true,
      failedOnChain: true,
      hash: sent.hash,
      txHash: sent.hash,
      status: final.status,
      error: { message: 'transaction failed on chain' },
    };
  }
  let value = null;
  if (final.returnValue !== undefined) value = scValToNative(final.returnValue);
  return { ok: true, sent: true, hash: sent.hash, txHash: sent.hash, status: 'SUCCESS', value };
}

// --------------------------------------------------------------- deploying

export async function uploadWasm(server, kp, wasmBytes) {
  return retryTransient(() => uploadWasmOnce(server, kp, wasmBytes));
}

async function uploadWasmOnce(server, kp, wasmBytes) {
  const account = await getAccount(server, kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.uploadContractWasm({ wasm: wasmBytes }))
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') throw new Error(`upload wasm rejected: ${sent.status}`);
  const final = await pollTx(server, sent.hash, prepared);
  if (final.status !== 'SUCCESS') throw new Error(`upload wasm failed on chain: ${final.status}`);
  return { hash: sent.hash, wasmHash: createHash('sha256').update(wasmBytes).digest() };
}

function contractIdFromAddress(deployer, salt) {
  const networkId = createHash('sha256').update(Buffer.from(NETWORK_PASSPHRASE)).digest();
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId,
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployer).toScAddress(),
          salt: Buffer.from(salt),
        }),
      ),
    }),
  );
  const id = createHash('sha256').update(preimage.toXDR()).digest();
  return StrKey.encodeContract(id);
}

export async function deployFromAccount(server, kp, wasmHash, constructorArgs, salt = randomBytes(32)) {
  return retryTransient(() => deployFromAccountOnce(server, kp, wasmHash, constructorArgs, salt));
}

async function deployFromAccountOnce(server, kp, wasmHash, constructorArgs, salt) {
  const expected = contractIdFromAddress(kp.publicKey(), salt);
  const account = await getAccount(server, kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(
      Operation.createCustomContract({
        address: Address.fromString(kp.publicKey()),
        wasmHash,
        constructorArgs,
        salt,
      }),
    )
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') {
    const r = sent.errorResult;
    throw new Error(`deploy rejected: ${r ? r.toXDR('hex').slice(0, 120) : sent.status}`);
  }
  const final = await pollTx(server, sent.hash, prepared);
  if (final.status !== 'SUCCESS') throw new Error(`deploy failed on chain: ${final.status}`);
  let returned = null;
  if (final.returnValue !== undefined) returned = scValToNative(final.returnValue);
  if (returned && returned !== expected) {
    throw new Error(`deployed address ${returned} differs from prediction ${expected}`);
  }
  return { contractId: expected, hash: sent.hash };
}

export function sacContractId(asset) {
  const networkId = createHash('sha256').update(Buffer.from(NETWORK_PASSPHRASE)).digest();
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId,
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAsset(asset.toXdrObject()),
    }),
  );
  return StrKey.encodeContract(createHash('sha256').update(preimage.toXDR()).digest());
}

export async function contractExists(server, contractId) {
  try {
    await server.getContractInstance(contractId);
    return true;
  } catch {
    return false;
  }
}

export async function deploySac(server, issuerKp, asset) {
  return retryTransient(() => deploySacOnce(server, issuerKp, asset));
}

async function deploySacOnce(server, issuerKp, asset) {
  const account = await getAccount(server, issuerKp.publicKey());
  const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.createStellarAssetContract({ asset }))
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(issuerKp);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') throw new Error('create SAC rejected');
  const final = await pollTx(server, sent.hash, prepared);
  if (final.status !== 'SUCCESS') throw new Error(`create SAC failed on chain: ${final.status}`);
  let returned = null;
  if (final.returnValue !== undefined) returned = scValToNative(final.returnValue);
  const expected = sacContractId(asset);
  if (returned && returned !== expected) {
    throw new Error(`SAC address ${returned} differs from prediction ${expected}`);
  }
  return { contractId: expected, hash: sent.hash };
}

// ------------------------------------------------- which pocket did a tx touch

/** The contract calls a transaction makes directly: [{ contract, fn, args }]. */
export function contractCallsIn(envelopeXdr) {
  const parsed = TransactionBuilder.fromXDR(envelopeXdr, NETWORK_PASSPHRASE);
  const tx = parsed.innerTransaction ?? parsed; // unwrap a fee bump
  return tx.operations
    .filter((op) => op.type === 'invokeHostFunction' && op.func.type === 'hostFunctionTypeInvokeContract')
    .map((op) => {
      const call = op.func.invokeContract;
      return {
        contract: Address.fromScAddress(call.contractAddress).toString(),
        fn: String(call.functionName),
        args: call.args.map((a) => scValToNative(a)),
      };
    });
}

/**
 * What a transaction did to one pocket, or null if it did not touch it:
 * a call on the pocket itself, the factory call that created it, or test
 * dollars pushed straight to its address. `addressFor(owner, saltHex)` asks
 * the factory which address a create call produces.
 */
export async function pocketActionIn(calls, { pocket, factory, coin, addressFor }) {
  for (const { contract, fn, args } of calls) {
    if (contract === pocket) return fn;
    if (contract === coin && fn === 'transfer' && String(args[1]) === pocket) return 'push';
    if (contract === factory && fn === 'create' && (await addressFor(String(args[0]), hexOf(args[5]))) === pocket) {
      return 'create';
    }
  }
  return null;
}

// ------------------------------------------------------------------ decoding

/** Turn contracttype values decoded by scValToNative into plain page data. */
export function decodeStatus(raw) {
  const state = Array.isArray(raw.state) ? raw.state[0] : raw.state;
  let note = null;
  if (Array.isArray(raw.note) && raw.note[0] === 'Note') {
    const n = raw.note[1];
    const from = Array.isArray(n.from) && n.from[0] === 'Known'
      ? { kind: 'known', address: String(n.from[1]) }
      : { kind: 'unknown', address: null };
    note = {
      from,
      coin: String(n.coin),
      amount: String(n.amount),
      deal: hexOf(n.deal),
      knocked: Number(n.knocked),
      accepted: Number(n.accepted),
      list_version: Number(n.list_version),
      warned: Boolean(n.warned),
      accepted_anyway: Boolean(n.accepted_anyway),
    };
  }
  return {
    owner: String(raw.owner),
    coin: String(raw.coin),
    price: String(raw.price),
    deal: hexOf(raw.deal),
    last_day: Number(raw.last_day),
    list: String(raw.list),
    state,
    buyer: raw.buyer ? String(raw.buyer) : null,
    knocked_at: Number(raw.knocked_at),
    accepted_at: Number(raw.accepted_at),
    left: String(raw.left),
    real: String(raw.real),
    unknown: String(raw.unknown),
    taken_back: String(raw.taken_back),
    expired: Boolean(raw.expired),
    spent: String(raw.spent),
    returned: String(raw.returned),
    note,
  };
}

export function decodeLook(raw) {
  return {
    flagged: Boolean(raw.flagged),
    version: Number(raw.version),
    confirmed: Number(raw.confirmed),
    reason: Number(raw.reason),
    since: Number(raw.since),
    ends: Number(raw.ends),
  };
}

export function decodePage(raw) {
  return {
    items: (raw.items || []).map(String),
    total: Number(raw.total),
    page: Number(raw.page),
    page_size: Number(raw.page_size),
  };
}

export function txLink(hash) {
  return `${EXPLORER}/tx/${hash}`;
}

export function contractLink(id) {
  return `${EXPLORER}/contract/${id}`;
}

export function accountLink(id) {
  return `${EXPLORER}/account/${id}`;
}
