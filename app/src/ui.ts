// DOM + formatting helpers. Every piece of deal text or chain data goes in
// through textContent / text nodes (never innerHTML), so a deal title can
// never run code on any page.
import type { ActionResult, Config, Look, PocketStatus } from './api';

type Child = Node | string | number | null | undefined | false | Child[];

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Record<string, any> | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = String(v);
      else if (k === 'text') node.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === 'href') {
        const href = String(v);
        if (safeHref(href)) node.setAttribute('href', href);
      } else if (k === 'value' && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement)) {
        node.value = String(v);
      } else if (k === 'checked' && node instanceof HTMLInputElement) {
        node.checked = Boolean(v);
      } else if (k === 'disabled') {
        if (v) node.setAttribute('disabled', '');
      } else if (k === 'selected' && node instanceof HTMLOptionElement) {
        node.selected = Boolean(v);
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  append(node, children);
  return node;
}

function append(parent: Node, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(parent, c);
    else if (c instanceof Node) parent.appendChild(c);
    else parent.appendChild(document.createTextNode(String(c)));
  }
}

export function mount(root: HTMLElement, ...children: Child[]): void {
  root.replaceChildren();
  append(root, children);
}

function safeHref(href: string): boolean {
  return href.startsWith('#/') || href.startsWith('https://stellar.expert/explorer/testnet/');
}

// ------------------------------------------------------------- formatting

export const DOLLAR = 10_000_000n; // 7 decimals, like Stellar assets

export function fmtDollars(base: string | bigint): string {
  let n: bigint;
  try {
    n = typeof base === 'bigint' ? base : BigInt(base);
  } catch {
    return '0.00';
  }
  const neg = n < 0n;
  if (neg) n = -n;
  const whole = n / DOLLAR;
  const frac = (n % DOLLAR).toString().padStart(7, '0');
  let fracOut = frac.replace(/0+$/, '');
  if (fracOut.length < 2) fracOut = fracOut.padEnd(2, '0');
  return `${neg ? '-' : ''}${whole}.${fracOut}`;
}

export function fmtAmount(base: string | bigint): string {
  return `${fmtDollars(base)} test dollars`;
}

/** Parse a whole-dollar string like "25" or "12.5" into base units (bigint). Never floats. */
export function parseDollars(input: string): bigint | null {
  const s = String(input).trim();
  const m = s.match(/^(\d+)(?:\.(\d{1,7}))?$/);
  if (!m) return null;
  const whole = BigInt(m[1]);
  const frac = BigInt((m[2] || '').padEnd(7, '0'));
  const value = whole * DOLLAR + frac;
  return value > 0n ? value : null;
}

export function fmtDate(sec: number): string {
  if (!sec) return '—';
  return new Date(sec * 1000).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  });
}

export function short(addr: string | null | undefined, n = 5): string {
  if (!addr) return '—';
  if (addr.length <= 2 * n + 1) return addr;
  return `${addr.slice(0, n)}…${addr.slice(-n)}`;
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

// ------------------------------------------------------------- link bits

export function txHref(cfg: Config, hash: string): string {
  return `${cfg.explorer}/tx/${hash}`;
}

export function addrHref(cfg: Config, addr: string): string {
  return `${cfg.explorer}/${addr.startsWith('C') ? 'contract' : 'account'}/${addr}`;
}

export function txAnchor(cfg: Config, hash: string, label?: string): HTMLElement {
  return h(
    'a',
    { href: txHref(cfg, hash), target: '_blank', rel: 'noopener noreferrer', class: 'tx-link' },
    label || `tx ${hash.slice(0, 8)}…${hash.slice(-6)}`,
  );
}

export function addrAnchor(cfg: Config, addr: string | null | undefined, label?: string): HTMLElement {
  if (!addr) return h('span', { class: 'muted' }, '—');
  return h(
    'a',
    { href: addrHref(cfg, addr), target: '_blank', rel: 'noopener noreferrer', class: 'addr', title: addr },
    label || short(addr),
  );
}

export function copyButton(text: string, label = 'Copy link'): HTMLElement {
  const btn = h('button', { type: 'button', class: 'btn btn-small btn-ghost' }, label);
  btn.addEventListener('click', async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch {
        ok = false;
      }
    }
    btn.textContent = ok ? 'Copied' : 'Copy failed — select the link';
    setTimeout(() => {
      btn.textContent = label;
    }, 2200);
  });
  return btn;
}

// ------------------------------------------------------------- badges

export type BadgeKind = 'green' | 'red' | 'amber' | 'blue' | 'gray';

export function badge(kind: BadgeKind, text: string): HTMLElement {
  return h('span', { class: `badge badge-${kind}` }, text);
}

export function stateBadge(state: PocketStatus['state'], expired = false): HTMLElement {
  if (state === 'Empty') return badge('blue', 'empty — no payment yet');
  if (state === 'Waiting') return expired ? badge('amber', 'waiting — past the last day') : badge('amber', 'waiting at the door');
  if (state === 'Accepted') return badge('green', 'accepted');
  return badge('gray', 'returned');
}

export interface ListAdvice {
  kind: BadgeKind;
  title: string;
  detail: string;
}

/**
 * The exact list freshness rule the pocket uses:
 * version > 0, confirmed <= now, now - confirmed <= 3600 seconds.
 * Green never means safe or clean.
 */
export function listAdvice(look: Look | null, list: { version: number; confirmed: number }, now: number): ListAdvice {
  if (!look || list.version === 0 || list.confirmed > now) {
    return {
      kind: 'amber',
      title: 'list data is not usable',
      detail: 'The list has no version or its confirmation time is in the future. Accept is refused (bad list).',
    };
  }
  if (now - list.confirmed > 3600) {
    const also = look.flagged ? ` This buyer is also on the test list (reason code ${look.reason}).` : '';
    return {
      kind: 'amber',
      title: 'list is old',
      detail: `Last confirmed ${fmtDate(list.confirmed)}, more than one hour ago. Accept is refused until a keeper confirms the list is fresh.${also}`,
    };
  }
  if (look.flagged) {
    return {
      kind: 'red',
      title: 'on the test list',
      detail: `Reason code ${look.reason}. Two keepers flagged this address. The warning ends ${fmtDate(look.ends)} unless two keepers renew it.`,
    };
  }
  return {
    kind: 'green',
    title: 'not on this list at this time',
    detail: 'Green only means this address is not on this test list right now. It never means safe or clean.',
  };
}

export function errorText(e: any): string {
  return (e && e.message) || String(e) || 'No answer from the server.';
}

/** Small status line area: replaces text and sets a kind class. */
export function statusLine(): { el: HTMLElement; set: (text: string, kind?: BadgeKind) => void } {
  const el = h('div', { class: 'status-line', role: 'status', 'aria-live': 'polite' });
  return {
    el,
    set(text: string, kind: BadgeKind = 'gray') {
      el.className = `status-line status-${kind}`;
      el.textContent = text;
    },
  };
}

export function spinnerButton(text: string, classNames = 'btn btn-primary'): HTMLButtonElement {
  return h('button', { type: 'button', class: classNames }, text);
}

/** Shown when a pocket could not be read, or is not a pocket at all. */
export function pocketProblem(message: string): HTMLElement {
  const fake = message.includes('Do not pay') || message.includes('could not check');
  return callout(
    'red',
    fake ? message : 'Could not read this pocket',
    fake
      ? h('p', { 'data-testid': 'not-a-pocket' }, 'This page asked Stellar which code this address runs. Only an address that runs KNOCK’s own pocket code can be paid here.')
      : h('p', null, message),
  );
}

export function coinName(cfg: Config, coin: string): string {
  return coin === cfg.demoCoin.contract ? `demo dollars (${cfg.demoCoin.code})` : `test dollars (${cfg.testDollar.code})`;
}

export function ago(sec: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - sec) / 60));
  if (minutes < 1) return 'less than a minute ago';
  if (minutes < 120) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  return `${Math.floor(minutes / 60)} hours ago`;
}

// ------------------------------------------------------------- link boxes

export function linkBox(title: string, href: string, note?: string): HTMLElement {
  return h(
    'div',
    { class: 'link-box' },
    h('div', { class: 'link-box-title' }, title),
    h('code', { class: 'link-box-url' }, href),
    h('div', { class: 'row gap wrap' }, copyButton(href), h('a', { href: href.startsWith('#') ? href : `#${href}`, class: 'btn btn-small' }, 'Open')),
    note ? h('p', { class: 'hint' }, note) : null,
  );
}

// ------------------------------------------------------------- note view

export function noteCard(note: NonNullable<PocketStatus['note']>): HTMLElement {
  return h(
    'div',
    { class: 'note-card' },
    h('h4', null, 'Dated note (written once, never changes)'),
    h(
      'dl',
      { class: 'kv' },
      h('dt', null, 'From'),
      h('dd', null, note.from.kind === 'unknown' ? h('strong', null, 'sender unknown (money pushed straight to the address)') : h('code', { class: 'wrap' }, note.from.address || '—')),
      h('dt', null, 'Coin'),
      h('dd', null, h('code', { class: 'wrap' }, note.coin)),
      h('dt', null, 'Amount'),
      h('dd', null, fmtAmount(note.amount)),
      h('dt', null, 'Deal fingerprint'),
      h('dd', null, h('code', { class: 'wrap' }, note.deal)),
      h('dt', null, 'Knocked (Stellar time)'),
      h('dd', null, note.knocked ? fmtDate(note.knocked) : 'not observed (sender unknown)'),
      h('dt', null, 'Accepted (Stellar time)'),
      h('dd', null, fmtDate(note.accepted)),
      h('dt', null, 'List version'),
      h('dd', null, note.list_version === 0 ? 'not checked (sender unknown)' : String(note.list_version)),
      h('dt', null, 'Warning shown at accept'),
      h('dd', null, note.warned ? 'yes — buyer was on the test list' : 'no'),
      h('dt', null, 'Owner accepted anyway'),
      h('dd', null, note.accepted_anyway ? 'yes — accepted while flagged' : 'no'),
    ),
  );
}

export function card(title: string | null, ...children: Child[]): HTMLElement {
  return h('section', { class: 'card' }, title ? h('h2', { class: 'card-title' }, title) : null, ...children);
}

export function callout(kind: BadgeKind, title: string | null, ...children: Child[]): HTMLElement {
  return h(
    'div',
    { class: `callout callout-${kind}` },
    title ? h('div', { class: 'callout-title' }, title) : null,
    ...children,
  );
}

/** Collapsed secondary information, so the main action stays first. */
export function detailsBox(summary: string, ...children: Child[]): HTMLElement {
  return h('details', { class: 'more' }, h('summary', null, summary), h('div', { class: 'more-body' }, ...children));
}

export function kv(pairs: [string, Child][]): HTMLElement {
  return h(
    'dl',
    { class: 'kv' },
    pairs.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]),
  );
}

export function setBusy(btn: HTMLButtonElement, busy: boolean, busyText = 'Working…'): void {
  if (busy) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent || '';
    btn.disabled = true;
    btn.classList.add('is-busy');
    btn.textContent = busyText;
  } else {
    btn.disabled = false;
    btn.classList.remove('is-busy');
    if (btn.dataset.label) btn.textContent = btn.dataset.label;
  }
}

/** Shows the honest outcome of a chain action: success + tx link, refusal, or error. */
export function resultView(result: ActionResult, cfg: Config, okText: string): HTMLElement {
  if (result.ok) {
    const hash = result.txHash || result.hash;
    return callout(
      'green',
      'Done',
      h('p', null, okText),
      hash ? h('p', { class: 'mono-line' }, 'Transaction: ', txAnchor(cfg, hash, hash)) : null,
    );
  }
  if (result.refused) {
    return callout(
      'amber',
      'Refused by the contract (simulation only — nothing was sent)',
      h('p', null, result.error?.message || 'the contract refused this action'),
      h('p', { class: 'hint' }, 'No transaction was sent and no money moved. This is the contract’s simulated answer.'),
    );
  }
  const hash = result.txHash || result.hash;
  return callout(
    'red',
    result.failedOnChain ? 'The transaction failed on chain' : 'That did not go through',
    h('p', null, result.error?.message || 'No answer from the server.'),
    hash ? h('p', { class: 'mono-line' }, 'Transaction: ', txAnchor(cfg, hash, hash)) : null,
  );
}

/** Freshness rule used by the contract: version > 0 and confirmed within the last hour. */
export function listIsFresh(list: { version: number; confirmed: number }, now: number): boolean {
  return list.version > 0 && list.confirmed <= now && now - list.confirmed <= 3600;
}

export function fullUrl(hashPath: string): string {
  return `${location.origin}${location.pathname}${hashPath}`;
}

export function listSummaryCard(status: PocketStatus, look: Look | null, list: { version: number; confirmed: number }, now: number): HTMLElement {
  const adv = listAdvice(look, list, now);
  return h(
    'div',
    { class: `callout callout-${adv.kind}` },
    h('div', { class: 'callout-title' }, badge(adv.kind, adv.title)),
    h('p', null, adv.detail),
    look
      ? h(
          'p',
          { class: 'hint' },
          `List version ${list.version}, last confirmed ${ago(list.confirmed, now)}. It must be less than one hour old to accept or spend.`,
        )
      : null,
  );
}
