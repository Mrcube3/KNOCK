import { test, expect, type Page } from '@playwright/test';
import { acceptCleanPayment, createDealViaPage, payAsTestBuyer, prepareList } from './helpers';

/**
 * Waiting an hour for the list to go stale is not practical, so the list time
 * in pocket reads is moved back two hours until the keeper confirms. The
 * confirmation and every payment are still testnet transactions.
 */
async function showOldListUntilConfirmed(page: Page): Promise<void> {
  let old = true;
  await page.route('**/api/test/keeper-confirm', async (route) => {
    const res = await route.fetch();
    old = false;
    await route.fulfill({ response: res });
  });
  await page.route('**/api/pocket/**', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (old && body.list) body.list.confirmed -= 7200;
    await route.fulfill({ response: res, json: body });
  });
}

test('an old list can be confirmed from the door and spend pages, then the owner can go on', async ({ page }) => {
  await prepareList(page.request, { clean: ['buyer1'], flagged: [] });
  const links = await createDealViaPage(page, `E2E old list (${Date.now()})`, '25');
  await payAsTestBuyer(page, links.buyerUrl, 'buyer1');

  await showOldListUntilConfirmed(page);
  await page.goto(links.doorUrl);
  await expect(page.getByText('List is old', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('refresh-list').click();
  await expect(page.locator('.callout-title').filter({ hasText: 'not on this list at this time' })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('refresh-list')).toHaveCount(0);
  await acceptCleanPayment(page, links.doorUrl);

  await page.unrouteAll();
  await showOldListUntilConfirmed(page);
  await page.goto(`/#/spend/${links.pocket}`);
  await expect(page.getByTestId('spend-pay')).toBeDisabled({ timeout: 30_000 });
  await page.getByTestId('refresh-list').click();
  await expect(page.getByTestId('spend-pay')).toBeEnabled({ timeout: 90_000 });
});

test('the proof page only accepts a transaction that touched this pocket', async ({ page }) => {
  const { flows } = await (await page.request.get('/api/config')).json();
  const proof = (hash: string) => `/${flows.accepted.pagePaths.proof.split('&tx=')[0]}&tx=${hash}`;
  const title = (text: string) => page.locator('.callout-title').filter({ hasText: text });

  for (const [hash, did] of [
    [flows.accepted.txs.create, 'the owner created this pocket'],
    [flows.accepted.txs.knock, 'the buyer paid into this pocket'],
    [flows.accepted.txs.open, 'the owner accepted the payment'],
    [flows.accepted.txs.pay, 'the owner spent from this pocket'],
  ]) {
    await page.goto(proof(hash));
    await expect(title('This transaction belongs to this pocket and it succeeded')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(`What it did: ${did}`)).toBeVisible();
  }

  // Successful transactions of other pockets, and one on the list contract.
  const { create, open } = flows.flaggedLater.stillPays.txs;
  for (const hash of [create, open, flows.refused.flagTx]) {
    await page.goto(proof(hash));
    await expect(page.locator('.kv code').filter({ hasText: hash })).toBeVisible({ timeout: 30_000 });
    await expect(title('This transaction is NOT for this pocket')).toBeVisible();
    await expect(title('belongs to this pocket and it succeeded')).toHaveCount(0);
  }
});
