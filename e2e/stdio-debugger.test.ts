import { expect, test } from '@playwright/test';

// Regression (reported from a C++ stdio problem): hovering the gutter showed
// the red breakpoint dot, but clicking it went nowhere — stdio problems had
// no Debug button, and the server routed debug runs into the
// function-signature harness. A stdio program is a whole program (like the
// Playground), so it debugs through the playground path with the selected
// test case fed on stdin.
test('stdio problem page breakpoint starts a debug session on the selected test case', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('user-settings', JSON.stringify({ preferredLanguage: 'cpp' }));
    });
    await page.route('**/api/image/status?*', route => route.fulfill({ json: { docker: true, present: true } }));
    await page.goto('/problems/static-range-sum');
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('cin.tie');

    const debugButton = page.getByRole('button', { name: 'Debug', exact: true });
    await expect(debugButton).toBeVisible();
    await expect(debugButton).toBeDisabled(); // no breakpoints yet

    // Line 6 of the C++ starter is `cin.tie(nullptr);` — an executable line.
    await page.locator('.monaco-editor .line-numbers').filter({ hasText: /^6$/ }).click();
    await expect(page.locator('.cojudge-breakpoint')).toHaveCount(1);
    await expect(debugButton).toBeEnabled();

    const state = { status: 'paused', line: 6, vars: {}, output: '' };
    let runBody: any = null;
    await page.route('**/api/run', route => {
        runBody = route.request().postDataJSON();
        return route.fulfill({ json: { jobId: 'stdio-debug-test', debug: true, state } });
    });
    await page.route('**/api/debug**', route => route.fulfill({ json: state }));

    await debugButton.click();
    await expect(page.getByText('Paused at line 6')).toBeVisible();

    // Only the selected test case is debugged, with its stdin attached.
    expect(runBody?.debugLines).toEqual([6]);
    expect(runBody?.testCases).toHaveLength(1);
    expect(typeof runBody?.testCases[0]?.stdin).toBe('string');
});
