#!/usr/bin/env node
// Put the two demo props on Stellar TESTNET and write deployments/demo.json:
//   1. a second test coin whose company (us) is able to freeze an address
//   2. one labelled FAKE pocket, copied from a real empty one
// The list, factory and pocket contracts are used as they are.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Asset, AuthRevocableFlag, Operation } from '@stellar/stellar-sdk';
import * as C from './lib/chain.mjs';
import { dealFingerprintHex, encodeDealFragment, randomSecretHex } from './lib/deal.mjs';

const PRICE = 25n * 10_000_000n;
const DAYS = 86_400;

export async function deployDemo(log = console.log) {
  const main = C.loadDeployments();
  if (!main) throw new Error('Run the main deploy first.');
  const { env } = C.ensureThrowawayKeys([...C.SECRET_NAMES, ...C.DEMO_SECRET_NAMES]);
  const server = C.getServer();
  const key = (name) => C.keypairOf(env, name);
  const [deployer, issuer, owner, thief] = ['DEPLOYER_SECRET', 'DEMO_ISSUER_SECRET', 'JUDGE_OWNER_SECRET', 'JUDGE_THIEF_SECRET'].map(key);

  log('Demo coin: funding its issuer and turning on "revocable", so it can freeze an address...');
  await C.fundWithXlm(issuer.publicKey());
  const flags = await C.sendClassic(server, issuer, [Operation.setOptions({ setFlags: AuthRevocableFlag })]);
  if (!flags.ok) throw new Error(`demo issuer flags: ${flags.error.message}`);
  const asset = new Asset('DEMOUSD', issuer.publicKey());
  const coin = C.sacContractId(asset);
  if (!(await C.contractExists(server, coin))) await C.deploySac(server, issuer, asset);

  log('Fake pocket: making a real empty pocket to copy...');
  const { factory, testDollar } = main.contracts;
  const deal = {
    what: 'A used phone. This link is a FAKE, made for the demo.',
    price: String(PRICE),
    coin: testDollar,
    lastDay: Math.floor(Date.now() / 1000) + 90 * DAYS,
    secret: randomSecretHex(),
  };
  const made = await C.invokeAs(
    server,
    owner,
    factory,
    'create',
    [
      C.argAddress(owner.publicKey()),
      C.argBytes32(dealFingerprintHex(deal)),
      C.argAddress(testDollar),
      C.argI128(PRICE),
      C.argU64(deal.lastDay),
      C.argBytes32(C.randomSaltHex()),
    ],
    { kind: 'factory' },
  );
  if (!made.ok) throw new Error(`real pocket to copy: ${made.error.message}`);
  const copiedFrom = String(made.value);

  log('Fake pocket: deploying the labelled fake...');
  const wasm = readFileSync(join(C.ROOT, 'demo', 'fake_pocket', 'fake_pocket.wasm'));
  const upload = await C.uploadWasm(server, deployer, wasm);
  const status = await C.readContractRaw(server, deployer.publicKey(), copiedFrom, 'status');
  const fake = await C.deployFromAccount(server, deployer, upload.wasmHash, [
    C.argAddress(thief.publicKey()),
    C.argAddress(testDollar),
    C.argI128(PRICE),
    status,
  ]);
  const same =
    JSON.stringify(C.decodeStatus(await C.readContract(server, deployer.publicKey(), fake.contractId, 'status'))) ===
    JSON.stringify(C.decodeStatus(await C.readContract(server, deployer.publicKey(), copiedFrom, 'status')));
  if (!same) throw new Error('the fake pocket does not answer like the real one');

  const demo = {
    network: 'testnet',
    generatedAt: new Date().toISOString(),
    coin: {
      code: asset.getCode(),
      issuer: asset.getIssuer(),
      contract: coin,
      label: 'demo dollars (DEMOUSD), testnet only, no real value. We play the company behind this coin.',
    },
    fakePocket: {
      label: 'A FAKE pocket for the demo. It answers like a real one but keeps the money.',
      contract: fake.contractId,
      copiedFrom,
      codeHash: createHash('sha256').update(wasm).digest('hex'),
      deployTx: fake.hash,
      buyerPath: `#/pay/${fake.contractId}?deal=${encodeDealFragment(deal)}`,
    },
  };
  writeFileSync(C.DEMO_PATH, JSON.stringify(demo, null, 2) + '\n');
  log(`Demo coin   ${C.contractLink(coin)}`);
  log(`Fake pocket ${C.contractLink(fake.contractId)}`);
  return demo;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  deployDemo().catch((e) => {
    console.error('DEMO DEPLOY FAILED:', e.message);
    process.exit(1);
  });
}
