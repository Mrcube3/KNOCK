import { test, expect, type Page } from '@playwright/test';

const FAKE = 'This is not a KNOCK pocket. Do not pay.';

async function expectNothingToPay(page: Page): Promise<void> {
  await expect(page.getByTestId('not-a-pocket')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid^="pay-"]')).toHaveCount(0);
}

test('a fake pocket on testnet is refused by the page and by the server', async ({ page }) => {
  await page.goto('/#/judge');
  await page.getByTestId('fake-link').click();
  await expect(page.getByText(FAKE)).toBeVisible({ timeout: 30_000 });
  await expectNothingToPay(page);

  const { fakePocket, contracts, testAccounts } = await (await page.request.get('/api/config')).json();
  const empty = 'CAEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQTD2L';
  for (const address of [fakePocket.contract, contracts.testDollar, contracts.list, empty]) {
    const read = await page.request.get(`/api/pocket?address=${address}`);
    expect(read.status(), address).toBe(422);
    for (const [path, data] of [
      ['/api/test/action', { action: 'knock', account: 'buyer1', pocket: address }],
      ['/api/tx/prepare', { action: 'knock', address: testAccounts.buyer1.publicKey, pocket: address }],
    ] as const) {
      const pay = await page.request.post(path, { data });
      expect(pay.status(), `${path} ${address}`).toBe(422);
      expect((await pay.json()).error.message).toBe(FAKE);
    }
  }
});

test('the page refuses a fake even if the server says it is real', async ({ page }) => {
  const { fakePocket } = await (await page.request.get('/api/config')).json();
  const real = await (await page.request.get(`/api/pocket?address=${fakePocket.copiedFrom}`)).json();
  await page.route('**/api/pocket?**', (route) => route.fulfill({ json: real }));
  await page.goto(`/${fakePocket.buyerPath}`);
  await expect(page.getByText(FAKE)).toBeVisible({ timeout: 30_000 });
  await expectNothingToPay(page);
});

test('if Stellar cannot be asked, paying is off', async ({ page }) => {
  const cfg = await (await page.request.get('/api/config')).json();
  await page.route(`${cfg.rpcUrl}/**`, (route) => route.abort());
  await page.goto(`/${cfg.fakePocket.buyerPath.replace(cfg.fakePocket.contract, cfg.fakePocket.copiedFrom)}`);
  await expect(page.getByText('We could not check this pocket with Stellar, so paying is off.')).toBeVisible({ timeout: 30_000 });
  await expectNothingToPay(page);
});

test('the real pocket it was copied from passes, and the buyer sees who they pay', async ({ page }) => {
  const { fakePocket } = await (await page.request.get('/api/config')).json();
  await page.goto(`/${fakePocket.buyerPath.replace(fakePocket.contract, fakePocket.copiedFrom)}`);
  await expect(page.getByText('This is a real KNOCK pocket. Its code cannot be changed.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('seller')).toHaveText(/^G[A-Z2-7]{55}$/);
  await expect(page.getByTestId('pay-buyer1')).toBeEnabled();
  // This browser has no Varial, and the page says so before the buyer tries.
  await expect(page.getByText('Varial (formerly Freighter) was not found in this browser')).toBeVisible();
});
