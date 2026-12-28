// Checks the browser logic against Node's crypto and the server copy.
// Run with: npm run test:logic
//
// 1. app/src/sha256.ts (the browser's own SHA-256) must match node:crypto.
// 2. app/src/deal.ts (browser fingerprint and link encoding) must match
//    scripts/lib/deal.mjs (server/CLI copy) byte for byte.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sha256Hex } from '../app/src/sha256.ts';
import {
  dealFingerprintHex as browserFingerprint,
  encodeDealFragment as browserEncode,
  decodeDealFragment as browserDecode,
} from '../app/src/deal.ts';
import {
  dealFingerprintHex as serverFingerprint,
  encodeDealFragment as serverEncode,
  decodeDealFragment as serverDecode,
} from './lib/deal.mjs';
import { broadcast, pollTx } from './lib/chain.mjs';

let checks = 0;
function check(name, fn) {
  fn();
  checks += 1;
  console.log(`ok ${checks} - ${name}`);
}

const nodeSha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

check('sha256 matches node:crypto for empty text', () => {
  assert.equal(sha256Hex(''), nodeSha(''));
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

check('sha256 matches node:crypto for "abc"', () => {
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

check('sha256 matches node:crypto at block boundaries (55, 56, 57, 63, 64, 65, 119, 120 bytes)', () => {
  for (const n of [0, 1, 2, 3, 54, 55, 56, 57, 62, 63, 64, 65, 118, 119, 120, 127, 128, 129, 1000]) {
    const text = 'a'.repeat(n);
    assert.equal(sha256Hex(text), nodeSha(text), `length ${n}`);
  }
});

check('sha256 matches node:crypto for unicode and multi-byte text', () => {
  for (const text of ['héllo', '一輛二手自行車，拉各斯自取', 'emoji 🚪💰🔒', 'line1\nline2\r\nline3', '\u0000\u001f\u007f']) {
    assert.equal(sha256Hex(text), nodeSha(text), JSON.stringify(text));
  }
});

check('sha256 matches node:crypto for random bytes (200 cases)', () => {
  for (let i = 0; i < 200; i++) {
    const text = randomBytes(1 + (i * 7) % 300).toString('base64') + randomBytes(3).toString('hex');
    assert.equal(sha256Hex(text), nodeSha(text), `random case ${i}`);
  }
});

const coin = 'CDQVBPBIHLB5RAAXBTPXHI3EITM2ZAIHSBSNBIBD4WK5AIBZTQRBS4AG';
const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const baseDeal = {
  what: 'One used bicycle, picked up in Lagos',
  price: '250000000',
  coin,
  lastDay: 1799000000,
  secret,
};

check('deal fingerprint: browser copy equals server copy', () => {
  assert.equal(browserFingerprint(baseDeal), serverFingerprint(baseDeal));
  assert.match(browserFingerprint(baseDeal), /^[0-9a-f]{64}$/);
});

check('deal fingerprint matches node:crypto of the documented input', () => {
  const text = ['knock_deal_v1', secret, baseDeal.what, baseDeal.price, baseDeal.coin, String(baseDeal.lastDay)].join('\n');
  assert.equal(browserFingerprint(baseDeal), nodeSha(text));
  assert.equal(serverFingerprint(baseDeal), nodeSha(text));
});

check('deal fingerprint: browser copy equals server copy for unicode, newlines and price shapes', () => {
  const deals = [
    { ...baseDeal, what: '一輛二手自行車 🚲' },
    { ...baseDeal, what: 'line one\nline two\n\nline four' },
    { ...baseDeal, what: '  spaces around  ' },
    { ...baseDeal, price: '1' },
    { ...baseDeal, price: '10000000' },
    { ...baseDeal, lastDay: 1 },
    { ...baseDeal, secret: secret.toUpperCase() },
  ];
  for (const deal of deals) {
    assert.equal(browserFingerprint(deal), serverFingerprint(deal), JSON.stringify(deal));
  }
});

check('deal fingerprint changes when any field changes (including the secret)', () => {
  const original = browserFingerprint(baseDeal);
  const changed = [
    { ...baseDeal, what: baseDeal.what + '!' },
    { ...baseDeal, price: '250000001' },
    { ...baseDeal, coin: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
    { ...baseDeal, lastDay: baseDeal.lastDay + 1 },
    { ...baseDeal, secret: 'f'.repeat(64) },
  ];
  for (const deal of changed) {
    assert.notEqual(browserFingerprint(deal), original, JSON.stringify(deal));
  }
});

const deployment = JSON.parse(readFileSync(new URL('../deployments/testnet.json', import.meta.url), 'utf8'));
const recordedDeals = Object.values(deployment.flows || {}).filter((f) => f && f.deal && f.fingerprint);
check('deal text recorded in deployments/testnet.json re-hashes to the fingerprint fixed on testnet', () => {
  assert.ok(recordedDeals.length >= 2, 'expected the recorded deploy-flow deals');
  for (const flow of recordedDeals) {
    assert.equal(browserFingerprint(flow.deal), flow.fingerprint, flow.label);
    assert.equal(serverFingerprint(flow.deal), flow.fingerprint, flow.label);
    const decoded = browserDecode(browserEncode(flow.deal));
    assert.deepEqual(decoded, flow.deal);
  }
});

check('deal link fragment encoding: browser copy equals server copy (base64url, no padding)', () => {
  const a = browserEncode(baseDeal);
  const b = serverEncode(baseDeal);
  assert.equal(a, b);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.equal(a.includes('='), false);
  const unicode = browserEncode({ ...baseDeal, what: '一輛二手自行車 🚲\nline two' });
  assert.equal(unicode, serverEncode({ ...baseDeal, what: '一輛二手自行車 🚲\nline two' }));
});

check('deal link fragment decodes in both copies to the same deal', () => {
  for (const deal of [baseDeal, { ...baseDeal, what: 'line one\nline two 🚲', price: '1' }]) {
    const frag = serverEncode(deal);
    assert.deepEqual(browserDecode(frag), deal);
    assert.deepEqual(serverDecode(frag), deal);
    assert.deepEqual(browserDecode(browserEncode(deal)), deal);
    // The browser fingerprint of the decoded deal equals the original.
    assert.equal(browserFingerprint(browserDecode(frag)), serverFingerprint(deal));
  }
});

check('a tampered fragment decodes to different text and a different fingerprint', () => {
  const frag = serverEncode(baseDeal);
  const obj = JSON.parse(Buffer.from(frag, 'base64url').toString('utf8'));
  obj.what = 'TAMPERED: ' + obj.what;
  const bad = serverEncode(obj);
  const decoded = browserDecode(bad);
  assert.notEqual(decoded.what, baseDeal.what);
  assert.notEqual(browserFingerprint(decoded), serverFingerprint(baseDeal));
});

check('browser decoder rejects damaged fragments', () => {
  assert.throws(() => browserDecode('not base64url!!'));
  const badVersion = Buffer.from(JSON.stringify({ ...baseDeal, v: 2 }), 'utf8').toString('base64url');
  assert.throws(() => browserDecode(badVersion), /version/);
  const badSecret = Buffer.from(JSON.stringify({ ...baseDeal, v: 1, secret: 'xyz' }), 'utf8').toString('base64url');
  assert.throws(() => browserDecode(badSecret), /secret/);
  const badPrice = Buffer.from(JSON.stringify({ ...baseDeal, v: 1, price: '-5' }), 'utf8').toString('base64url');
  assert.throws(() => browserDecode(badPrice), /price/);
  const badCoin = Buffer.from(JSON.stringify({ ...baseDeal, v: 1, coin: 'GABC' }), 'utf8').toString('base64url');
  assert.throws(() => browserDecode(badCoin), /coin/);
});

// A stand-in RPC server: no network, only the answers pollTx reads.
const answers = (...list) => ({ getTransaction: async () => (list.length > 1 ? list.shift() : list[0]) });
const signedTx = { timeBounds: { maxTime: '1000' } };

await assert.rejects(
  pollTx(answers({ status: 'NOT_FOUND', latestLedgerCloseTime: '1001' }), 'h', signedTx),
  (e) => e.retryable === true && /expired/.test(e.message),
);
check('an expired transaction is reported as safe to retry', () => {});

const included = await pollTx(
  answers({ status: 'NOT_FOUND', latestLedgerCloseTime: '1000' }, { status: 'SUCCESS' }),
  'h',
  signedTx,
);
check('a transaction inside its time limit is waited for, not retried', () => {
  assert.equal(included.status, 'SUCCESS');
});

const signed = { hash: () => Buffer.alloc(32, 7) };
const dropped = await broadcast({ sendTransaction: async () => Promise.reject(new Error('socket hang up')) }, signed);
check('a connection lost while sending is followed up, never paid again', () => {
  assert.deepEqual(dropped, { status: 'PENDING', hash: '07'.repeat(32) });
});

console.log(`\n${checks} checks passed.`);
