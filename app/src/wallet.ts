// Wallet connection (Freighter, testnet) and clearly-labelled throwaway test
// account actions signed by the KNOCK server.
import { getNetworkDetails, isConnected, requestAccess, signTransaction } from '@stellar/freighter-api';
import type { ActionResult, Config } from './api';
import { apiPost, prepareTx, submitTx, loadSession, saveSession } from './api';

/** Is Freighter available in this browser at all? Most phone browsers cannot run it. */
export async function freighterFound(): Promise<boolean> {
  try {
    return Boolean((await isConnected()).isConnected);
  } catch {
    return false;
  }
}

export async function connectFreighter(): Promise<string> {
  const res: any = await requestAccess();
  if (res && res.error) throw new Error(res.error.message || 'Freighter refused the connection');
  if (!res || !res.address) throw new Error('Freighter did not return an address. Is the extension installed and unlocked?');
  saveSession('freighterAddress', res.address);
  return res.address as string;
}

export function rememberedFreighterAddress(): string | null {
  return loadSession<string>('freighterAddress');
}

export function forgetFreighterAddress(): void {
  saveSession('freighterAddress', '');
}

export async function signWithFreighter(xdr: string, address: string, networkPassphrase: string): Promise<string> {
  const network = await getNetworkDetails();
  if (network.networkPassphrase && network.networkPassphrase !== networkPassphrase) {
    throw new Error('Freighter is on another network. Switch it to Testnet, then try again. Nothing was sent.');
  }
  const res: any = await signTransaction(xdr, { address, networkPassphrase });
  if (res && res.error) throw new Error(res.error.message || 'Freighter refused to sign');
  if (!res || !res.signedTxXdr) throw new Error('Freighter returned no signed transaction');
  return res.signedTxXdr as string;
}

/**
 * Build a transaction on the server with the wallet as its source, let the
 * wallet sign it, send it to testnet. The server never signs for the wallet.
 */
export interface WalletActionResult extends ActionResult {
  pocket?: string;
}

export async function walletAction(
  action: string,
  params: Record<string, unknown>,
  address: string,
  networkPassphrase: string,
): Promise<WalletActionResult> {
  const prep = await prepareTx({ action, address, ...params });
  if (!prep.ok) {
    return { ok: false, refused: prep.refused, sent: false, error: prep.error || { message: 'refused by the contract' } };
  }
  if (!prep.xdr) return { ok: false, sent: false, error: { message: 'server did not return a transaction' } };
  let signed: string;
  try {
    signed = await signWithFreighter(prep.xdr, address, networkPassphrase);
  } catch (e: any) {
    return { ok: false, sent: false, error: { message: e.message || 'signing was refused' } };
  }
  const submitted = await submitTx(signed);
  return { ...submitted, pocket: prep.pocket };
}

export async function fundWithXlm(address: string): Promise<{ ok: boolean; newlyFunded: boolean }> {
  return apiPost('/api/wallet/fund', { address });
}

export interface WalletBalance {
  funded: boolean;
  xlm: string;
  hasTrustline: boolean;
  testDollars: string;
}

/** Add the test dollar trustline if needed (wallet signs), then get 1,000 test dollars. */
export async function getTestDollars(address: string, cfg: Config): Promise<ActionResult> {
  const first = await apiPost<ActionResult>('/api/wallet/test-dollars', { address });
  if (first.ok || !first.error?.needsTrustline) return first;
  const prep = await apiPost<{ ok: boolean; hasTrustline: boolean; xdr?: string }>('/api/wallet/trustline/prepare', { address });
  if (!prep.hasTrustline) {
    if (!prep.xdr) return { ok: false, error: { message: 'server did not return a trustline transaction' } };
    let signed: string;
    try {
      signed = await signWithFreighter(prep.xdr, address, cfg.networkPassphrase);
    } catch (e: any) {
      return { ok: false, error: { message: e.message || 'trustline signing was refused' } };
    }
    const sub = await apiPost<ActionResult>('/api/wallet/trustline/submit', { signedXdr: signed });
    if (!sub.ok) {
      return { ok: false, error: { message: sub.error?.message || 'the trustline transaction failed' } };
    }
  }
  return apiPost<ActionResult>('/api/wallet/test-dollars', { address });
}
