// Browser side of the KNOCK server API. The server never exposes any secret;
// it returns chain reads, prepared transactions and labelled test actions.
import { requirePocketCode } from './pocketCheck';

export interface DeployFlows {
  accepted: { pocket: string; deal: { what: string; price: string; coin: string; lastDay: number; secret: string }; fingerprint: string; txs: Record<string, string>; pagePaths: Record<string, string> };
  refused: { pocket: string; deal: { what: string; price: string; coin: string; lastDay: number; secret: string }; fingerprint: string; flagTx: string; createTx: string; knockTx: string; backTx: string; refused: { simulationOnly: boolean; error: string; code: number }; pagePaths: Record<string, string> };
  flaggedLater: {
    stopped: { pocket: string; deal: { what: string; price: string; coin: string; lastDay: number; secret: string }; fingerprint: string; flagTx: string; returnTx: string; refusedPay: { simulationOnly: boolean; error: string; code: number }; pagePaths: Record<string, string> };
    stillPays: { pocket: string; deal: { what: string; price: string; coin: string; lastDay: number; secret: string }; fingerprint: string; txs: Record<string, string>; pagePaths: Record<string, string> };
  };
}

export interface Config {
  network: 'testnet';
  networkReset: boolean;
  networkPassphrase: string;
  rpcUrl: string;
  explorer: string;
  contracts: { pocketWasmHash: string; listWasmHash: string; factoryWasmHash: string; list: string; factory: string; testDollar: string };
  testDollar: { code: string; issuer: string; contract: string; decimals: number; label: string };
  demoCoin: { code: string; issuer: string; contract: string; label: string };
  fakePocket: { label: string; contract: string; copiedFrom: string; codeHash: string; buyerPath: string };
  keepers: { name: string; publicKey: string }[];
  testAccounts: Record<'owner' | 'buyer1' | 'buyer2' | 'thief' | 'merchant', { label: string; publicKey: string }>;
  maxTestPrice: string;
  flows: DeployFlows;
  demoAccountsNote: string;
}

export interface NoteView {
  from: { kind: 'known' | 'unknown'; address: string | null };
  coin: string;
  amount: string;
  deal: string;
  knocked: number;
  accepted: number;
  list_version: number;
  warned: boolean;
  accepted_anyway: boolean;
}

export interface PocketStatus {
  owner: string;
  coin: string;
  price: string;
  deal: string;
  last_day: number;
  list: string;
  state: 'Empty' | 'Waiting' | 'Accepted' | 'Returned';
  buyer: string | null;
  knocked_at: number;
  accepted_at: number;
  left: string;
  real: string;
  unknown: string;
  taken_back: string;
  expired: boolean;
  spent: string;
  returned: string;
  note: NoteView | null;
}

export interface Look {
  flagged: boolean;
  version: number;
  confirmed: number;
  reason: number;
  since: number;
  ends: number;
}

export interface PocketRead {
  status: PocketStatus;
  list: { version: number; confirmed: number };
  look: Look | null;
  now: number;
}

export interface PocketListItem {
  pocket: string;
  status: PocketStatus;
  look: Look | null;
}

export interface PocketPage {
  items: PocketListItem[];
  total: number;
  page: number;
  page_size: number;
  now: number;
  list: { version: number; confirmed: number };
}

export interface Balance {
  address: string;
  funded: boolean;
  xlm: string;
  hasTrustline: boolean;
  testDollars: string;
}

export interface Refusal {
  message: string;
  code?: number;
  name?: string;
  raw?: string;
}

export interface ActionError {
  message: string;
  code?: number;
  name?: string;
  raw?: string;
  needsTrustline?: boolean;
}

export interface ActionResult {
  ok: boolean;
  refused?: boolean;
  sent?: boolean;
  failedOnChain?: boolean;
  hash?: string;
  txHash?: string;
  link?: string;
  value?: unknown;
  error?: ActionError;
}

export interface TxCheck {
  found: boolean;
  hash: string;
  link: string;
  successful?: boolean;
  ledger?: number;
  createdAt?: string;
  sourceAccount?: string;
  operationCount?: number;
  /** What the transaction did to the pocket asked about, or null if it did not touch it. */
  pocketAction?: string | null;
}

export interface JudgeAccount {
  buyer1: string;
  buyer2: string;
  thief: string;
}

export interface JudgeSnapshot {
  runId: string;
  startedAt: string;
  now: number;
  owner: string;
  merchant: string;
  accounts: JudgeAccount;
  pockets: { A: string; B: string; C: string };
  deals: Record<'A' | 'B' | 'C', { what: string; price: string; coin: string; lastDay: number; secret: string; fp: string; fragment: string }>;
  steps: Record<string, Record<string, any>>;
  txs: Record<string, string>;
  list: { version: number; confirmed: number };
  looks: { buyer1: Look; buyer2: Look; thief: Look };
  statuses: { A: PocketStatus; B: PocketStatus; C: PocketStatus };
  balances: { merchant: string; buyer1: string; buyer2: string; thief: string };
}

let configCache: Config | null = null;

export async function getConfig(): Promise<Config> {
  if (configCache) return configCache;
  configCache = await apiGet<Config>('/api/config');
  return configCache;
}

export class ApiError extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

async function parse<T>(res: Response): Promise<T> {
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    throw new ApiError(res.status, `Server answered HTTP ${res.status}`);
  }
  if (!res.ok) {
    const err = data && data.error ? data.error : {};
    throw new ApiError(res.status, err.message || `Server answered HTTP ${res.status}`, err);
  }
  return data as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { accept: 'application/json' } });
  } catch {
    throw new ApiError(0, 'Cannot reach the KNOCK server. Is it running?');
  }
  return parse<T>(res);
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the KNOCK server. Is it running?');
  }
  return parse<T>(res);
}

/**
 * Read one pocket. The page first asks Stellar itself whether the address runs
 * KNOCK's pocket code; the server makes its own check too. Either one failing
 * means nothing is shown and nothing can be paid.
 */
export async function getPocket(pocket: string): Promise<PocketRead> {
  const { rpcUrl } = await getConfig();
  await requirePocketCode(rpcUrl, pocket);
  return apiGet<PocketRead>(`/api/pocket?address=${encodeURIComponent(pocket)}`);
}

export interface TestLooks {
  ready: boolean;
  looks: Record<'buyer1' | 'buyer2' | 'thief', Look> | null;
  list: { version: number; confirmed: number };
  now: number;
}
export const getTestLooks = (): Promise<TestLooks> => apiGet<TestLooks>('/api/test/looks');

export interface Today {
  total: number;
  complete: boolean;
  listIsOld: boolean;
  groups: Record<'waiting' | 'accepted' | 'refused' | 'stopped', string[]>;
  sums: Record<'waiting' | 'accepted' | 'stopped' | 'spendable', string>;
}
export const getToday = (owner: string): Promise<Today> => apiGet<Today>(`/api/today?owner=${encodeURIComponent(owner)}`);

export interface ShopsRun {
  id: string;
  stage: 'preparing' | 'ready' | 'freezing' | 'spending' | 'done' | 'failed';
  progress: string[];
  preparedAt: string | null;
  pressedAt?: string;
  finishedAt?: string;
  error: string | null;
  result: {
    total: string;
    ordinary: { address: string; holds: string; canSpend: string; paidIn: string; freezeTx: string; payTx: string; reason: string };
    knock: {
      owner: string;
      canSpend: string;
      paidSupplier: string;
      freezeTx: string;
      pockets: { address: string; frozen: boolean; spent: string; left: string; accepted: number; payTx: string; reason: string | null; steps: string[] | null; proof: string }[];
    };
  } | null;
}
export const shopsPress = (): Promise<ShopsRun> => apiPost<ShopsRun>('/api/shops/press', {});
export const shopsState = (run: string): Promise<ShopsRun> => apiGet<ShopsRun>(`/api/shops/state?run=${encodeURIComponent(run)}`);
export const recordedShops = (): Promise<ShopsRun> => apiGet<ShopsRun>('/api/shops/recorded');

/** Pockets of one owner, newest first (page 0 holds the newest pockets). */
export const getPockets = (owner: string, page = 0, pageSize = 20): Promise<PocketPage> =>
  apiGet<PocketPage>(`/api/pockets?owner=${encodeURIComponent(owner)}&page=${page}&pageSize=${pageSize}&newest=1`);

export const getBalance = (address: string): Promise<Balance> =>
  apiGet<Balance>(`/api/balance?address=${encodeURIComponent(address)}`);

export const getTx = (hash: string, pocket: string): Promise<TxCheck> =>
  apiGet<TxCheck>(`/api/tx?hash=${encodeURIComponent(hash)}&pocket=${encodeURIComponent(pocket)}`);

/** Test keeper 1 confirms the made-up test list is fresh (signed by the KNOCK server). */
export const confirmTestList = (): Promise<ActionResult> => apiPost<ActionResult>('/api/test/keeper-confirm', {});

export interface Prepared {
  ok: boolean;
  refused?: boolean;
  sent?: boolean;
  error?: ActionError;
  xdr?: string;
  pocket?: string;
}

export const prepareTx = (body: Record<string, unknown>): Promise<Prepared> => apiPost<Prepared>('/api/tx/prepare', body);

export const submitTx = (signedXdr: string): Promise<ActionResult> => apiPost<ActionResult>('/api/tx/submit', { signedXdr });

export const testCreate = (body: { deal: string; coin: string; price: string; lastDay: number }): Promise<ActionResult & { pocket: string }> =>
  apiPost('/api/test/create', body);

export const testAction = (body: { action: string; pocket: string; account?: string; to?: string; amount?: string; evenIfFlagged?: boolean }): Promise<ActionResult> =>
  apiPost('/api/test/action', body);

export const judgeCall = (path: string, body: Record<string, unknown> = {}): Promise<{ ok: boolean; snapshot: JudgeSnapshot }> =>
  apiPost(path, body);

// ------------------------------------------------------------ local storage

const STORE_PREFIX = 'knock.v1.';

export function loadLocal<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(STORE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function saveLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(STORE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage may be full or blocked; pages still read chain state.
  }
}

export function loadSession<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(STORE_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function saveSession(key: string, value: unknown): void {
  try {
    sessionStorage.setItem(STORE_PREFIX + key, JSON.stringify(value));
  } catch {
    // ignore
  }
}
