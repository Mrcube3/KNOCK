// Who is asking, and how much they may ask for. Everything here is in memory:
// one server process, no database.
import { randomBytes } from 'node:crypto';
import { visitorAddress } from './address.mjs';
import { HttpError } from './context.mjs';

const COOKIE = 'knock_visitor';
const HOUR = 3_600_000;
const MINUTE = 60_000;
// Raise every limit for local testing. Leave it unset on a public server.
const SCALE = Number(process.env.LIMIT_SCALE || 1);
// Behind a host's proxy: the header in which that proxy names the visitor.
const ADDRESS_HEADER = process.env.ADDRESS_HEADER || '';

/** [most per visitor address, most for everyone, time window, what to tell people] */
const RULES = {
  read: [300, 3000, MINUTE, 'page reads'],
  send: [120, 1500, HOUR, 'test payments'],
  setup: [12, 150, HOUR, 'new test accounts'],
  shops: [12, 120, HOUR, 'two-shops runs'],
  fund: [5, 60, HOUR, 'wallet top-ups'],
};
const counts = new Map();

function used(key, window) {
  const now = Date.now();
  let c = counts.get(key);
  if (!c || now >= c.until) {
    c = { n: 0, until: now + window };
    counts.set(key, c);
  }
  return c;
}

/** Count one use, or refuse with the time to wait. */
export function allow(rule, visitor) {
  const [perAddress, everyone, window, what] = RULES[rule];
  const mine = used(`${rule}:${visitor.address}`, window);
  const all = used(`${rule}:*`, window);
  const full = mine.n >= perAddress * SCALE ? mine : all.n >= everyone * SCALE ? all : null;
  if (full) {
    const minutes = Math.max(1, Math.ceil((full.until - Date.now()) / MINUTE));
    const whose = full === mine ? 'You have reached the limit' : 'This demo has reached its limit for everyone';
    throw new HttpError(429, `${whose} for ${what}. Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  }
  mine.n += 1;
  all.n += 1;
}
setInterval(() => {
  for (const [key, c] of counts) if (Date.now() >= c.until) counts.delete(key);
}, MINUTE).unref();

let warned = false;

/** The visitor behind a request. A new one gets a random cookie that scripts on the page cannot read. */
export function visitorOf(req, res) {
  const cookie = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{32})(?:;|$)`));
  const address = visitorAddress(req.headers, req.socket.remoteAddress, ADDRESS_HEADER);
  if (ADDRESS_HEADER && !req.headers[ADDRESS_HEADER.toLowerCase()] && !warned && req.url !== '/api/health') {
    warned = true;
    console.error(`No ${ADDRESS_HEADER} header arrived, so all visitors share one limit. Check ADDRESS_HEADER.`);
  }
  if (cookie) return { id: cookie[1], address };
  const id = randomBytes(16).toString('hex');
  res.setHeader('set-cookie', `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${ADDRESS_HEADER ? '; Secure' : ''}`);
  return { id, address };
}

/** Refuse requests that another website makes in a visitor's name. */
export function needOwnPage(req) {
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, 'requests must come from the KNOCK pages');
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    throw new HttpError(415, 'requests must be JSON');
  }
}
