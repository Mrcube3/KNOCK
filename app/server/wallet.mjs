// The visitor's own wallet (Varial). The server prepares transactions and passes signed ones
// on. It never holds the visitor's key.
import { Contract, Operation, TransactionBuilder, rpc, scValToNative } from '@stellar/stellar-sdk';
import { C, FACTORY, HttpError, needAccount, needAddress, needDeal, needPositiveInt, server, dollars } from './context.mjs';
import { TEST_DOLLAR, mint } from './accounts.mjs';
import { createArgs, predictPocket, realPocket } from './pockets.mjs';

const MAX_XDR = 50_000;
const SIGN_SECONDS = 180;

/** The contract call for each wallet action. Every one of them checks the pocket first. */
async function callFor(action, from, body) {
  if (action === 'create') {
    const terms = needDeal(body);
    const salt = C.randomSaltHex();
    return { contract: FACTORY, fn: 'create', args: createArgs(from, terms, salt), pocket: await predictPocket(from, salt) };
  }
  const status = await realPocket(body.pocket);
  const calls = {
    knock: () => ['knock', [C.argAddress(from)]],
    back: () => ['back', [C.argAddress(from)]],
    open: () => ['open', [C.argBytes32(status.deal), C.argBool(body.evenIfFlagged === true)]],
    pay: () => ['pay', [C.argAddress(needAddress(body.to, 'recipient')), C.argI128(needPositiveInt(body.amount, 'amount'))]],
    return: () => ['return_to_sender', []],
    accept_unknown: () => ['accept_unknown', []],
  };
  if (!Object.hasOwn(calls, action)) throw new HttpError(400, 'unknown action');
  const [fn, args] = calls[action]();
  return { contract: body.pocket, fn, args };
}

async function builderFor(address) {
  if (!(await C.accountExists(address, server))) throw new HttpError(400, 'This account is not funded yet. Use "Get test XLM" first.');
  return new TransactionBuilder(await C.getAccount(server, address), { fee: '100000', networkPassphrase: C.NETWORK_PASSPHRASE });
}

export async function prepareWalletTx(body) {
  const from = needAccount(body.address, 'wallet address');
  const { contract, fn, args, pocket } = await callFor(String(body.action || ''), from, body);
  const kind = contract === FACTORY ? 'factory' : 'pocket';
  const tx = (await builderFor(from)).addOperation(new Contract(contract).call(fn, ...args)).setTimeout(SIGN_SECONDS).build();
  const sim = await C.simulate(server, tx, kind);
  if (!rpc.Api.isSimulationSuccess(sim)) return { ok: false, refused: true, sent: false, error: C.describeSimError(sim, kind) };
  return { ok: true, xdr: rpc.assembleTransaction(tx, sim).build().toXDR(), ...(pocket ? { pocket } : {}) };
}

function readSigned(body) {
  const signed = String(body.signedXdr || '');
  if (!signed || signed.length > MAX_XDR) throw new HttpError(400, 'missing signed transaction');
  try {
    return TransactionBuilder.fromXDR(signed, C.NETWORK_PASSPHRASE);
  } catch {
    throw new HttpError(400, 'could not read the signed transaction');
  }
}

async function passOn(tx) {
  const sent = await C.broadcast(server, tx);
  const link = C.txLink(sent.hash);
  if (sent.status === 'ERROR') {
    const code = sent.errorResult?.result?.type;
    return { ok: false, sent: false, error: { message: `The network rejected the transaction${code ? ` (${code})` : ''}.` } };
  }
  let final;
  try {
    final = await C.pollTx(server, sent.hash, tx, (SIGN_SECONDS + 20) * 1000);
  } catch (e) {
    return { ok: false, sent: true, hash: sent.hash, link, error: { message: e.message } };
  }
  const done = { hash: sent.hash, txHash: sent.hash, link };
  if (final.status !== 'SUCCESS') return { ok: false, failedOnChain: true, ...done, error: { message: 'transaction failed on chain' } };
  return { ok: true, status: 'SUCCESS', ...done, value: final.returnValue === undefined ? null : scValToNative(final.returnValue) };
}

export async function submitWalletTx(body) {
  const tx = readSigned(body);
  const calls = C.contractCallsIn(tx.toXDR());
  if (calls.length !== 1) throw new HttpError(400, 'expected one KNOCK contract call');
  if (calls[0].contract !== FACTORY) await realPocket(calls[0].contract);
  return passOn(tx);
}

// ---------------------------------------------------- test XLM and dollars

export async function walletBalance(address) {
  const account = await C.accountEntry(server, address);
  const held = account ? await C.trustlineBalance(server, address, TEST_DOLLAR.asset) : null;
  return {
    address,
    funded: account !== null,
    xlm: account ? String(Number(account.balance) / 1e7) : '0',
    hasTrustline: held !== null,
    testDollars: String(held ?? 0n),
  };
}

export async function prepareTrustline(address) {
  if ((await C.trustlineBalance(server, address, TEST_DOLLAR.asset)) !== null) return { ok: true, hasTrustline: true };
  const tx = (await builderFor(address)).addOperation(Operation.changeTrust({ asset: TEST_DOLLAR.asset })).setTimeout(SIGN_SECONDS).build();
  return { ok: true, hasTrustline: false, xdr: tx.toXDR() };
}

export async function submitTrustline(body) {
  const tx = readSigned(body);
  const [op, ...others] = tx.operations;
  if (others.length || op?.type !== 'changeTrust') throw new HttpError(400, 'expected one trustline operation');
  return passOn(tx);
}

export async function giveTestDollars(address) {
  if ((await C.trustlineBalance(server, address, TEST_DOLLAR.asset)) === null) {
    return { ok: false, needsTrustline: true, error: { message: 'Add the KNOCKUSD trustline first.', needsTrustline: true } };
  }
  const r = await mint(TEST_DOLLAR, address, dollars(1000));
  return { ok: true, hash: r.hash, link: C.txLink(r.hash), amount: String(dollars(1000)) };
}
