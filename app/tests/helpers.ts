import { expect, type APIRequestContext, type Page } from '@playwright/test';

export type TestBuyer = 'buyer1' | 'buyer2' | 'thief';

/**
 * Put the made-up test list in a known state before a test:
 * unflag the given clean buyers, flag the given flagged buyers (with the
 * throwaway keepers), then confirm the list fresh so accept/spend work.
 */
export async function prepareList(
  request: APIRequestContext,
  opts: { clean?: TestBuyer[]; flagged?: TestBuyer[] } = {},
): Promise<void> {
  const clean = opts.clean ?? ['buyer1', 'buyer2'];
  const flagged = opts.flagged ?? ['thief'];
  for (const account of clean) {
    const r = await request.post('/api/test/unflag', { data: { account } });
    expect(r.ok(), `unflag ${account}: ${await r.text()}`).toBeTruthy();
  }
  for (const account of flagged) {
    const r = await request.post('/api/test/flag', { data: { account, reason: 1 } });
    expect(r.ok(), `flag ${account}: ${await r.text()}`).toBeTruthy();
  }
  const c = await request.post('/api/test/keeper-confirm', { data: {} });
  expect(c.ok(), `confirm list: ${await c.text()}`).toBeTruthy();
}

export interface DealLinks {
  pocket: string;
  fragment: string;
  buyerUrl: string;
  doorUrl: string;
  proofUrl: string;
}

export function doneTitle(page: Page) {
  return page.locator('.callout-title').filter({ hasText: 'Done on testnet' }).first();
}

/** Fill the New deal form as the throwaway test owner and create a real pocket. */
export async function createDealViaPage(page: Page, what: string, price: string): Promise<DealLinks> {
  await page.goto('/#/new');
  await page.getByTestId('what-input').fill(what);
  await page.getByTestId('price-input').fill(price);
  await page.getByLabel('Who owns the pocket').selectOption('test');
  await page.getByTestId('create-deal').click();

  const result = page.getByTestId('deal-result');
  await expect(result.locator('.callout-title').filter({ hasText: 'Done on testnet' }).first()).toBeVisible({ timeout: 90_000 });
  const urls = (await result.locator('.link-box-url').allTextContents()).map((s) => s.trim());
  expect(urls.length, 'three links: buyer, owner, proof').toBe(3);
  const m = urls[0].match(/#\/pay\/(C[A-Z2-7]{55})\?deal=([A-Za-z0-9_-]+)/);
  expect(m, `buyer link shape: ${urls[0]}`).toBeTruthy();
  return {
    pocket: m![1],
    fragment: m![2],
    buyerUrl: urls[0],
    doorUrl: urls[1],
    proofUrl: urls[2],
  };
}

/** Open the buyer page and pay with a labelled throwaway test account. */
export async function payAsTestBuyer(page: Page, buyerUrl: string, buyer: TestBuyer): Promise<void> {
  await page.goto(buyerUrl);
  await expect(page.locator('.deal-what')).toBeVisible();
  await page.getByTestId(`pay-${buyer}`).click();
  await expect(doneTitle(page)).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.badge-amber').filter({ hasText: 'waiting at the door' }).first()).toBeVisible();
}

/** Extract the hash from the newest "Done on testnet" result box. */
export async function resultTxHash(page: Page): Promise<string> {
  const box = page.locator('.callout-green').filter({ hasText: 'Done on testnet' }).first();
  await expect(box).toBeVisible();
  const hash = (await box.locator('a.tx-link').first().textContent())?.trim() || '';
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  return hash;
}

/** Open the door page as the throwaway test owner and accept a clean payment. */
export async function acceptCleanPayment(page: Page, doorUrl: string): Promise<string> {
  await page.goto(doorUrl);
  await expect(page.getByTestId('door-accept')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('door-accept').click();
  await expect(doneTitle(page)).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.badge-green').filter({ hasText: /^accepted$/ }).first()).toBeVisible();
  return resultTxHash(page);
}

/** Decode, change and re-encode the deal fragment, keeping a valid fragment shape. */
export function tamperDealFragment(fragment: string): string {
  const obj = JSON.parse(Buffer.from(fragment, 'base64url').toString('utf8'));
  obj.what = `TAMPERED: ${obj.what}`;
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}
