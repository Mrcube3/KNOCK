// Is this address really a KNOCK pocket?
//
// Real only if ALL of these are true:
//   1. the ledger says the address runs plain Wasm code with the pinned hash
//   2. its warning list is our list
//   3. its coin is a coin we support
// Check 1 reads the ledger, never the contract: a fake can answer anything
// about itself. Only after it passes can the contract's own `status` be believed.

export const NOT_A_POCKET = 'This is not a KNOCK pocket. Do not pay.';

export class NotAPocket extends Error {}

/** The code hash the ledger holds for this address, or null if it is not plain Wasm. */
export async function codeHashOf(server, contractId) {
  let instance;
  try {
    instance = await server.getContractInstance(contractId);
  } catch (e) {
    if (e?.code === 404) return null; // nothing there, or not a contract
    throw e;
  }
  // Refused on purpose: coins, and shared code (Protocol 28), whose owner
  // could change it after the buyer looked.
  if (instance.executable.type !== 'contractExecutableWasm') return null;
  return Buffer.from(instance.executable.wasmHash.value).toString('hex');
}

/** Returns the pocket's status, or throws NotAPocket. If the check cannot be done, it throws. */
export async function requireRealPocket(server, contractId, { pocketWasmHash, list, coins }, readStatus) {
  let found;
  try {
    found = await codeHashOf(server, contractId);
  } catch (e) {
    throw new NotAPocket(`We could not check this pocket, so paying is off. (${e?.message ?? e})`);
  }
  if (found !== pocketWasmHash) throw new NotAPocket(NOT_A_POCKET);
  const status = await readStatus(contractId);
  if (status.list !== list) throw new NotAPocket('This pocket uses a warning list we do not know. Do not pay.');
  if (!coins.includes(status.coin)) throw new NotAPocket('This pocket uses a coin we do not know. Do not pay.');
  return status;
}
