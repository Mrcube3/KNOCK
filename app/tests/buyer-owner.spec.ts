import { test, expect } from '@playwright/test';
import { prepareList, createDealViaPage, payAsTestBuyer, resultTxHash, doneTitle, tamperDealFragment } from './helpers';

test.describe.configure({ mode: 'serial' });

test.describe('Buyer and owner finish a deal using only the pages (Stellar testnet)', () => {
  test.beforeAll(async ({ request }) => {
    await prepareList(request, { clean: ['buyer1', 'buyer2'], flagged: ['thief'] });
  });

  test('new deal → buyer 1 pays → owner accepts → pockets → spend 10 → return the rest → proof', async ({ page }) => {
    const what = `E2E used lamp, works (${Date.now()})`;
    const links = await createDealViaPage(page, what, '25');

    // Buyer page: deal is shown clearly and checked against the fingerprint.
    await page.goto(links.buyerUrl);
    await expect(page.getByTestId('deal-what')).toHaveText(what);
    await expect(page.getByTestId('deal-price')).toHaveText('25.00 test dollars');
    await expect(
      page.locator('.callout-title').filter({ hasText: 'The deal text matches the fingerprint in the pocket contract' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connect Freighter wallet' })).toBeVisible();

    await payAsTestBuyer(page, links.buyerUrl, 'buyer1');
    await expect(page.locator('.callout-title').filter({ hasText: 'Money is waiting at the door' })).toBeVisible();
    await expect(page.locator('.callout-green').filter({ hasText: 'Done on testnet' }).first()).toContainText(
      'The money now waits at the door.',
    );

    // At the door: green (on the test list) and accept.
    await page.goto(links.doorUrl);
    await expect(page.getByTestId('door-deal-what')).toHaveText(what);
    await expect(page.locator('.callout-title').filter({ hasText: 'not on this list at this time' })).toBeVisible();
    await page.getByTestId('door-accept').click();
    await expect(doneTitle(page)).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('.badge-green').filter({ hasText: /^accepted$/ }).first()).toBeVisible();
    const acceptTx = await resultTxHash(page);

    const cfg = await (await page.request.get('/api/config')).json();
    const note = page.locator('.note-card');
    await expect(note).toContainText('Dated note (written once, never changes)');
    await expect(note).toContainText(cfg.testAccounts.buyer1.publicKey);
    await expect(note).toContainText('25.00 test dollars');
    await expect(note).toContainText('Warning shown at accept');
    await expect(note).toContainText('no');
    await expect(note).toContainText('Owner accepted anyway');

    // Pockets page lists this payment with what is left.
    await page.goto('/#/pockets');
    const card = page.getByTestId('pocket-card').filter({ hasText: what }).first();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card).toContainText('accepted');
    await expect(card).toContainText('25.00 test dollars');
    await expect(card).toContainText('Spend (25.00 left)');

    // Spend 10 from this pocket using the Spend page.
    await page.goto(links.doorUrl);
    await page.getByRole('link', { name: 'Spend from this pocket' }).click();
    await expect(page.getByTestId('spend-pay')).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('spend-to')).toHaveValue(cfg.testAccounts.merchant.publicKey);
    await expect(page.getByTestId('spend-available')).toHaveText('25.00 test dollars');
    await page.getByTestId('spend-amount').fill('10');
    await page.getByTestId('spend-pay').click();
    await expect(doneTitle(page)).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('spend-available')).toHaveText('15.00 test dollars', { timeout: 30_000 });
    await expect(page.getByTestId('spend-amount')).toHaveValue('');
    await expect(page.locator('.kv').first()).toContainText('10.00 test dollars');

    // Try to overspend: the form refuses before sending anything.
    await page.getByTestId('spend-amount').fill('99');
    await page.getByTestId('spend-pay').click();
    await expect(page.locator('.form-error').first()).toContainText('more than can be spent');

    // At the door: return the rest to the buyer. Note stays unchanged.
    await page.goto(links.doorUrl);
    await page.getByTestId('door-return-open').click();
    await expect(
      page.locator('.callout-title').filter({ hasText: 'Confirm: return and close this pocket?' }),
    ).toBeVisible();
    await page.getByTestId('door-return-confirm').click();
    await expect(doneTitle(page)).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('.badge-gray').filter({ hasText: /^returned$/ }).first()).toBeVisible();
    await expect(page.locator('.note-card')).toContainText(cfg.testAccounts.buyer1.publicKey);
    await expect(page.locator('.note-card')).toContainText('25.00 test dollars');

    // Proof page: deal matches, note is shown, create tx and accept tx check out.
    await page.goto(links.proofUrl);
    await expect(page.getByTestId('proof-deal-what')).toHaveText(what);
    await expect(
      page.locator('.callout-title').filter({ hasText: 'Deal text matches the fingerprint in the pocket contract' }),
    ).toBeVisible();
    await expect(page.locator('.note-card')).toContainText('Dated note (written once, never changes)');
    await expect(page.locator('.note-card')).toContainText(cfg.testAccounts.buyer1.publicKey);
    await expect(page.getByText('This does not stop a freeze and is not legal advice.').first()).toBeVisible();
    await expect(
      page.locator('.callout-title').filter({ hasText: 'Horizon testnet found this transaction and it succeeded' }),
    ).toBeVisible({ timeout: 45_000 });

    await page.getByTestId('tx-check-input').fill(acceptTx);
    await page.getByTestId('tx-check-button').click();
    await expect(page.locator('.kv code').filter({ hasText: acceptTx }).first()).toBeVisible({ timeout: 45_000 });
    await expect(
      page.locator('.callout-title').filter({ hasText: 'Horizon testnet found this transaction and it succeeded' }),
    ).toBeVisible();
  });

  test('owner refuses a waiting payment: the money goes back to buyer 2 and no note is written', async ({ page }) => {
    const what = `E2E refused item (${Date.now()})`;
    const links = await createDealViaPage(page, what, '25');
    await payAsTestBuyer(page, links.buyerUrl, 'buyer2');

    await page.goto(links.doorUrl);
    await expect(page.getByTestId('door-refuse')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('door-refuse').click();
    await expect(doneTitle(page)).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('.callout-green').filter({ hasText: 'Done on testnet' })).toContainText(
      'The waiting money went back to the buyer. No note was written.',
    );
    await expect(page.locator('.badge-gray').filter({ hasText: /^returned$/ }).first()).toBeVisible();
    await expect(page.locator('.note-card')).toHaveCount(0);
    await expect(page.locator('.card-title').filter({ hasText: 'This pocket is closed' })).toBeVisible();

    await page.goto(links.buyerUrl);
    await expect(page.locator('.callout-title').filter({ hasText: 'This pocket is closed' })).toBeVisible();
    await expect(page.locator('.note-card')).toHaveCount(0);
  });

  test('flagged buyer: plain Accept is refused (simulation only); Accept anyway needs a second step and writes a warned note', async ({
    page,
  }) => {
    const what = `E2E flagged buyer item (${Date.now()})`;
    const links = await createDealViaPage(page, what, '15');
    await payAsTestBuyer(page, links.buyerUrl, 'thief');
    await expect(page.locator('.callout-title').filter({ hasText: 'on the test list' }).first()).toBeVisible();
    await expect(page.locator('.callout-title').filter({ hasText: 'Money is waiting at the door' })).toBeVisible();

    await page.goto(links.doorUrl);
    await expect(page.locator('.callout-title').filter({ hasText: 'This buyer is on the test list' })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.badge-red').filter({ hasText: 'on the test list' }).first()).toBeVisible();

    // First step is not enough: the second step is hidden until asked for.
    await expect(page.getByTestId('door-accept-anyway-confirm')).toHaveCount(0);

    // Plain Accept: refused by simulation, nothing sent, still waiting, no note.
    await page.getByTestId('door-accept').click();
    await expect(
      page.locator('.callout-title').filter({ hasText: 'Refused by the contract (simulation only — nothing was sent)' }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.callout-amber').filter({ hasText: 'Flagged (pocket contract error 4)' })).toBeVisible();
    await expect(page.locator('.badge-amber').filter({ hasText: 'waiting at the door' }).first()).toBeVisible();
    await expect(page.locator('.note-card')).toHaveCount(0);
    await expect(page.locator('.callout-green').filter({ hasText: 'Done on testnet' })).toHaveCount(0);

    // Open the second step, then cancel once to see it does nothing.
    await page.getByTestId('door-accept-anyway-open').click();
    await expect(
      page.locator('.callout-title').filter({ hasText: 'Are you sure? This writes a permanent warning into the note' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('door-accept-anyway-confirm')).toHaveCount(0);
    await expect(page.locator('.note-card')).toHaveCount(0);

    // Really accept anyway.
    await page.getByTestId('door-accept-anyway-open').click();
    await page.getByTestId('door-accept-anyway-confirm').click();
    await expect(doneTitle(page)).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('.badge-green').filter({ hasText: /^accepted$/ }).first()).toBeVisible();
    const note = page.locator('.note-card');
    await expect(note).toContainText('Warning shown at accept');
    await expect(note).toContainText('yes — buyer was on the test list');
    await expect(note).toContainText('Owner accepted anyway');
    await expect(note).toContainText('yes — accepted while flagged');
  });

  test('a tampered deal link is refused on the buyer page and fails the proof check', async ({ page }) => {
    const what = `E2E tamper original (${Date.now()})`;
    const links = await createDealViaPage(page, what, '25');
    const badFragment = tamperDealFragment(links.fragment);

    // Buyer page: the edited text does NOT match the pocket. Paying is off.
    await page.goto(`/#/pay/${links.pocket}?deal=${badFragment}`);
    await expect(
      page.locator('.callout-title').filter({ hasText: 'The deal text in this link does NOT match this pocket' }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(`TAMPERED: ${what}`)).toBeVisible();
    await expect(page.getByTestId('pay-buyer1')).toBeDisabled();
    await expect(page.getByTestId('pay-buyer2')).toBeDisabled();
    await expect(page.getByTestId('pay-thief')).toBeDisabled();
    await expect(page.getByTestId('pay-wallet')).toBeDisabled();
    await expect(page.locator('.badge-blue').filter({ hasText: 'empty — no payment yet' }).first()).toBeVisible();

    // Proof page with the same tampered text: the fingerprint check fails and
    // the tampered text is never shown as "the deal".
    await page.goto(`/#/proof/${links.pocket}?deal=${badFragment}`);
    await expect(
      page.locator('.callout-title').filter({ hasText: 'Deal text does NOT match this pocket contract' }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.kv .badge-red').filter({ hasText: 'NO MATCH' }).first()).toBeVisible();
    await expect(page.locator('.kv').first()).toContainText('Fingerprint comparison');
    await expect(page.getByTestId('proof-deal-what')).toContainText('TAMPERED:');

    // The original link still checks out and the pocket is still empty.
    await page.goto(links.proofUrl);
    await expect(
      page.locator('.callout-title').filter({ hasText: 'Deal text matches the fingerprint in the pocket contract' }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('proof-deal-what')).toHaveText(what);
  });

  test('new deal form refuses a zero price without sending anything', async ({ page }) => {
    await page.goto('/#/new');
    await page.getByTestId('what-input').fill('Invalid zero price item');
    await page.getByTestId('price-input').fill('0');
    await page.getByTestId('create-deal').click();
    await expect(page.locator('.form-error').first()).toContainText('Price must be a positive amount');
    await expect(page.getByTestId('deal-result').locator('.callout')).toHaveCount(0);
  });
});
