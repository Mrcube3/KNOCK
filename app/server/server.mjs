// KNOCK server: serves the built pages and answers /api. Testnet only.
// Each job lives in its own file; this one only connects them to HTTP.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { keeperConfirm } from './accounts.mjs';
import { C, COIN, FACTORY, HttpError, LIST, demo, deployments, needAccount, nowSec, readListMeta, readLook, server } from './context.mjs';
import { LABELS, MAX_PRICE, ROLES, deskAction, deskCreate, deskKeys, deskLooks } from './desk.mjs';
import { judgeStart, judgeState, judgeStep } from './judge.mjs';
import { allow, needOwnPage, visitorOf } from './limits.mjs';
import { checkTransaction, doorToday, pocketPage, realPocket } from './pockets.mjs';
import { pressShops, recordedShops, shopsReady, shopsState, startShops } from './shops.mjs';
import { giveTestDollars, prepareTrustline, prepareWalletTx, submitTrustline, submitWalletTx, walletBalance } from './wallet.mjs';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DIST = resolve(C.ROOT, 'app', 'dist');
const MAX_BODY = 64_000;

// ------------------------------------------------------- is testnet still ours

let network = { checked: 0, reset: false };
/** Testnet is wiped from time to time, and our contracts go with it. */
async function networkWasReset() {
  if (Date.now() - network.checked > 60_000) {
    try {
      network = { checked: Date.now(), reset: !(await C.contractExists(server, FACTORY)) };
    } catch {
      network = { checked: Date.now(), reset: false }; // no answer is not a reset
    }
  }
  return network.reset;
}

async function config(visitor) {
  const keys = deskKeys(visitor);
  return {
    network: 'testnet',
    networkReset: await networkWasReset(),
    networkPassphrase: C.NETWORK_PASSPHRASE,
    rpcUrl: C.RPC_URL,
    explorer: C.EXPLORER,
    contracts: deployments.contracts,
    testDollar: deployments.testDollar,
    demoCoin: demo.coin,
    fakePocket: demo.fakePocket,
    keepers: [1, 2, 3].map((n) => ({ name: `Keeper ${n}`, publicKey: deployments.accounts[`keeper${n}`] })),
    testAccounts: Object.fromEntries(ROLES.map((r) => [r, { label: LABELS[r], publicKey: keys[r].publicKey() }])),
    maxTestPrice: String(MAX_PRICE),
    flows: deployments.flows,
    demoAccountsNote:
      'These are your own disposable test accounts on Stellar testnet, signed by the KNOCK server. Test dollars have no real value. The list is made up and only holds our own test accounts.',
  };
}

// ------------------------------------------------------------------ routes

const page = (q, name, most, otherwise) => Math.max(0, Math.min(most, Math.floor(Number(q.get(name) ?? otherwise)) || 0));

const GET = {
  '/api/config': (visitor) => config(visitor),
  '/api/health': async () => {
    const h = await server.getHealth();
    return { ok: true, rpc: h.status, latestLedger: h.latestLedger, networkReset: await networkWasReset(), shopsReady: shopsReady(), now: nowSec() };
  },
  '/api/look': async (_v, q) => {
    const address = needAccount(q.get('address') || '');
    const [look, list] = await Promise.all([readLook(address), readListMeta()]);
    return { look, list, now: nowSec() };
  },
  '/api/pocket': async (_v, q) => {
    const [list, [status, look]] = await Promise.all([
      readListMeta(),
      realPocket(q.get('address') || '').then(async (st) => [st, st.buyer ? await readLook(st.buyer) : null]),
    ]);
    return { status, list, look, now: nowSec() };
  },
  '/api/pockets': async (_v, q) => {
    const owner = needAccount(q.get('owner') || '', 'owner');
    return { ...(await pocketPage(owner, page(q, 'page', 100_000, 0), page(q, 'pageSize', 50, 10), q.get('newest') === '1')), now: nowSec() };
  },
  '/api/balance': (_v, q) => walletBalance(needAccount(q.get('address') || '')),
  '/api/tx': (_v, q) => {
    const hash = q.get('hash') || '';
    if (!/^[0-9a-fA-F]{64}$/.test(hash)) throw new HttpError(400, 'transaction hash must be 64 hex characters');
    return checkTransaction(hash.toLowerCase(), q.get('pocket'));
  },
  '/api/today': (_v, q) => doorToday(needAccount(q.get('owner') || '', 'owner')),
  '/api/test/looks': async (visitor) => ({ ...(await deskLooks(visitor)), list: await readListMeta(), now: nowSec() }),
  '/api/shops/state': (visitor, q) => shopsState(visitor, q.get('run')),
  '/api/shops/recorded': () => recordedShops(),
};

const POST = {
  '/api/tx/prepare': (_v, body) => prepareWalletTx(body),
  '/api/tx/submit': (_v, body) => submitWalletTx(body),
  '/api/wallet/fund': async (visitor, body) => {
    const address = needAccount(body.address);
    allow('fund', visitor);
    return { ok: true, newlyFunded: await C.fundWithXlm(address) };
  },
  '/api/wallet/trustline/prepare': (_v, body) => prepareTrustline(needAccount(body.address)),
  '/api/wallet/trustline/submit': (_v, body) => submitTrustline(body),
  '/api/wallet/test-dollars': (visitor, body) => {
    const address = needAccount(body.address);
    allow('fund', visitor);
    return giveTestDollars(address);
  },
  '/api/test/create': deskCreate,
  '/api/test/action': deskAction,
  '/api/test/keeper-confirm': async (visitor) => {
    allow('send', visitor);
    const r = await keeperConfirm();
    return { ok: true, txHash: r.hash, link: C.txLink(r.hash) };
  },
  '/api/judge/start': (visitor) => judgeStart(visitor),
  '/api/judge/state': (visitor, body) => judgeState(visitor, body.runId),
  '/api/judge/step': (visitor, body) => judgeStep(visitor, body.runId, String(body.step || '')),
  '/api/shops/press': (visitor) => pressShops(visitor),
};

// -------------------------------------------------------------------- http

const SAFE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': `default-src 'self'; connect-src 'self' ${C.RPC_URL}; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
};

function sendJson(res, status, body) {
  const text = JSON.stringify(body, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  res.writeHead(status, { ...SAFE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'request body too large');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // falls through to the same answer
  }
  throw new HttpError(400, 'invalid JSON body');
}

async function answerApi(req, res, url) {
  const visitor = visitorOf(req, res);
  const routes = { GET, POST }[req.method];
  if (!routes) throw new HttpError(405, 'method not allowed');
  if (!Object.hasOwn(routes, url.pathname)) throw new HttpError(404, 'unknown API path');
  if (url.pathname !== '/api/health') allow('read', visitor);
  if (req.method === 'GET') return GET[url.pathname](visitor, url.searchParams);
  needOwnPage(req);
  const body = await readBody(req);
  if (await networkWasReset()) throw new HttpError(503, 'The Stellar test network was reset, so this demo needs to be set up again.');
  return POST[url.pathname](visitor, body);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
  let wanted;
  try {
    wanted = resolve(join(DIST, decodeURIComponent(url.pathname)));
  } catch {
    throw new HttpError(400, 'bad path');
  }
  const inside = wanted.startsWith(DIST + sep) && existsSync(wanted) && statSync(wanted).isFile();
  // Single page app: anything else opens index.html, and the route is after #.
  const file = inside ? wanted : join(DIST, 'index.html');
  if (!existsSync(file)) throw new HttpError(503, 'The pages are not built yet. Run `npm run build`.');
  res.writeHead(200, { ...SAFE_HEADERS, 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).pipe(res);
}

const httpServer = createServer(async (req, res) => {
  const started = Date.now();
  let path = '';
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    path = url.pathname;
    if (!path.startsWith('/api/')) return serveStatic(req, res, url);
    sendJson(res, 200, await answerApi(req, res, url));
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) console.error(`error on ${path}:`, e.message);
    const message = known ? e.message : 'Stellar did not answer as expected. Please try again.';
    if (res.headersSent) res.end();
    else sendJson(res, known ? e.status : 502, { error: { message, ...(e.extra || {}) } });
  }
  if (path.startsWith('/api/')) console.log(`${req.method} ${path} -> ${res.statusCode} (${Date.now() - started} ms)`);
});
httpServer.requestTimeout = 30_000;

/** Test keeper 1 keeps the made-up list fresh while the server runs. */
async function keepListFresh() {
  try {
    const { confirmed } = await readListMeta();
    if (nowSec() - confirmed > 25 * 60) await keeperConfirm();
  } catch (e) {
    console.error('keeping the list fresh:', e.message);
  }
}

httpServer.listen(PORT, HOST, async () => {
  console.log(`KNOCK is on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Stellar TESTNET only. Factory ${FACTORY}, list ${LIST}, test dollar ${COIN}`);
  setInterval(keepListFresh, 10 * 60_000).unref();
  await keepListFresh();
  startShops();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
