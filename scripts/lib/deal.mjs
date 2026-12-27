// Off-chain deal text and its on-chain fingerprint.
// Only the fingerprint goes on-chain. The text and the secret stay in the
// link fragment (the part after #), which browsers never send to the server.
import { createHash, randomBytes } from 'node:crypto';

/**
 * Canonical fingerprint. The browser has a matching TypeScript copy in
 * app/src/deal.ts; both are checked against each other in tests.
 * Fields: what is sold, price in base units (string), coin contract id,
 * last day (unix seconds), and a 32-byte random secret (hex).
 */
export function dealFingerprintHex({ what, price, coin, lastDay, secret }) {
  const text = ['knock_deal_v1', secret, what, String(price), coin, String(lastDay)].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Deal data for a URL fragment. Never put this in a normal query string. */
export function encodeDealFragment(deal) {
  const json = JSON.stringify({
    v: 1,
    what: deal.what,
    price: String(deal.price),
    coin: deal.coin,
    lastDay: Number(deal.lastDay),
    secret: deal.secret,
  });
  return Buffer.from(json, 'utf8').toString('base64url');
}

export function decodeDealFragment(s) {
  const raw = Buffer.from(String(s), 'base64url').toString('utf8');
  const d = JSON.parse(raw);
  if (d.v !== 1) throw new Error('unknown deal version');
  return {
    what: String(d.what),
    price: String(d.price),
    coin: String(d.coin),
    lastDay: Number(d.lastDay),
    secret: String(d.secret),
  };
}

export function randomSecretHex() {
  return randomBytes(32).toString('hex');
}
