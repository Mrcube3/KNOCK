// How another shop or wallet uses KNOCK: make a pocket, then check it.
// Run: node examples/create-and-check.mjs   (testnet, with a new throwaway key)
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import * as C from '../scripts/lib/chain.mjs';
import { dealFingerprintHex, encodeDealFragment, randomSecretHex } from '../scripts/lib/deal.mjs';
import { requireRealPocket } from '../scripts/lib/pocket-check.mjs';

const { contracts } = JSON.parse(readFileSync(new URL('../deployments/testnet.json', import.meta.url), 'utf8'));
const server = C.getServer();

// 1. The seller. In a real wallet, the user signs instead.
const seller = Keypair.random();
await C.fundWithXlm(seller.publicKey());

// 2. The deal. Keep the text and the secret: only their fingerprint goes on chain.
const deal = {
  what: 'One hour of guitar lessons',
  price: String(25n * 10_000_000n),
  coin: contracts.testDollar,
  lastDay: Math.floor(Date.now() / 1000) + 7 * 86_400,
  secret: randomSecretHex(),
};

// 3. Ask the factory for a pocket.
const made = await C.invokeAs(
  server,
  seller,
  contracts.factory,
  'create',
  [
    C.argAddress(seller.publicKey()),
    C.argBytes32(dealFingerprintHex(deal)),
    C.argAddress(deal.coin),
    C.argI128(deal.price),
    C.argU64(deal.lastDay),
    C.argBytes32(randomBytes(32).toString('hex')),
  ],
  { kind: 'factory' },
);
if (!made.ok) throw new Error(made.error.message);
console.log('pocket  ', made.value);
console.log('pay link', `#/pay/${made.value}?deal=${encodeDealFragment(deal)}`);

// 4. Before anyone pays: check the address, never trust what it says about itself.
const status = await requireRealPocket(
  server,
  made.value,
  { pocketWasmHash: contracts.pocketWasmHash, list: contracts.list, coins: [contracts.testDollar] },
  async (id) => C.decodeStatus(await C.readContract(server, seller.publicKey(), id, 'status')),
);
if (status.deal !== dealFingerprintHex(deal)) throw new Error('this pocket is for another deal');
console.log('checked ', status.state, '- owner', status.owner);
