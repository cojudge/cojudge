import { expect, test } from '@playwright/test';

// Browser coverage of the desktop menu/IPC boundary. The WebView2 deadlock
// itself requires a native Windows run; a browser mock cannot exercise it.
test('New Window reports native failures and leaves the page usable', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__TAURI_INTERNALS__ = {
      invoke: async (command: string) => {
        if (command === 'new_window') throw 'the application is still starting up';
        if (command === 'app_is_portable') return true;
        throw `Unsupported test command: ${command}`;
      }
    };
  });
  await page.goto('/?course=blind75');
  await expect(async () => {
    if (!await page.getByRole('menu').isVisible()) {
      await page.getByRole('button', { name: 'Toggle menu' }).click();
    }
    await expect(page.getByRole('menu')).toBeVisible();
  }).toPass();
  await page.getByRole('menuitem', { name: 'New Window', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Failed to open a new window: the application is still starting up');
  await expect(page.getByRole('menuitem', { name: 'New Window', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'NeetCode 150', exact: true }).click();
  await expect(page.locator('.overall-count')).toContainText('/ 150');
});
