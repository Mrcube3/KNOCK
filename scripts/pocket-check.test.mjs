// The pocket check, in the server and in the browser, against made-up ledger
// entries that are written to bytes and read back like a real answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '@stellar/stellar-sdk';
import { NotAPocket, requireRealPocket } from './lib/pocket-check.mjs';
import { POCKET_CODE_HASH, codeHashInEntry, instanceKey } from '../app/src/pocketCheck.ts';

const { xdr, StrKey, Address } = S;
const id = StrKey.encodeContract(Buffer.alloc(32, 1));
const LIST = StrKey.encodeContract(Buffer.alloc(32, 2));
const COIN = StrKey.encodeContract(Buffer.alloc(32, 3));
const COIN2 = StrKey.encodeContract(Buffer.alloc(32, 4));
const X = xdr.ContractExecutable;
const wasm = (hash) => X.contractExecutableWasm(Buffer.from(hash, 'hex'));
const shared = () =>
  X.contractExecutableExternalRef(
    new xdr.ContractExecutableExternalRef({ executableOwner: new Address(LIST).toScAddress(), tag: 'app' }),
  );

const entry = (executable) =>
  xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Address(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable, storage: null })),
    }),
  );

function serverWith(executable) {
  const s = new S.rpc.Server('https://example.invalid');
  s._getLedgerEntries = s.getLedgerEntries = async () => ({
    entries: executable ? [{ val: xdr.LedgerEntryData.fromXDR(entry(executable).toXDR()) }] : [],
    latestLedger: 1,
  });
  return s;
}

const cfg = { pocketWasmHash: POCKET_CODE_HASH, list: LIST, coins: [COIN, COIN2] };
const status = (over = {}) => async () => ({ list: LIST, coin: COIN, ...over });
const check = (executable, over) => requireRealPocket(serverWith(executable), id, cfg, status(over));

test('server: a real pocket passes, with either supported coin', async () => {
  assert.equal((await check(wasm(POCKET_CODE_HASH))).list, LIST);
  assert.equal((await check(wasm(POCKET_CODE_HASH), { coin: COIN2 })).coin, COIN2);
});
test('server: other code is refused, and its status is never read', async () => {
  let read = false;
  const spy = async () => {
    read = true;
  };
  await assert.rejects(requireRealPocket(serverWith(wasm('ab'.repeat(32))), id, cfg, spy), /not a KNOCK/);
  assert.equal(read, false);
});
test('server: a coin contract is refused', () => assert.rejects(check(X.contractExecutableStellarAsset()), /not a KNOCK/));
test('server: shared code is refused', () => assert.rejects(check(shared()), /not a KNOCK/));
test('server: an empty address is refused', () => assert.rejects(check(null), /not a KNOCK/));
test('server: another warning list is refused', () => assert.rejects(check(wasm(POCKET_CODE_HASH), { list: COIN }), /warning list/));
test('server: another coin is refused', () => assert.rejects(check(wasm(POCKET_CODE_HASH), { coin: LIST }), /coin/));
test('server: no answer from Stellar means refused', () => {
  const down = {
    getContractInstance: async () => {
      throw new Error('down');
    },
  };
  return assert.rejects(requireRealPocket(down, id, cfg, status()), NotAPocket);
});

const b64 = (executable) => entry(executable).toXDR('base64');

test('browser: asks the ledger for the same key as the SDK', () => {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  assert.equal(instanceKey(id), key.toXDR('base64'));
});
test('browser: reads the code hash of a plain Wasm contract', () => {
  assert.equal(codeHashInEntry(b64(wasm(POCKET_CODE_HASH)), id), POCKET_CODE_HASH);
  assert.equal(codeHashInEntry(b64(wasm('ab'.repeat(32))), id), 'ab'.repeat(32));
});
test('browser: a coin, shared code, another address and cut-off data have no code hash', () => {
  assert.equal(codeHashInEntry(b64(X.contractExecutableStellarAsset()), id), null);
  assert.equal(codeHashInEntry(b64(shared()), id), null);
  assert.equal(codeHashInEntry(b64(wasm(POCKET_CODE_HASH)), LIST), null);
  assert.equal(codeHashInEntry(b64(wasm(POCKET_CODE_HASH)).slice(0, 60), id), null);
});
