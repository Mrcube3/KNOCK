// Hash router. Everything after # stays in the browser: deal text and the
// deal secret never reach the server or its logs in a normal query string.
export interface Route {
  /** e.g. ['pay', 'C...'] */
  parts: string[];
  /** the query inside the fragment, e.g. deal=...&tx=... */
  query: URLSearchParams;
  /** the raw path after #/ without the query */
  path: string;
}

export function parseHash(hash = location.hash): Route {
  let raw = hash || '#/';
  if (raw.startsWith('#')) raw = raw.slice(1);
  if (!raw.startsWith('/')) raw = `/${raw}`;
  const qIndex = raw.indexOf('?');
  const pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const queryPart = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  const parts = pathPart
    .split('/')
    .filter((s) => s.length > 0)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  return { parts, query: new URLSearchParams(queryPart), path: pathPart };
}

export function hashPath(path: string): string {
  return `#${path.startsWith('/') ? path : `/${path}`}`;
}

export function payLink(pocket: string, fragment: string): string {
  return `#/pay/${pocket}?deal=${fragment}`;
}

export function doorLink(pocket: string, fragment?: string | null): string {
  return fragment ? `#/door/${pocket}?deal=${fragment}` : `#/door/${pocket}`;
}

export function proofLink(pocket: string, fragment?: string | null, tx?: string | null): string {
  const q = new URLSearchParams();
  if (fragment) q.set('deal', fragment);
  if (tx) q.set('tx', tx);
  const s = q.toString();
  return `#/proof/${pocket}${s ? `?${s}` : ''}`;
}

export function spendLink(pocket?: string | null): string {
  return pocket ? `#/spend/${pocket}` : '#/spend';
}

export function navigate(hash: string): void {
  if (location.hash === hash) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = hash;
  }
}
