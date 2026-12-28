// The page's own check that an address is a real KNOCK pocket. It asks
// Stellar's public RPC which code the address runs, so it does not depend on
// the KNOCK server, and it never asks the contract about itself.

/** SHA-256 of the pocket's compiled code. Every real pocket runs exactly this. */
export const POCKET_CODE_HASH = 'cd882e5624838932bd85854be0f0bc917458de1f2c78c29a379b33de144767da';
export const NOT_A_POCKET = 'This is not a KNOCK pocket. Do not pay.';

export class PocketCheckError extends Error {}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
// XDR union tags, from Stellar's public definitions.
const CONTRACT_DATA = 6;
const ADDRESS_CONTRACT = 1;
const VAL_CONTRACT_INSTANCE = 19;
const VAL_KEY_CONTRACT_INSTANCE = 20;
const PERSISTENT = 1;
const EXECUTABLE_WASM = 0;

/** The 32 raw bytes inside a C… address. */
function contractBytes(id: string): Uint8Array {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const c of id) {
    value = (value << 5) | BASE32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 255);
    }
    value &= (1 << bits) - 1;
  }
  return Uint8Array.from(out.slice(1, 33)); // skip the version byte, drop the checksum
}

const uint32 = (n: number): number[] => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const toBase64 = (bytes: number[]): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (s: string): number[] => Array.from(atob(s), (c) => c.charCodeAt(0));

/** Contract address, instance key, persistent: how the ledger names a contract's own record. */
function instanceName(id: string): number[] {
  return [
    ...uint32(ADDRESS_CONTRACT),
    ...contractBytes(id),
    ...uint32(VAL_KEY_CONTRACT_INSTANCE),
    ...uint32(PERSISTENT),
  ];
}

export function instanceKey(id: string): string {
  return toBase64([...uint32(CONTRACT_DATA), ...instanceName(id)]);
}

/** The code hash in a ledger entry, or null if it is not plain Wasm code at this address. */
export function codeHashInEntry(entryXdr: string, id: string): string | null {
  const extension = 0;
  const start = [
    ...uint32(CONTRACT_DATA),
    ...uint32(extension),
    ...instanceName(id),
    ...uint32(VAL_CONTRACT_INSTANCE),
    ...uint32(EXECUTABLE_WASM),
  ];
  const bytes = fromBase64(entryXdr);
  if (bytes.length < start.length + 32 || start.some((b, i) => bytes[i] !== b)) return null;
  return bytes
    .slice(start.length, start.length + 32)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const checked = new Set<string>();

/** Throws unless Stellar's ledger says this address runs KNOCK's pocket code. */
export async function requirePocketCode(rpcUrl: string, id: string): Promise<void> {
  // A pocket has no upgrade function, so a pass stays true.
  if (checked.has(id)) return;
  let found: string | null;
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLedgerEntries', params: { keys: [instanceKey(id)] } }),
    });
    const body = await res.json();
    if (!body.result) throw new Error(body.error?.message || `HTTP ${res.status}`);
    const entry = body.result.entries?.[0];
    found = entry ? codeHashInEntry(entry.xdr, id) : null;
  } catch {
    throw new PocketCheckError('We could not check this pocket with Stellar, so paying is off. Reload to try again.');
  }
  if (found !== POCKET_CODE_HASH) throw new PocketCheckError(NOT_A_POCKET);
  checked.add(id);
}
