import { expect, test } from '@playwright/test';

test('desktop startup checks can be disabled without disabling manual checks', async ({ page }) => {
	const key = 'cojudge.app-update-preferences.v1';
	await page.addInitScript((key) => {
		if (!localStorage.getItem(key)) {
			localStorage.setItem(key, JSON.stringify({ version: 1, skippedVersion: '1.2.3' }));
		}
		Object.defineProperty(window, '__TAURI_INTERNALS__', {
			value: {
				invoke: async (command: string) => {
					if (command === 'cli_status') return { installed: false };
					if (command === 'plugin:updater|check') {
						document.documentElement.dataset.checked = 'yes';
					}
					return null;
				}
			}
		});
	}, key);
	await page.goto('/');
	const openMenu = async () => {
		await expect(async () => {
			await page.getByLabel('Toggle menu').click();
			await expect(page.getByRole('menu')).toBeVisible({ timeout: 500 });
		}).toPass({ timeout: 15000 });
	};
	await openMenu();
	const toggle = page.getByRole('menuitemcheckbox', { name: 'Automatically check for updates on startup' });
	await toggle.hover();
	const hint = page.getByText('Check on startup', { exact: true });
	await expect(hint).toBeVisible();
	const box = (await hint.boundingBox())!;
	expect(box.y + box.height).toBeLessThan((await toggle.boundingBox())!.y);
	expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
	await expect(toggle).toBeChecked();
	await toggle.click();
	await expect(hint).toBeHidden();
	await expect(page.getByRole('menu')).toBeVisible();
	await expect(toggle).not.toBeChecked();
	expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key))
		.toEqual({ version: 1, skippedVersion: '1.2.3', autoCheckEnabled: false });
	await page.clock.install();
	await page.reload();
	await openMenu();
	await expect(toggle).not.toBeChecked();
	await page.clock.fastForward(3000);
	const checked = () => page.evaluate(() => document.documentElement.dataset.checked);
	expect(await checked()).toBeUndefined();
	const manual = page.getByRole('menuitem', { name: 'Check for Updates', exact: true });
	expect((await manual.boundingBox())!.y).toBe((await toggle.boundingBox())!.y);
	await manual.click();
	await expect.poll(checked).toBe('yes');
});
