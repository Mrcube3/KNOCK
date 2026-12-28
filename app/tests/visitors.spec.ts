import { test, expect } from '@playwright/test';
import { createDealViaPage, payAsTestBuyer } from './helpers';

test('two visitors have their own accounts and cannot act for each other', async ({ page, browser, baseURL }) => {
  const other = await browser.newContext({ baseURL });
  const mine = await (await page.request.get('/api/config')).json();
  const theirs = await (await other.request.get('/api/config')).json();
  const addresses = (c: any) => Object.values(c.testAccounts).map((a: any) => a.publicKey);
  expect(addresses(mine).filter((a) => addresses(theirs).includes(a))).toEqual([]);

  const links = await createDealViaPage(page, `Visitor test (${Date.now()})`, '25');
  await payAsTestBuyer(page, links.buyerUrl, 'buyer1');
  for (const data of [
    { action: 'open', evenIfFlagged: false },
    { action: 'back', account: 'owner' },
    { action: 'pay', to: theirs.testAccounts.merchant.publicKey, amount: '1' },
  ]) {
    const r = await other.request.post('/api/test/action', { data: { ...data, pocket: links.pocket } });
    expect(r.status(), data.action).toBe(403);
  }
  // The owner cannot make the server pay an address of their choice either.
  const elsewhere = await page.request.post('/api/test/action', {
    data: { action: 'pay', pocket: links.pocket, to: theirs.testAccounts.merchant.publicKey, amount: '1' },
  });
  expect(elsewhere.status()).toBe(400);
  await other.close();
});

test('the server refuses other websites, oversized requests and unknown actions', async ({ request }) => {
  const post = (path: string, options: object) => request.post(path, options);
  expect((await post('/api/shops/press', { data: {}, headers: { origin: 'https://example.org' } })).status()).toBe(403);
  expect((await post('/api/shops/press', { data: 'x=1', headers: { 'content-type': 'text/plain' } })).status()).toBe(415);
  expect((await post('/api/test/action', { data: { action: 'x'.repeat(70_000) } })).status()).toBe(413);
  expect((await post('/api/judge/step', { data: { runId: 'nope', step: 'constructor' } })).status()).toBe(404);
  expect((await post('/api/judge/step', { data: { runId: 'nope', step: 'thiefPay' } })).status()).toBe(404);
  expect((await post('/api/test/flag', { data: { account: 'buyer1' } })).status()).toBe(404);
});

test('if a read fails after the money moved, the result stays on screen', async ({ page }) => {
  const links = await createDealViaPage(page, `Dropped connection (${Date.now()})`, '25');
  await payAsTestBuyer(page, links.buyerUrl, 'buyer1');
  await page.goto(links.doorUrl);
  await expect(page.getByTestId('door-refuse')).toBeVisible({ timeout: 30_000 });
  await page.route('**/api/pocket?**', (route) => route.abort());
  await page.getByTestId('door-refuse').click();
  await expect(page.getByText('Could not read this pocket')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText('The waiting money went back to the buyer.')).toBeVisible();
  await page.unrouteAll();
  await page.getByTestId('try-again').click();
  await expect(page.getByText('This pocket is closed')).toBeVisible({ timeout: 30_000 });
});

test('"Not my buyer?" sends the money back and makes the same deal again', async ({ page }) => {
  const what = `Not my buyer (${Date.now()})`;
  const links = await createDealViaPage(page, what, '25');
  await payAsTestBuyer(page, links.buyerUrl, 'buyer2');
  await page.goto(links.doorUrl);
  await page.getByTestId('not-mine-open').click();
  await page.getByTestId('not-mine-confirm').click();
  await page.getByTestId('new-door').click({ timeout: 90_000 });
  await expect(page.getByTestId('door-deal-what')).toHaveText(what, { timeout: 30_000 });
  await expect(page.getByText('Nothing at the door yet')).toBeVisible();
  expect(page.url()).not.toContain(links.pocket);

  await page.goto('/#/pockets');
  await expect(page.getByTestId('door-today')).toContainText('1 refused or taken back', { timeout: 45_000 });
  await expect(page.getByTestId('door-today')).toContainText('0 waiting');
});
