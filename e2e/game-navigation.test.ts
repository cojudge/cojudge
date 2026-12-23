import { expect, test, type Page } from '@playwright/test';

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

async function cancelInPlace(page: Page) {
  await page.getByRole('button', { name: 'Cancel Game', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel game', exact: true }).click();
  await expect(page).toHaveURL('/problems/two-sum');
  await expect(page.getByTitle('Start Game', { exact: true })).toBeVisible();
  await expect(page.locator('.timer')).toHaveCount(0);
}

test('cancelling keeps the attempt open until Back is clicked', async ({ page }) => {
  const attempt = page.getByRole('tab', { name: /GameHistory-/ }).first();
  const back = page.getByRole('link', { name: 'Back', exact: true });
  await expect(page.locator('.timer')).toBeVisible();
  await expect(back).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel Game', exact: true }).click();
  await page.getByRole('button', { name: 'Keep playing' }).click();
  await expect(back).toHaveCount(0);
  await cancelInPlace(page);
  await expect(attempt).toHaveAttribute('aria-selected', 'true');
  await back.click();
  await expect(page).toHaveURL('/', { timeout: 15000 });
});

test('a game isolates saved solutions and earlier attempts across languages', async ({ page }) => {
  await cancelInPlace(page);
  await page.goto('/');
  await page.evaluate(() => {
    const files = JSON.parse(localStorage.files);
    const attempts = JSON.parse(files['two-sum']);
    attempts.unshift({
      fileId: 'saved', fileName: 'Solution', language: 'java',
      content: '// saved answer', order: 0, isActive: true
    });
    files['two-sum'] = JSON.stringify(attempts);
    localStorage.files = JSON.stringify(files);
    localStorage.solutions = JSON.stringify({ 'two-sum:cpp': '// old C++ answer' });
  });
  await page.goto('/problems/two-sum?gameMode=1');
  const tabs = page.getByRole('tablist', { name: 'Editor tabs' }).getByRole('tab');
  await expect(tabs).toHaveCount(1);
  await expect(tabs).toHaveText(/GameHistory-\d+/);
  const editor = page.locator('.view-lines').first();
  await expect(editor).toContainText('twoSum');
  await page.locator('#language-select').selectOption('cpp');
  await expect(editor).toContainText('vector');
  await cancelInPlace(page);
  await expect(tabs).toHaveCount(3);
  await tabs.filter({ hasText: 'Solution' }).click();
  await page.locator('#language-select').selectOption('java');
  await expect(editor).toContainText('saved answer');
});
