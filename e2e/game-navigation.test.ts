import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/problems/two-sum?gameMode=1');
  // Native unload prompts require a user interaction.
  await page.getByRole('tab', { name: /GameHistory-/ }).first().click();
});

for (const action of ['reload', 'close']) {
  test(`a running game warns before ${action}`, async ({ page }) => {
    const prompt = page.waitForEvent('dialog', { timeout: 5000 });
    const navigation = action === 'reload'
      ? page.evaluate(() => { location.reload(); })
      : page.close({ runBeforeUnload: true });
    const dialog = await prompt;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.dismiss();
    await navigation;
    expect(page.isClosed()).toBe(false);
  });
}

test('a running game can continue or be cancelled from Home navigation', async ({ page }) => {
  const attempt = page.getByRole('tab', { name: /GameHistory-/ }).first();
  const back = page.getByRole('link', { name: 'Back', exact: true });
  await back.click();
  await page.getByRole('button', { name: 'Keep playing' }).click();
  await expect(attempt).toBeVisible();
  await back.click();
  await page.getByRole('button', { name: 'Cancel game' }).click();
  await expect(page).toHaveURL('/');
});
