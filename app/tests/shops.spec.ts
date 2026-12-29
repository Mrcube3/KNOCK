import { test, expect, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

async function pressAndCheck(page: Page): Promise<string> {
  await page.getByTestId('send-stolen').click();
  await expect(page.getByTestId('run-time')).toBeVisible({ timeout: 180_000 });
  await expect(page.getByText('Recorded earlier')).toHaveCount(0);
  await expect(page.getByTestId('shop-ordinary')).toContainText('0 of 1500');
  await expect(page.getByTestId('shop-ordinary').getByText('frozen', { exact: true })).toHaveCount(3);
  await expect(page.getByTestId('shop-knock')).toContainText('1000 of 1500');
  await expect(page.getByTestId('shop-knock').getByText('frozen', { exact: true })).toHaveCount(1);
  return (await page.getByTestId('run-time').textContent()) || '';
}

test('one press on a phone-sized screen gives two real results, twice in a row', async ({ page }) => {
  await page.goto('/');
  await pressAndCheck(page);
  const firstProof = await page.getByTestId('frozen-proof').getAttribute('href');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await pressAndCheck(page);
  const secondProof = await page.getByTestId('frozen-proof').getAttribute('href');
  expect(secondProof).not.toBe(firstProof);

  // The frozen payment still has its dated note, on a pocket the page checks itself.
  await page.goto(`/${secondProof}`);
  await expect(page.getByText('The note matches this pocket and was written by the contract')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('This transaction belongs to this pocket and it succeeded')).toBeVisible();
});

test('a second press clears the old result at once, even if the server is slow', async ({ page }) => {
  await page.route('**/api/shops/press', async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.fulfill({ status: 503, json: { error: { message: 'Stellar did not answer.' } } });
  });
  await page.goto('/');
  await page.getByTestId('send-stolen').click();
  await expect(page.getByText(/^Recorded earlier, on /)).toBeVisible();
  await page.getByTestId('send-stolen').click();
  await expect(page.getByTestId('shop-ordinary')).toContainText('? of 1500', { timeout: 1500 });
  await expect(page.getByTestId('send-stolen')).toBeDisabled();
});

test('without a live answer, an earlier run is shown and labelled', async ({ page }) => {
  await page.route('**/api/shops/press', (route) => route.fulfill({ status: 503, json: { error: { message: 'Stellar did not answer.' } } }));
  await page.goto('/');
  await page.getByTestId('send-stolen').click();
  await expect(page.getByText(/^Recorded earlier, on /)).toBeVisible();
  await expect(page.getByTestId('shop-ordinary')).toContainText('0 of 1500');
  await expect(page.getByTestId('run-time')).toHaveCount(0);
});
