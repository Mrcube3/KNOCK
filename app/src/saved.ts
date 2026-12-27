// The owner's browser remembers deals created here so the Pockets page can
// offer full links (the deal text + secret live only in the link fragment).
// Nothing here is ever sent to the server. The owner can forget it any time.
import type { Deal } from './deal';
import { encodeDealFragment } from './deal';

const KEY = 'knock.v1.savedDeals';
const MAX = 60;

export interface SavedDeal {
  pocket: string;
  deal: Deal;
  fragment: string;
  createdAt: number;
  tx?: string;
}

export function getSavedDeals(): SavedDeal[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(
      (d) =>
        d &&
        typeof d.pocket === 'string' &&
        /^C[A-Z2-7]{55}$/.test(d.pocket) &&
        d.deal &&
        typeof d.deal.what === 'string' &&
        typeof d.deal.secret === 'string',
    );
  } catch {
    return [];
  }
}

export function findSavedDeal(pocket: string): SavedDeal | null {
  return getSavedDeals().find((d) => d.pocket === pocket) || null;
}

export function rememberDeal(pocket: string, deal: Deal, tx?: string): void {
  try {
    const list = getSavedDeals().filter((d) => d.pocket !== pocket);
    list.unshift({ pocket, deal, fragment: encodeDealFragment(deal), createdAt: Date.now(), tx });
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    // Storage may be full or blocked; links still work from the New deal page.
  }
}

export function updateSavedTx(pocket: string, tx: string): void {
  try {
    const list = getSavedDeals();
    const item = list.find((d) => d.pocket === pocket);
    if (!item || item.tx) return;
    item.tx = tx;
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function forgetSavedDeals(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
