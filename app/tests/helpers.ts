import { expect, type Page } from '@playwright/test';

export type TestBuyer = 'buyer1' | 'buyer2' | 'thief';

export interface DealLinks {
  pocket: string;
  fragment: string;
  buyerUrl: string;
  doorUrl: string;
  proofUrl: string;
}

export function doneTitle(page: Page) {
  return page.locator('.callout-title').filter({ hasText: 'Done' }).first();
}

/** Fill the New deal form as the test owner account and create a pocket. */
export async function createDealViaPage(page: Page, what: string, price: string): Promise<DealLinks> {
  await page.goto('/#/new');
  await page.getByTestId('what-input').fill(what);
  await page.getByTestId('price-input').fill(price);
  await page.getByLabel('Who owns the pocket').selectOption('test');
  await page.getByTestId('create-deal').click();

  const result = page.getByTestId('deal-result');
  await expect(result.locator('.callout-title').filter({ hasText: 'Done' }).first()).toBeVisible({ timeout: 90_000 });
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

/** Open the buyer page and pay with a labelled test account. */
export async function payAsTestBuyer(page: Page, buyerUrl: string, buyer: TestBuyer): Promise<void> {
  await page.goto(buyerUrl);
  await expect(page.locator('.deal-what')).toBeVisible();
  await page.getByTestId(`pay-${buyer}`).click();
  await expect(doneTitle(page)).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.badge-amber').filter({ hasText: 'waiting at the door' }).first()).toBeVisible();
}

/** Extract the hash from the newest "Done" result box. */
export async function resultTxHash(page: Page): Promise<string> {
  const box = page.locator('.callout-green').filter({ hasText: 'Done' }).first();
  await expect(box).toBeVisible();
  const hash = (await box.locator('a.tx-link').first().textContent())?.trim() || '';
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  return hash;
}

/** Open the door page as the test owner account and accept a clean payment. */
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
