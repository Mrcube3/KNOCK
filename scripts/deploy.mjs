#!/usr/bin/env node
// Deploy all three contracts and our test dollar to Stellar TESTNET, run the
// example payments and write deployments/. Uses the built contracts in
// contracts/wasm, so Rust is not needed. `--build` compiles them first.
// Testnet only. Keys are throwaway keys kept in .env (git-ignored).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deployDemo } from './deploy-demo.mjs';
import * as C from './lib/chain.mjs';
import { dealFingerprintHex, encodeDealFragment, randomSecretHex } from './lib/deal.mjs';

const DOLLAR = 10_000_000n; // 7 decimals, like Stellar assets
const dollars = (n) => BigInt(n) * DOLLAR;
const DAY = 86_400;
const nowSec = () => Math.floor(Date.now() / 1000);
const log = (...a) => console.log(...a);

function must(r, what) {
  if (!r || !r.ok) {
    throw new Error(`${what} failed: ${JSON.stringify(r && r.error ? r.error : r)}`);
  }
  return r;
}

function expectRefused(r, what, name, kind = 'pocket') {
  if (!r || r.ok || !r.refused) {
    throw new Error(`${what} was expected to be refused with ${name}, got ${JSON.stringify(r)}`);
  }
  if (r.error.name !== name) {
    throw new Error(`${what} was refused with ${r.error.name}, expected ${name}`);
  }
}

async function readStatus(server, deployerPub, pocket) {
  return C.decodeStatus(await C.readContract(server, deployerPub, pocket, 'status', []));
}

async function readLook(server, deployerPub, list, who) {
  return C.decodeLook(await C.readContract(server, deployerPub, list, 'look', [C.argAddress(who)]));
}

async function main() {
  if (process.argv.includes('--build')) {
    log('Compiling the contracts...');
    execFileSync('bash', [join(C.ROOT, 'scripts/build-contracts.sh')], { stdio: 'inherit' });
  }

  const { env, made } = C.ensureThrowawayKeys();
  if (made.length) log(`Created ${made.length} missing throwaway testnet key(s) in .env (values not printed).`);
  const kp = Object.fromEntries(C.SECRET_NAMES.map((n) => [n, C.keypairOf(env, n)]));
  const pub = Object.fromEntries(Object.entries(kp).map(([n, k]) => [n, k.publicKey()]));

  const server = C.getServer();
  const health = await server.getHealth();
  log(`RPC health: ${health.status} (latest ledger ${health.latestLedger})`);

  // 1. Fund every throwaway account with test XLM.
  log('Funding throwaway testnet accounts with Friendbot (skips accounts that exist)...');
  for (const [name, k] of Object.entries(kp)) {
    const funded = await C.fundWithXlm(k.publicKey());
    log(`  ${name}: ${k.publicKey()} ${funded ? '(newly funded)' : '(already funded)'}`);
  }

  // 2. Upload wasm and deploy list, factory and test dollar.
  const wasmDir = join(C.ROOT, 'contracts', 'wasm');
  const pocketWasm = readFileSync(join(wasmDir, 'knock_pocket.wasm'));
  const listWasm = readFileSync(join(wasmDir, 'knock_list.wasm'));
  const factoryWasm = readFileSync(join(wasmDir, 'knock_factory.wasm'));
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const expected = readFileSync(join(wasmDir, 'SHA256SUMS'), 'utf8');
  for (const [name, wasm] of Object.entries({ pocket: pocketWasm, list: listWasm, factory: factoryWasm })) {
    if (!expected.includes(`${sha(wasm)}  knock_${name}.wasm`)) throw new Error(`contracts/wasm/knock_${name}.wasm does not match SHA256SUMS`);
  }
  log(`WASM SHA-256: pocket ${sha(pocketWasm)} list ${sha(listWasm)} factory ${sha(factoryWasm)}`);

  const deployer = kp.DEPLOYER_SECRET;
  const issuer = kp.ISSUER_SECRET;

  log('Uploading WASM...');
  const upPocket = await C.uploadWasm(server, deployer, pocketWasm);
  const upList = await C.uploadWasm(server, deployer, listWasm);
  const upFactory = await C.uploadWasm(server, deployer, factoryWasm);
  const pocketHash = C.hexOf(upPocket.wasmHash);
  const listHash = C.hexOf(upList.wasmHash);
  const factoryHash = C.hexOf(upFactory.wasmHash);

  log('Deploying knock_list (keepers K1, K2, K3)...');
  const depList = await C.deployFromAccount(server, deployer, upList.wasmHash, [
    C.argAddress(pub.KEEPER1_SECRET),
    C.argAddress(pub.KEEPER2_SECRET),
    C.argAddress(pub.KEEPER3_SECRET),
  ]);
  const list = depList.contractId;

  log('Deploying knock_factory (pocket wasm hash + list)...');
  const depFactory = await C.deployFromAccount(server, deployer, upFactory.wasmHash, [
    C.argBytes32(pocketHash),
    C.argAddress(list),
  ]);
  const factory = depFactory.contractId;

  const asset = C.testDollarAsset(pub.ISSUER_SECRET);
  let sacId = C.sacContractId(asset);
  let depSac = null;
  if (await C.contractExists(server, sacId)) {
    log(`Test dollar contract already exists: ${asset.getCode()}:${asset.getIssuer()} -> ${sacId}`);
  } else {
    log('Deploying test dollar Stellar Asset Contract...');
    depSac = await C.deploySac(server, issuer, asset);
    sacId = depSac.contractId;
  }
  const coin = sacId;

  // 3. Trustlines and test dollars for the judge accounts.
  log('Setting up trustlines and minting test dollars for judge test accounts...');
  for (const name of ['JUDGE_BUYER1_SECRET', 'JUDGE_BUYER2_SECRET', 'JUDGE_THIEF_SECRET', 'JUDGE_MERCHANT_SECRET']) {
    await C.ensureTrustlineFor(kp[name], asset);
    const m = must(
      await C.invokeAs(server, issuer, coin, 'mint', [C.argAddress(pub[name]), C.argI128(dollars(1000))]),
      `mint test dollars to ${name}`,
    );
    log(`  minted 1,000 test dollars to ${name} (${m.hash})`);
  }

  // 4. Fresh list confirmation by keeper 1 (needed before open()).
  must(
    await C.invokeAs(server, kp.KEEPER1_SECRET, list, 'confirm', [C.argAddress(pub.KEEPER1_SECRET)], { kind: 'list' }),
    'list confirm',
  );

  const createPocket = async (ownerName, price, what) => {
    const ownerKp = kp[ownerName];
    const owner = ownerKp.publicKey();
    const lastDay = nowSec() + 7 * DAY;
    const secret = randomSecretHex();
    const deal = { what, price: String(price), coin, lastDay, secret };
    const fp = dealFingerprintHex(deal);
    const saltHex = C.randomSaltHex();
    const predicted = String(
      await C.readContract(server, deployer.publicKey(), factory, 'address_for', [
        C.argAddress(owner),
        C.argBytes32(saltHex),
      ]),
    );
    const r = must(
      await C.invokeAs(
        server,
        ownerKp,
        factory,
        'create',
        [C.argAddress(owner), C.argBytes32(fp), C.argAddress(coin), C.argI128(price), C.argU64(lastDay), C.argBytes32(saltHex)],
        { kind: 'factory' },
      ),
      'factory.create',
    );
    const pocket = String(r.value || predicted);
    if (pocket !== predicted) throw new Error(`factory returned ${pocket}, address_for predicted ${predicted}`);
    return { pocket, deal, fp, owner, createTx: r.hash, lastDay, salt: saltHex };
  };

  const buyer1 = pub.JUDGE_BUYER1_SECRET;
  const buyer2 = pub.JUDGE_BUYER2_SECRET;
  const thief = pub.JUDGE_THIEF_SECRET;
  const merchant = pub.JUDGE_MERCHANT_SECRET;
  const owner = pub.JUDGE_OWNER_SECRET;
  const ownerKp = kp.JUDGE_OWNER_SECRET;
  const merchantBalBefore = BigInt(await C.readContract(server, deployer.publicKey(), coin, 'balance', [C.argAddress(merchant)]));

  log('Flow 1: accepted payment (buyer1 pays 25, owner accepts, owner spends 10)...');
  const p1 = await createPocket('JUDGE_OWNER_SECRET', dollars(25), 'Test deal 1: one used bicycle, paid in test dollars');
  const p1Knock = must(
    await C.invokeAs(server, kp.JUDGE_BUYER1_SECRET, p1.pocket, 'knock', [C.argAddress(buyer1)]),
    'buyer1 knock',
  );
  let st = await readStatus(server, deployer.publicKey(), p1.pocket);
  if (st.state !== 'Waiting' || st.left !== String(dollars(25))) throw new Error('pocket 1 not waiting after knock');
  const p1Open = must(
    await C.invokeAs(server, ownerKp, p1.pocket, 'open', [C.argBytes32(p1.fp), C.argBool(false)]),
    'owner open',
  );
  const p1Pay = must(
    await C.invokeAs(server, ownerKp, p1.pocket, 'pay', [C.argAddress(merchant), C.argI128(dollars(10))]),
    'owner pay 10',
  );
  st = await readStatus(server, deployer.publicKey(), p1.pocket);
  if (st.state !== 'Accepted' || st.left !== String(dollars(15)) || st.spent !== String(dollars(10))) {
    throw new Error(`pocket 1 not as expected after pay: ${JSON.stringify(st)}`);
  }
  if (!st.note || st.note.from.address !== buyer1 || st.note.amount !== String(dollars(25)) || st.note.warned) {
    throw new Error(`pocket 1 note not as expected: ${JSON.stringify(st.note)}`);
  }
  const noteBeforeFlag = JSON.stringify(st.note);

  log('Flow 2: thief flagged -> thief pays (waits at the door) -> plain accept refused -> owner refuses and returns the money...');
  const flagThief = must(
    await C.invokeAs(
      server,
      kp.KEEPER1_SECRET,
      list,
      'flag',
      [C.argAddress(pub.KEEPER1_SECRET), C.argAddress(pub.KEEPER2_SECRET), C.argAddress(thief), C.argU32(1), C.argU64(nowSec() + 3600)],
      { signers: { [pub.KEEPER2_SECRET]: kp.KEEPER2_SECRET }, kind: 'list' },
    ),
    'flag thief',
  );
  const p3 = await createPocket('JUDGE_OWNER_SECRET', dollars(25), 'Test deal 3: concert ticket, paid in test dollars');
  const thiefKnock = must(
    await C.invokeAs(server, kp.JUDGE_THIEF_SECRET, p3.pocket, 'knock', [C.argAddress(thief)]),
    'thief knock',
  );
  const lookThief = await readLook(server, deployer.publicKey(), list, thief);
  if (!lookThief.flagged || lookThief.reason !== 1) throw new Error('thief is not flagged on the list');
  st = await readStatus(server, deployer.publicKey(), p3.pocket);
  if (st.state !== 'Waiting' || st.left !== String(dollars(25))) throw new Error('thief money is not waiting at the door');
  const thiefOpenRefused = await C.invokeAs(server, ownerKp, p3.pocket, 'open', [C.argBytes32(p3.fp), C.argBool(false)]);
  expectRefused(thiefOpenRefused, 'plain accept of flagged thief', 'Flagged');
  st = await readStatus(server, deployer.publicKey(), p3.pocket);
  if (st.state !== 'Waiting' || st.note !== null) throw new Error('refused accept changed pocket 3');
  const thiefBack = must(
    await C.invokeAs(server, ownerKp, p3.pocket, 'back', [C.argAddress(owner)]),
    'owner refuses thief (back)',
  );
  st = await readStatus(server, deployer.publicKey(), p3.pocket);
  if (st.state !== 'Returned' || st.left !== '0' || st.real !== '0' || st.note !== null || st.returned !== String(dollars(25))) {
    throw new Error(`pocket 3 not returned to thief as expected: ${JSON.stringify(st)}`);
  }
  log(`  plain accept refused: ${thiefOpenRefused.error.message}; owner refused, 25 test dollars returned to the thief; no note written`);

  log('Flow 3: flag buyer1 later -> pocket 1 stops, note unchanged; pocket 2 still pays...');
  // Pocket 2 is created before the flag, paid after the flag on pocket 1 is tried.
  const p2 = await createPocket('JUDGE_OWNER_SECRET', dollars(25), 'Test deal 2: two hours of tutoring, paid in test dollars');
  const flagBuyer1 = must(
    await C.invokeAs(
      server,
      kp.KEEPER1_SECRET,
      list,
      'flag',
      [C.argAddress(pub.KEEPER1_SECRET), C.argAddress(pub.KEEPER2_SECRET), C.argAddress(buyer1), C.argU32(2), C.argU64(nowSec() + 3600)],
      { signers: { [pub.KEEPER2_SECRET]: kp.KEEPER2_SECRET }, kind: 'list' },
    ),
    'flag buyer1',
  );
  const p1PayRefused = await C.invokeAs(server, ownerKp, p1.pocket, 'pay', [C.argAddress(merchant), C.argI128(dollars(1))]);
  expectRefused(p1PayRefused, 'pay from flagged pocket 1', 'Flagged');
  st = await readStatus(server, deployer.publicKey(), p1.pocket);
  if (JSON.stringify(st.note) !== noteBeforeFlag) throw new Error('a later flag rewrote the note of pocket 1');
  if (st.left !== String(dollars(15))) throw new Error('refused pay changed pocket 1');
  log(`  refused: ${p1PayRefused.error.message}; note unchanged, left still 15`);

  const p2Knock = must(
    await C.invokeAs(server, kp.JUDGE_BUYER2_SECRET, p2.pocket, 'knock', [C.argAddress(buyer2)]),
    'buyer2 knock',
  );
  const p2Open = must(
    await C.invokeAs(server, ownerKp, p2.pocket, 'open', [C.argBytes32(p2.fp), C.argBool(false)]),
    'owner open pocket 2',
  );
  const p2Pay = must(
    await C.invokeAs(server, ownerKp, p2.pocket, 'pay', [C.argAddress(merchant), C.argI128(dollars(10))]),
    'owner pay pocket 2',
  );
  const st2 = await readStatus(server, deployer.publicKey(), p2.pocket);
  if (st2.state !== 'Accepted' || st2.left !== String(dollars(15)) || st2.spent !== String(dollars(10))) {
    throw new Error(`pocket 2 not as expected: ${JSON.stringify(st2)}`);
  }
  const merchantBalAfter = BigInt(await C.readContract(server, deployer.publicKey(), coin, 'balance', [C.argAddress(merchant)]));
  if (merchantBalAfter - merchantBalBefore !== dollars(20)) {
    throw new Error('merchant did not receive exactly 20 test dollars from the two pays');
  }

  log('Flow 4: owner returns what is left of flagged pocket 1 to buyer1 (works even when flagged)...');
  const p1Return = must(
    await C.invokeAs(server, ownerKp, p1.pocket, 'return_to_sender', []),
    'return_to_sender on pocket 1',
  );
  st = await readStatus(server, deployer.publicKey(), p1.pocket);
  if (st.state !== 'Returned' || st.left !== '0' || st.returned !== String(dollars(15)) || st.real !== '0') {
    throw new Error(`pocket 1 not returned as expected: ${JSON.stringify(st)}`);
  }
  const noteAfterReturn = JSON.stringify(st.note);
  if (noteAfterReturn !== noteBeforeFlag) throw new Error('return_to_sender changed the note');
  log('  returned 15 test dollars to buyer1; note unchanged, pocket closed (state Returned)');

  const fragment = (d) => encodeDealFragment(d);
  const p1Fragment = fragment(p1.deal);
  const p2Fragment = fragment(p2.deal);
  const p3Fragment = fragment(p3.deal);

  const deployments = {
    network: 'testnet',
    networkPassphrase: C.NETWORK_PASSPHRASE,
    rpcUrl: C.RPC_URL,
    horizonUrl: C.HORIZON_URL,
    explorer: C.EXPLORER,
    generatedAt: new Date().toISOString(),
    contracts: {
      pocketWasmHash: pocketHash,
      listWasmHash: listHash,
      factoryWasmHash: factoryHash,
      list,
      factory,
      testDollar: coin,
    },
    links: {
      list: C.contractLink(list),
      factory: C.contractLink(factory),
      testDollar: C.contractLink(coin),
    },
    testDollar: {
      code: asset.getCode(),
      issuer: asset.getIssuer(),
      contract: coin,
      decimals: 7,
      label: 'test dollars (KNOCKUSD), testnet only, no real value',
    },
    accounts: {
      deployer: pub.DEPLOYER_SECRET,
      issuer: pub.ISSUER_SECRET,
      keeper1: pub.KEEPER1_SECRET,
      keeper2: pub.KEEPER2_SECRET,
      keeper3: pub.KEEPER3_SECRET,
      judgeOwner: owner,
      judgeBuyer1: buyer1,
      judgeBuyer2: buyer2,
      judgeThief: thief,
      judgeMerchant: merchant,
    },
    deployTxs: {
      pocketWasm: upPocket.hash,
      listWasm: upList.hash,
      factoryWasm: upFactory.hash,
      list: depList.hash,
      factory: depFactory.hash,
      testDollar: depSac ? depSac.hash : null,
    },
    flows: {
      accepted: {
        label: 'buyer1 pays 25, owner accepts, owner spends 10 to merchant',
        pocket: p1.pocket,
        deal: p1.deal,
        fingerprint: p1.fp,
        txs: { create: p1.createTx, knock: p1Knock.hash, open: p1Open.hash, pay: p1Pay.hash },
      },
      refused: {
        label: 'thief is flagged by two keepers, pays (money waits at the door), the owner plain accept is refused, then the owner refuses and the money goes back to the thief; no note is written',
        pocket: p3.pocket,
        deal: p3.deal,
        fingerprint: p3.fp,
        flagTx: flagThief.hash,
        createTx: p3.createTx,
        knockTx: thiefKnock.hash,
        refused: { simulationOnly: true, error: thiefOpenRefused.error.message, code: thiefOpenRefused.error.code },
        backTx: thiefBack.hash,
      },
      flaggedLater: {
        label: 'buyer1 is flagged after acceptance: pocket 1 spending stops, note unchanged, pocket 2 (buyer2) still pays; owner returns the rest of pocket 1 to buyer1',
        stopped: {
          pocket: p1.pocket,
          deal: p1.deal,
          fingerprint: p1.fp,
          flagTx: flagBuyer1.hash,
          refusedPay: { simulationOnly: true, error: p1PayRefused.error.message, code: p1PayRefused.error.code },
          returnTx: p1Return.hash,
        },
        stillPays: {
          pocket: p2.pocket,
          deal: p2.deal,
          fingerprint: p2.fp,
          txs: { create: p2.createTx, knock: p2Knock.hash, open: p2Open.hash, pay: p2Pay.hash },
        },
      },
    },
  };

  // Relative page URLs (the secret and deal text stay in the # fragment).
  deployments.flows.accepted.pagePaths = {
    buyer: `#/pay/${p1.pocket}?deal=${p1Fragment}`,
    door: `#/door/${p1.pocket}?deal=${p1Fragment}`,
    proof: `#/proof/${p1.pocket}?deal=${p1Fragment}&tx=${p1Open.hash}`,
  };
  deployments.flows.flaggedLater.stopped.pagePaths = {
    buyer: `#/pay/${p1.pocket}?deal=${p1Fragment}`,
    door: `#/door/${p1.pocket}?deal=${p1Fragment}`,
    proof: `#/proof/${p1.pocket}?deal=${p1Fragment}&tx=${p1Return.hash}`,
  };
  deployments.flows.flaggedLater.stillPays.pagePaths = {
    buyer: `#/pay/${p2.pocket}?deal=${p2Fragment}`,
    door: `#/door/${p2.pocket}?deal=${p2Fragment}`,
    proof: `#/proof/${p2.pocket}?deal=${p2Fragment}&tx=${p2Open.hash}`,
  };
  deployments.flows.refused.pagePaths = {
    door: `#/door/${p3.pocket}?deal=${p3Fragment}`,
    proof: `#/proof/${p3.pocket}?deal=${p3Fragment}&tx=${p3.createTx}`,
  };

  mkdirSync(join(C.ROOT, 'deployments'), { recursive: true });
  C.saveDeployments(deployments);

  log('');
  log('TESTNET DEPLOY COMPLETE (real testnet transactions):');
  log(`  list:        ${list}  ${C.contractLink(list)}`);
  log(`  factory:     ${factory}  ${C.contractLink(factory)}`);
  log(`  test dollar: ${coin}  ${C.contractLink(coin)}`);
  log(`  accepted flow txs: ${Object.values(deployments.flows.accepted.txs).map(C.txLink).join(' ')}`);
  log(`  flagged-later still pays txs: ${Object.values(deployments.flows.flaggedLater.stillPays.txs).map(C.txLink).join(' ')}`);
  log('Wrote deployments/testnet.json');
  await deployDemo(log);
  log('Recording one two-shops run, shown only if a live one ever fails...');
  execFileSync(process.execPath, [join(C.ROOT, 'scripts/record-shops.mjs')], { stdio: 'inherit' });
}

main().catch((e) => {
  console.error('DEPLOY FAILED:', e.message);
  if (process.env.DEBUG) console.error(e.stack);
  process.exit(1);
});
