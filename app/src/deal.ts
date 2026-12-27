// Deal text and fingerprint. The deal text never goes on-chain; only its
// fingerprint does. Deal + secret travel in the URL fragment (after #), which
// browsers do not send to the server. The server has a matching copy in
// scripts/lib/deal.mjs; scripts/test-logic.mjs checks both give the same hash.
import { sha256Hex } from './sha256.ts';

export interface Deal {
  what: string;
  price: string; // base units, as a decimal string
  coin: string; // token contract id
  lastDay: number; // unix seconds
  secret: string; // 64 hex chars (32 random bytes)
}

export const DEAL_FINGERPRINT_PREFIX = 'knock_deal_v1';

export function dealFingerprintHex(d: Deal): string {
  const text = [DEAL_FINGERPRINT_PREFIX, d.secret, d.what, String(d.price), d.coin, String(d.lastDay)].join('\n');
  return sha256Hex(text);
}

export function randomSecretHex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function encodeDealFragment(d: Deal): string {
  const json = JSON.stringify({
    v: 1,
    what: d.what,
    price: String(d.price),
    coin: d.coin,
    lastDay: Number(d.lastDay),
    secret: d.secret,
  });
  return bytesToBase64Url(new TextEncoder().encode(json));
}

export function decodeDealFragment(s: string): Deal {
  const raw = new TextDecoder().decode(base64UrlToBytes(s));
  const d = JSON.parse(raw);
  if (!d || d.v !== 1) throw new Error('unknown deal link version');
  const deal: Deal = {
    what: String(d.what),
    price: String(d.price),
    coin: String(d.coin),
    lastDay: Number(d.lastDay),
    secret: String(d.secret),
  };
  if (!/^[0-9]+$/.test(deal.price)) throw new Error('deal link has a bad price');
  if (!/^[0-9a-fA-F]{64}$/.test(deal.secret)) throw new Error('deal link has a bad secret');
  if (!Number.isInteger(deal.lastDay) || deal.lastDay <= 0) throw new Error('deal link has a bad last day');
  if (!deal.what || deal.what.length > 4000) throw new Error('deal link has bad deal text');
  if (!/^C[A-Z2-7]{55}$/.test(deal.coin)) throw new Error('deal link has a bad coin address');
  return deal;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new Error('deal link is not valid base64url');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
