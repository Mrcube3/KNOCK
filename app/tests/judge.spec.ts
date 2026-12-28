import { test, expect, type Locator, type Page } from '@playwright/test';

/** The refusal links to a transaction that Stellar itself reports as failed. */
async function expectFailedOnStellar(page: Page, refusal: Locator): Promise<void> {
  const hash = (await refusal.locator('a.tx-link').textContent())?.trim() || '';
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  const { rpcUrl } = await (await page.request.get('/api/config')).json();
  const answer = await page.request.post(rpcUrl, { data: { jsonrpc: '2.0', id: 1, method: 'getTransaction', params: { hash } } });
  expect((await answer.json()).result.status).toBe('FAILED');
}

// The whole "Try to break it" run: every step is a Stellar testnet
// transaction with test accounts. One test drives the six steps
// from the page, then reloads the page to check the run is remembered.
test.describe('Judge page — try to break it, in order', () => {
  test('the six steps run on testnet and show honest refusals and notes', async ({ page }) => {
    test.setTimeout(600_000);
    await page.goto('/#/judge');
    await expect(page.getByRole('heading', { name: 'Try to break it' })).toBeVisible();
    await expect(page.getByText('Every step is a transaction on Stellar testnet')).toBeVisible();
    await expect(page.getByText('All accounts are disposable test accounts signed by the KNOCK server').first()).toBeVisible();
    await expect(page.getByText('Stellar testnet · demo accounts').first()).toBeVisible();

    // Start: creates three pockets, confirms the list, flags the test thief.
    await page.getByTestId('judge-start').click();
    await expect(page.getByTestId('judge-pocket-A')).toBeVisible({ timeout: 150_000 });
    await expect(page.getByTestId('judge-pocket-A')).toContainText('empty — no payment yet');
    await expect(page.getByTestId('judge-pocket-A')).toContainText('no buyer yet');
    await expect(page.getByTestId('judge-pocket-C')).toContainText('empty — no payment yet');
    await expect(page.getByRole('heading', { name: 'Test accounts' })).toBeVisible();
    await expect(page.getByText('Test thief').first()).toBeVisible();

    // Step 1: flagged thief pays; money waits at the door.
    await page.getByTestId('step-thief-pay').click();
    await expect(page.getByTestId('detail-thief-pay')).toBeVisible({ timeout: 120_000 });
    const pocketC = page.getByTestId('judge-pocket-C');
    await expect(pocketC).toContainText('waiting at the door');
    await expect(pocketC).toContainText('buyer on the test list (reason 1)');
    await expect(pocketC).toContainText('none — nothing accepted');
    await expect(pocketC).toContainText('25.00 test dollars');

    // Step 2: plain Accept is refused (simulation only, no transaction);
    // then the owner refuses and the money goes back to the thief.
    await page.getByTestId('step-thief-refuse').click();
    const refuseDetail = page.getByTestId('detail-thief-refuse');
    await expect(refuseDetail).toBeVisible({ timeout: 120_000 });
    await expect(refuseDetail.getByTestId('refusal-text')).toContainText('The buyer is on the warning list');
    const refusedCallout = refuseDetail.locator('.callout-amber');
    await expect(refusedCallout).toContainText('recorded on Stellar as a failed transaction');
    await expectFailedOnStellar(page, refusedCallout);
    await expect(pocketC).toContainText('returned');
    await expect(pocketC).toContainText('0.00 test dollars');
    await expect(pocketC).toContainText('none — nothing accepted');

    // Step 3: clean buyer 1 pays pocket A; owner accepts and the note exists.
    await page.getByTestId('step-clean-pay').click();
    const cleanDetail = page.getByTestId('detail-clean-pay');
    await expect(cleanDetail).toBeVisible({ timeout: 120_000 });
    const pocketA = page.getByTestId('judge-pocket-A');
    await expect(pocketA).toContainText('accepted');
    await expect(pocketA).toContainText('buyer not on this list at this time');
    await expect(pocketA).toContainText('from buyer 1 · 25.00 test dollars');
    await expect(pocketA).toContainText('warned: no');
    // The note line does not say "accepted anyway".
    await expect(pocketA.locator('dd').filter({ hasText: 'from buyer 1' })).not.toContainText('accepted anyway');
    await expect(cleanDetail.locator('a.tx-link')).toHaveCount(3);
    await expect(cleanDetail.getByTestId('refusal-text')).toContainText('Only the owner may do this');
    await expectFailedOnStellar(page, cleanDetail.locator('.callout-amber'));

    // Step 4: flag buyer 1 later. Pocket A's spend is refused and its note is
    // unchanged; pocket B's separate buyer still pays and the owner spends 10.
    await page.getByTestId('step-flag-later').click();
    const flagDetail = page.getByTestId('detail-flag-later');
    await expect(flagDetail).toBeVisible({ timeout: 180_000 });
    await expect(flagDetail.getByTestId('refusal-text')).toContainText('The buyer is on the warning list');
    await expectFailedOnStellar(page, flagDetail.locator('.callout-amber'));
    await expect(pocketA).toContainText('buyer on the test list (reason 2)');
    await expect(pocketA).toContainText('accepted');
    await expect(pocketA).toContainText('from buyer 1 · 25.00 test dollars');
    await expect(pocketA.locator('dd').filter({ hasText: 'from buyer 1' })).toContainText('warned: no');
    await expect(pocketA).toContainText('25.00 test dollars');
    const pocketB = page.getByTestId('judge-pocket-B');
    await expect(pocketB).toContainText('accepted');
    await expect(pocketB).toContainText('from buyer 2 · 25.00 test dollars');
    await expect(pocketB.locator('dd').filter({ hasText: '15.00 test dollars' })).toHaveCount(2);
    await expect(pocketB.locator('dd').filter({ hasText: '10.00 test dollars' })).toHaveCount(1);

    // Step 5: owner returns what is left of pocket A to flagged buyer 1.
    await page.getByTestId('step-return-rest').click();
    const returnDetail = page.getByTestId('detail-return-rest');
    await expect(returnDetail).toBeVisible({ timeout: 120_000 });
    await expect(returnDetail).toContainText('25.00 test dollars');
    await expect(pocketA).toContainText('returned');
    await expect(pocketA).toContainText('from buyer 1 · 25.00 test dollars');
    await expect(pocketA).toContainText('25.00 test dollars');

    // Step 6: 30 test dollars pushed straight to pocket C, around the door.
    await page.getByTestId('step-push-unknown').click();
    const pushDetail = page.getByTestId('detail-push-unknown');
    await expect(pushDetail).toBeVisible({ timeout: 150_000 });
    await expect(pushDetail).toContainText('30.00 test dollars');
    await expect(pushDetail).toContainText('sender unknown');
    await expect(pocketC).toContainText('accepted');
    await expect(pocketC).toContainText('sender unknown · 30.00 test dollars');
    await expect(pocketC.locator('.note-card')).toHaveCount(0);

    // All six steps are done: each button is replaced by its result detail.
    for (const [id, detail] of [
      ['step-thief-pay', 'detail-thief-pay'],
      ['step-thief-refuse', 'detail-thief-refuse'],
      ['step-clean-pay', 'detail-clean-pay'],
      ['step-flag-later', 'detail-flag-later'],
      ['step-return-rest', 'detail-return-rest'],
      ['step-push-unknown', 'detail-push-unknown'],
    ]) {
      await expect(page.getByTestId(id)).toHaveCount(0);
      await expect(page.getByTestId(detail)).toBeVisible();
    }

    // Reload: the page remembers the run in sessionStorage and shows the
    // same pockets and steps without starting over.
    await page.reload();
    await expect(page.getByTestId('judge-pocket-C')).toContainText('sender unknown · 30.00 test dollars', { timeout: 60_000 });
    await expect(page.getByTestId('detail-return-rest')).toBeVisible();
    await expect(page.getByTestId('step-push-unknown')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Start over with fresh pockets' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start the run' })).toHaveCount(0);
  });
});
