import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/?course=blind75');
  // Wait for hydration through a real interaction, and disable hover preloads
  // so the test controls the navigation response rather than a cached preload.
  await expect(async () => {
    if (!await page.getByRole('menu').isVisible()) {
      await page.getByRole('button', { name: 'Toggle menu' }).click();
    }
    await expect(page.getByRole('menu')).toBeVisible();
  }).toPass();
  await page.getByRole('button', { name: 'Toggle menu' }).click();
  await page.evaluate(() => document.body.setAttribute('data-sveltekit-preload-data', 'off'));
});

// The course-tab navigation waits for __data.json, which can take seconds on
// slow connections. Hold that response so the pending UI stays observable,
// then assert the spinner, status line, and dimmed content appear and clear.
test('course tab shows loading state while course data is slow', async ({ page }) => {
  const nc150Tab = page.getByRole('link', { name: 'NeetCode 150' });
  await expect(nc150Tab).toBeVisible();

  await page.route('**/__data.json*', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });

  await nc150Tab.click();

  const pendingTab = page.locator('.tab.pending');
  await expect(pendingTab).toBeVisible();
  await expect(pendingTab).toContainText('NeetCode 150');
  await expect(pendingTab.locator('.tab-spinner')).toBeVisible();
  await expect(page.locator('.intro.stale')).toBeVisible();
  await page.screenshot({ path: '/tmp/course-tab-loading.png' });

  await expect(page).toHaveURL(/course=nc150/);
  await expect(page.locator('.overall-count')).toContainText('/ 150');
  await expect(page.locator('.tab.pending')).toHaveCount(0);
  await expect(page.locator('.stale')).toHaveCount(0);
});

test('cached course stays bright and preserves scrolling when its refresh completes', async ({ page }) => {
  await page.getByRole('link', { name: 'NeetCode 150', exact: true }).click();
  await expect(page).toHaveURL(/course=nc150/);

  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/__data.json*', async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole('link', { name: 'Blind 75', exact: true }).click();
  await expect(page.locator('.overall-count')).toContainText('/ 75');
  await expect(page.locator('.stale')).toHaveCount(0);
  await expect(page.locator('.tab.pending')).toHaveCount(0);
  // Interact with the cached course before its server response arrives.
  await page.getByRole('button', { name: 'Array (0 / 10)', exact: false }).click();
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(100);
  release();
  await expect(page).toHaveURL(/course=blind75/);
  await expect(page.locator('.intro')).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
  await expect(page.locator('.stale')).toHaveCount(0);
});

test('rapid course switches keep the last selection after an older response arrives', async ({ page }) => {
  await page.getByRole('link', { name: 'NeetCode 150', exact: true }).click();
  await expect(page).toHaveURL(/course=nc150/);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  let finished!: () => void;
  const completed = new Promise<void>((resolve) => { finished = resolve; });
  await page.route('**/__data.json*', async (route) => {
    await held;
    await route.continue();
    finished();
  });
  await page.getByRole('link', { name: 'Blind 75', exact: true }).click();
  await expect(page.locator('.overall-count')).toContainText('/ 75');
  await page.getByRole('link', { name: 'NeetCode 150', exact: true }).click();
  await expect(page.locator('.overall-count')).toContainText('/ 150');
  release();
  await completed;
  await expect(page).toHaveURL(/course=nc150/);
  await expect(page.locator('.overall-count')).toContainText('/ 150');
  await expect(page.locator('.stale')).toHaveCount(0);
});
