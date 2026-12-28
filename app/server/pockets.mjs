// Reading pockets. Every pocket is checked against the ledger before the
// server believes or pays it (see scripts/lib/pocket-check.mjs).
import { NotAPocket, requireRealPocket } from '../../scripts/lib/pocket-check.mjs';
import { C, COIN, DEMO_COIN, FACTORY, HttpError, LIST, POCKET_HASH, needContract, read, readListMeta, readLook, server } from './context.mjs';

const readStatus = async (pocket) => C.decodeStatus(await read(pocket, 'status'));

// A short retry covers a dropped connection. If Stellar still does not answer, the pocket is refused.
const ledger = {
  getContractInstance: (id) => C.retryTransient(() => server.getContractInstance(id), { attempts: 2 }),
};

/** The status of a real KNOCK pocket. Anything else is refused. */
export async function realPocket(address) {
  const pocket = needContract(address, 'pocket');
  try {
    return await requireRealPocket(ledger, pocket, { pocketWasmHash: POCKET_HASH, list: LIST, coins: [COIN, DEMO_COIN] }, readStatus);
  } catch (e) {
    if (e instanceof NotAPocket) throw new HttpError(422, e.message, { notAPocket: true });
    throw e;
  }
}

/** The address the factory gives this owner and salt. */
export async function predictPocket(owner, saltHex) {
  return String(await read(FACTORY, 'address_for', [C.argAddress(owner), C.argBytes32(saltHex)]));
}

export function createArgs(owner, { deal, coin, price, lastDay }, saltHex) {
  return [C.argAddress(owner), C.argBytes32(deal), C.argAddress(coin), C.argI128(price), C.argU64(lastDay), C.argBytes32(saltHex)];
}

/** One page of an owner's pockets. The factory adds new pockets at the end, so newest-first reads from the back. */
export async function pocketPage(owner, page, pageSize, newestFirst) {
  const readPage = async (p, size) => C.decodePage(await read(FACTORY, 'pockets', [C.argAddress(owner), C.argU32(p), C.argU32(size)]));
  let raw = await readPage(newestFirst ? 0 : page, pageSize);
  if (newestFirst) {
    const totalPages = Math.ceil(raw.total / raw.page_size);
    const contractPage = totalPages - 1 - page;
    if (contractPage < 0) raw = { ...raw, items: [] };
    else if (contractPage > 0) raw = await readPage(contractPage, raw.page_size);
    raw = { ...raw, items: [...raw.items].reverse(), page };
  }
  // Our own factory only makes real pockets, so these need no ledger check.
  const items = await Promise.all(
    raw.items.map(async (pocket) => {
      const status = await readStatus(pocket);
      return { pocket, status, look: status.buyer ? await readLook(status.buyer) : null };
    }),
  );
  return { ...raw, items, list: await readListMeta() };
}

/** A transaction, and what it did to one pocket. RPC keeps about 7 days; Horizon keeps more. */
export async function checkTransaction(hash, pocketAddress) {
  const status = pocketAddress ? await realPocket(pocketAddress) : null;
  const recent = await C.retryTransient(() => server.getTransaction(hash));
  let tx;
  if (recent.status !== 'NOT_FOUND') {
    tx = {
      envelope: recent.envelopeXdr.toXDR('base64'),
      successful: recent.status === 'SUCCESS',
      ledger: recent.ledger,
      createdAt: new Date(Number(recent.createdAt) * 1000).toISOString(),
    };
  } else {
    const r = await fetch(`${C.HORIZON_URL}/transactions/${hash}`);
    if (r.status === 404) return { found: false, hash, link: C.txLink(hash) };
    if (!r.ok) throw new HttpError(502, `Stellar's history service answered HTTP ${r.status}. Try again later.`);
    const h = await r.json();
    tx = { envelope: h.envelope_xdr, successful: Boolean(h.successful), ledger: h.ledger, createdAt: h.created_at };
  }
  const { source, operations } = C.openEnvelope(tx.envelope);
  const pocketAction = status
    ? await C.pocketActionIn(C.contractCallsIn(tx.envelope), {
        pocket: pocketAddress,
        factory: FACTORY,
        coin: status.coin,
        addressFor: predictPocket,
      })
    : null;
  return {
    found: true,
    hash,
    successful: tx.successful,
    ledger: tx.ledger,
    createdAt: tx.createdAt,
    sourceAccount: source,
    operationCount: operations.length,
    pocketAction,
    link: C.txLink(hash),
  };
}

const TODAY_PAGES = 4;
const TODAY_PAGE_SIZE = 25;

/** The owner's door in a few numbers, from their newest 100 pockets. */
export async function doorToday(owner) {
  const groups = { waiting: [], accepted: [], refused: [], stopped: [] };
  const sums = { waiting: 0n, accepted: 0n, stopped: 0n, spendable: 0n };
  let total = 0;
  let seen = 0;
  let unread = 0;
  const { confirmed } = await readListMeta();
  const listIsOld = Math.floor(Date.now() / 1000) - confirmed > 3600;
  for (let p = 0; p < TODAY_PAGES && (p === 0 || seen + unread < total); p++) {
    let page;
    try {
      page = await pocketPage(owner, p, TODAY_PAGE_SIZE, true);
    } catch {
      unread += TODAY_PAGE_SIZE;
      continue;
    }
    total = page.total;
    seen += page.items.length;
    for (const { pocket, status, look } of page.items) {
      const left = BigInt(status.left) < BigInt(status.real) ? BigInt(status.left) : BigInt(status.real);
      if (status.state === 'Waiting') {
        groups.waiting.push(pocket);
        sums.waiting += BigInt(status.price);
      }
      if (status.note) {
        groups.accepted.push(pocket);
        sums.accepted += BigInt(status.note.amount);
      }
      if (status.state === 'Returned' && !status.note) groups.refused.push(pocket);
      if (status.state !== 'Accepted' || left === 0n) continue;
      if (look?.flagged) {
        groups.stopped.push(pocket);
        sums.stopped += left;
      } else if (!look || !listIsOld) {
        sums.spendable += left;
      }
    }
  }
  return { total, complete: seen === total, listIsOld, groups, sums };
}
