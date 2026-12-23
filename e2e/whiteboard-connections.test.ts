import { expect, test, type Page } from '@playwright/test';

const storageKey = 'cojudge-whiteboard-v1';
async function board(page: Page) {
	return page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).elements, storageKey);
}
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(to.x, to.y, { steps: 10 });
	await page.mouse.up();
}

test('arrowheads are independent and persistent, while normal lines remain unattached', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await openBoard(page);
	await page.locator('.drawing-canvas').focus();
	await page.keyboard.press('5');
	await page.getByLabel('Start arrowhead', { exact: true }).click();
	await page.getByRole('button', { name: 'start arrowhead: Filled triangle', exact: true }).click();
	await page.getByLabel('End arrowhead', { exact: true }).click();
	await page.getByRole('button', { name: 'end arrowhead: Outlined triangle', exact: true }).click();
	await drag(page, { x: 450, y: 300 }, { x: 750, y: 400 });
	await expect.poll(async () => (await board(page))[0]).toMatchObject({ startArrowhead: 'triangle', endArrowhead: 'triangle-outline' });
	await expect(page.locator('.elements-layer > g').first().locator('path')).toHaveCount(3);
	await page.getByLabel('Start arrowhead', { exact: true }).click();
	await page.getByRole('button', { name: 'start arrowhead: None', exact: true }).click();
	await expect(page.locator('.elements-layer > g').first().locator('path')).toHaveCount(2);
	await page.locator('.drawing-canvas').focus();
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(async () => (await board(page))[0].startArrowhead).toBe('triangle');
	await page.reload();
	await expect(page.locator('.elements-layer > g').first().locator('path')).toHaveCount(3);
	await page.locator('.drawing-canvas').focus();
	await page.keyboard.press('2');
	await drag(page, { x: 350, y: 500 }, { x: 450, y: 600 });
	await page.keyboard.press('6');
	await drag(page, { x: 400, y: 550 }, { x: 700, y: 550 });
	await expect.poll(async () => (await board(page)).find((element: any) => element.type === 'line')).toMatchObject({ x: 400, y: 550, width: 300, height: 0 });
	let line = (await board(page)).find((element: any) => element.type === 'line');
	expect(line.startConnection).toBeUndefined();
	expect(line.endConnection).toBeUndefined();
	const handle = (await page.locator('[data-endpoint="end"]').boundingBox())!;
	await drag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: 420, y: 570 });
	await expect.poll(async () => (await board(page)).find((element: any) => element.type === 'line').width).toBe(20);
	line = (await board(page)).find((element: any) => element.type === 'line');
	expect(line.endConnection).toBeUndefined();
	await drag(page, { x: 380, y: 520 }, { x: 480, y: 620 });
	await expect.poll(async () => (await board(page)).find((element: any) => element.type === 'rectangle').x).toBe(450);
	expect((await board(page)).find((element: any) => element.type === 'line')).toEqual(line);
});

test('chosen edge positions survive endpoint editing, moving, resizing, reload, and duplication', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await openBoard(page);
	await page.locator('.drawing-canvas').focus();
	await page.keyboard.press('2');
	await drag(page, { x: 400, y: 300 }, { x: 600, y: 500 });
	await page.keyboard.press('5');
	await drag(page, { x: 450, y: 300 }, { x: 850, y: 400 });
	const arrow = async () => (await board(page)).find((element: any) => element.type === 'arrow');
	await expect.poll(arrow).toMatchObject({ x: 450, y: 300, startConnection: { anchor: { x: -0.5, y: -1 } } });
	const startHandle = page.locator('[data-endpoint="start"]');
	for (const point of [{ x: 400, y: 440 }, { x: 550, y: 500 }, { x: 600, y: 350 }]) {
		const handle = (await startHandle.boundingBox())!;
		await drag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, point);
		await expect.poll(arrow).toMatchObject({ x: point.x, y: point.y });
	}
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(arrow).toMatchObject({ x: 550, y: 500 });
	await page.reload();
	await expect(page.locator('.elements-layer > g')).toHaveCount(2);
	await expect.poll(arrow).toMatchObject({ x: 550, y: 500, startConnection: { anchor: { x: 0.5, y: 1 } } });
	await drag(page, { x: 450, y: 400 }, { x: 500, y: 450 });
	await expect.poll(arrow).toMatchObject({ x: 600, y: 550 });
	const resize = (await page.locator('[data-resize-handle="se"]').boundingBox())!;
	await drag(page, { x: resize.x + resize.width / 2, y: resize.y + resize.height / 2 }, { x: 750, y: 650 });
	await expect.poll(arrow).toMatchObject({ x: 675, y: 650 });
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('ControlOrMeta+d');
	await expect.poll(async () => (await board(page)).length).toBe(4);
	const copies = (await board(page)).slice(2);
	expect(copies.find((element: any) => element.type === 'arrow')).toMatchObject({
		x: 693, y: 668, startConnection: {
			elementId: copies.find((element: any) => element.type === 'rectangle').id,
			anchor: { x: 0.5, y: 1 }
		}
	});
});

test('connectors follow shapes, reconnect, detach, undo, and survive reload', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.addInitScript((key) => {
		if (localStorage.getItem(key)) return;
		localStorage.setItem(key, JSON.stringify({ version: 1, elements: [
			{ id: 'a', type: 'rectangle', x: 320, y: 250 },
			{ id: 'b', type: 'ellipse', x: 650, y: 250 },
			{ id: 'c', type: 'diamond', x: 650, y: 550 }
		].map((element) => ({ ...element, width: 100, height: 100, stroke: '#1b1b1f', fill: 'transparent',
			strokeWidth: 2, strokeStyle: 'solid', opacity: 100, fontSize: 24 })) }));
	}, storageKey);
	await openBoard(page);
	await expect(page.locator('.elements-layer > g')).toHaveCount(3);
	await page.locator('.drawing-canvas').focus();
	await page.keyboard.press('a');
	await drag(page, { x: 370, y: 300 }, { x: 700, y: 300 });
	await expect.poll(async () => (await board(page)).find((element: any) => element.type === 'arrow')).toMatchObject({
		startConnection: { elementId: 'a' }, endConnection: { elementId: 'b' }, x: 420, y: 300, width: 230, height: 0
	});

	// Verify the SVG updates during dragging, before pointerup saves the board.
	await page.mouse.move(700, 300);
	await page.mouse.down();
	await page.mouse.move(900, 400, { steps: 10 });
	await expect(page.locator('.elements-layer > g').last().locator('path').first()).not.toHaveAttribute('d', 'M 420 300 L 650 300');
	await page.mouse.up();
	const moved = (await board(page)).find((element: any) => element.type === 'arrow');
	await page.mouse.click(moved.x + moved.width / 2, moved.y + moved.height / 2);
	const endHandle = page.locator('[data-endpoint="end"]');
	await expect(endHandle).toBeVisible();
	let handle = (await endHandle.boundingBox())!;
	await drag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: 700, y: 600 });
	await expect.poll(async () => (await board(page)).find((element: any) => element.type === 'arrow').endConnection).toEqual({ elementId: 'c' });

	handle = (await endHandle.boundingBox())!;
	await page.keyboard.down('Alt');
	await drag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: 700, y: 600 });
	await page.keyboard.up('Alt');
	await expect.poll(async () => (await board(page)).find((element: any) => element.type === 'arrow').endConnection).toBeUndefined();
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(async () => (await board(page)).find((element: any) => element.type === 'arrow').endConnection).toEqual({ elementId: 'c' });
	await page.reload();
	await expect(page.locator('.elements-layer > g')).toHaveCount(4);
	await drag(page, { x: 700, y: 600 }, { x: 800, y: 650 });
	await expect.poll(async () => (await board(page)).find((element: any) => element.id === 'c').x).toBe(750);
	const restored = (await board(page)).find((element: any) => element.type === 'arrow');
	await expect(restored.endConnection).toEqual({ elementId: 'c' });
	expect(restored.x + restored.width).toBeGreaterThan(750);

	const resize = (await page.locator('[data-resize-handle="se"]').boundingBox())!;
	await drag(page, { x: resize.x + resize.width / 2, y: resize.y + resize.height / 2 }, { x: 950, y: 780 });
	const resized = (await board(page)).find((element: any) => element.type === 'arrow');
	expect(resized.endConnection).toEqual({ elementId: 'c' });
	expect(resized.width).not.toBe(restored.width);

	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('ControlOrMeta+d');
	await expect.poll(async () => (await board(page)).length).toBe(8);
	const copies = (await board(page)).slice(4);
	const copiedLine = copies.find((element: any) => element.type === 'arrow');
	expect(copiedLine.startConnection.elementId).toBe(copies.find((element: any) => element.type === 'rectangle').id);
	expect(copiedLine.endConnection.elementId).toBe(copies.find((element: any) => element.type === 'diamond').id);
	expect(copiedLine.x).toBeCloseTo(resized.x + 18);
});

test('bend handles route an arrow and embedded labels stay with the route', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.addInitScript((key) => {
		if (localStorage.getItem(key)) return;
		localStorage.setItem(key, JSON.stringify({ version: 1, elements: [
			{ id: 'a', type: 'diamond', x: 320, y: 250, width: 100, height: 100 },
			{ id: 'b', type: 'diamond', x: 650, y: 550, width: 100, height: 100 },
			{ id: 'arrow', type: 'arrow', x: 370, y: 300, width: 330, height: 300,
				startConnection: { elementId: 'a' }, endConnection: { elementId: 'b' } }
		].map((element) => ({ ...element, stroke: '#1b1b1f', fill: 'transparent',
			strokeWidth: 2, strokeStyle: 'solid', opacity: 100, fontSize: 24 })) }));
	}, storageKey);
	await openBoard(page);
	await expect(page.locator('.elements-layer > g')).toHaveCount(3);
	await page.mouse.click(535, 450);
	const midpoint = page.locator('[data-insert-index="0"]');
	await expect(midpoint).toBeVisible();
	const handle = (await midpoint.boundingBox())!;
	await drag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: 375, y: 605 });
	await expect.poll(async () => (await board(page)).find((element: any) => element.id === 'arrow')).toMatchObject({
		x: 370, y: 350, width: 280, height: 250, points: [{ x: 0, y: 250 }]
	});
	const arrow = page.locator('.elements-layer > g').last();
	await expect(arrow.locator('path').first()).toHaveAttribute('d', 'M 370 350 L 370 576 Q 370 600 394 600 L 650 600');

	await page.mouse.dblclick(550, 600);
	const editor = page.getByRole('textbox', { name: 'Whiteboard text' });
	await expect(editor).toBeFocused();
	await editor.fill('Yes\ncontinue');
	await editor.press('ControlOrMeta+Enter');
	await expect(arrow.locator('text')).toContainText('Yes');
	await expect.poll(async () => (await board(page)).find((element: any) => element.id === 'arrow').text).toBe('Yes\ncontinue');
	const labelBefore = await arrow.locator('text tspan').first().getAttribute('x');
	await drag(page, { x: 370, y: 300 }, { x: 470, y: 300 });
	await expect(arrow.locator('text tspan').first()).not.toHaveAttribute('x', labelBefore!);
	await expect(arrow.locator('text')).toContainText('continue');

	// Double-clicking a bend edits text without changing the route.
	let label = (await arrow.locator('text').boundingBox())!;
	await page.mouse.click(label.x + label.width / 2, label.y + label.height / 2);
	const beforeBendClick = (await board(page)).find((element: any) => element.id === 'arrow').points;
	await page.locator('[data-bend-index="0"]').dblclick();
	await expect(editor).toBeFocused();
	await expect(editor).toHaveValue('Yes\ncontinue');
	await editor.press('Escape');
	expect((await board(page)).find((element: any) => element.id === 'arrow').points).toEqual(beforeBendClick);
	// Bend removal is a separate, deliberate right-click action and remains undoable.
	await page.locator('[data-bend-index="0"]').click({ button: 'right' });
	await expect.poll(async () => (await board(page)).find((element: any) => element.id === 'arrow').points).toEqual([]);
	await page.keyboard.press('ControlOrMeta+z');
	await expect.poll(async () => (await board(page)).find((element: any) => element.id === 'arrow').points.length).toBe(1);
	await page.reload();
	await expect(arrow.locator('text')).toContainText('continue');
	await expect(arrow.locator('path').first()).toHaveAttribute('d', / Q /);
	label = (await arrow.locator('text').boundingBox())!;
	await page.mouse.dblclick(label.x + label.width / 2, label.y + label.height / 2);
	await expect(editor).toHaveValue('Yes\ncontinue');
	await editor.fill('');
	await editor.press('ControlOrMeta+Enter');
	await expect(arrow.locator('text')).toHaveCount(0);
	await expect(arrow.locator('path').first()).toHaveAttribute('d', / Q /);
});

test('zen mode hides controls, persists and supports macOS Option+Z', async ({ page }) => {
	await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }));
	await openBoard(page);
	const canvas = page.locator('.drawing-canvas');
	const selectDraw = () => expect(async () => {
		await canvas.focus();
		await page.keyboard.press('p');
		await expect(page.getByRole('button', { name: 'Draw (7 or P)', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 500 });
	}).toPass({ timeout: 15000 });
	await selectDraw();
	const styles = page.getByLabel('Element styles');
	await expect(styles).toBeVisible();
	await page.getByLabel('Open main menu').click();
	const toggle = page.getByRole('button', { name: 'Zen mode' });
	await expect(toggle.locator('kbd')).toHaveText('Option+Z');
	await toggle.click();
	await expect(page.locator('.toast')).toContainText('Zen mode on · Option+Z');
	await expect(page.locator('.toast svg')).toHaveCount(1);
	expect(await page.locator('.toast svg').innerHTML()).toBe(await toggle.locator('svg').innerHTML());
	await toggle.dispatchEvent('keydown', { key: 'Ω', code: 'KeyZ', altKey: true });
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	await expect(page.locator('.toast')).toContainText('Zen mode off · Option+Z');
	await expect(page.locator('.toast svg line')).toHaveCount(1);
	await expect(toggle.locator('svg line')).toHaveCount(0);
	await toggle.press('Alt+z');
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('button', { name: 'Canvas grid' })).toBeVisible();
	await page.getByLabel('Open main menu').click();
	await expect(styles).toBeHidden();
	await expect(page.getByLabel('Zoom in')).toBeHidden();
	await expect(page.getByLabel('Open help')).toBeHidden();
	await drag(page, { x: 400, y: 300 }, { x: 500, y: 400 });
	await expect.poll(async () => (await board(page)).length).toBe(1);
	await page.reload();
	await selectDraw();
	await expect(styles).toBeHidden();
	await canvas.dispatchEvent('keydown', { key: 'Ω', code: 'KeyZ', altKey: true });
	await expect(styles).toBeVisible();
	await page.keyboard.press('Alt+z');
	await expect(styles).toBeHidden();
});

async function openBoard(page: Page) {
	await page.goto('/whiteboard');
	// Wait for Whiteboard.onMount before interacting with server-rendered buttons.
	await page.waitForFunction(() => document.documentElement.style.overscrollBehavior === 'none');
}

test('toolbar hints face the canvas on wide and compact whiteboards', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await openBoard(page);
	// Leave space above the toolbar as a desktop title bar would.
	await page.addStyleTag({ content: '.whiteboard-page { --titlebar-height: 60px; }' });
	const toolbar = page.getByRole('toolbar', { name: 'Drawing tools' });
	const hand = toolbar.getByRole('button', { name: 'Hand (H)' });
	const hint = page.getByText('Hand (H)', { exact: true });
	await hand.hover();
	await expect(hint).toBeInViewport();
	expect((await hint.boundingBox())!.y).toBeGreaterThan(await toolbar.evaluate(el => el.getBoundingClientRect().bottom));

	await page.mouse.move(0, 0);
	await page.locator('.whiteboard-page').evaluate(el => { el.style.width = '900px'; });
	await hand.hover();
	await expect(hint).toBeInViewport();
	expect(await hint.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan((await toolbar.boundingBox())!.y);
});

test('text tool shows shortcuts and Escape protects unsaved drafts', async ({ page }) => {
	await openBoard(page);
	const tool = page.getByRole('button', { name: 'Text (8 or T)', exact: true });
	await tool.hover();
	await expect(page.getByText('Text (8 or T)', { exact: true })).toBeInViewport();
	await tool.click();
	await page.locator('.drawing-canvas').click({ position: { x: 400, y: 300 } });
	const editor = page.getByLabel('Whiteboard text');
	await expect(editor).toBeFocused();
	// Desktop webviews may suppress browser confirmation dialogs.
	await page.evaluate(() => { window.confirm = () => false; });
	await editor.fill('Draft');
	const dialog = page.getByRole('dialog', { name: 'Discard text changes?' });
	await editor.press('Escape');
	const keep = dialog.getByRole('button', { name: 'Keep editing' });
	await expect(keep).toBeFocused();
	await keep.click();
	await expect(editor).toHaveValue('Draft');
	await expect(editor).toBeFocused();
	await editor.press('Escape');
	await expect(dialog).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(editor).toBeFocused();
	await expect(editor).toHaveValue('Draft');
	await editor.press('Escape');
	await dialog.getByRole('button', { name: 'Discard changes' }).click();
	await expect(editor).toBeHidden();
	await expect(page.locator('.drawing-canvas tspan')).toHaveCount(0);

	await tool.click();
	await page.locator('.drawing-canvas').click({ position: { x: 400, y: 300 } });
	await editor.press('Escape');
	await expect(editor).toBeHidden();
	await expect(dialog).toBeHidden();
});

test('draft survives reload and board updates until committed or discarded', async ({ page }) => {
	await openBoard(page);
	const editor = page.getByLabel('Whiteboard text');
	const tool = page.getByRole('button', { name: 'Text (8 or T)', exact: true });
	const canvas = page.locator('.drawing-canvas');
	await tool.click();
	await canvas.click({ position: { x: 400, y: 300 } });
	await editor.fill('Local note');
	await expect(page.locator('.saved-indicator')).toHaveText('Draft saved');
	await page.reload();
	await expect(editor).toHaveValue('Local note');
	await expect(editor).toBeFocused();
	await page.evaluate((key) => {
		localStorage.setItem(key, JSON.stringify({ version: 1, elements: [
			{ id: 'remote', type: 'text', text: 'Remote note', x: 100, y: 100, width: 150, height: 30 }
		] }));
		window.dispatchEvent(new Event('cojudge:whiteboard-restored'));
	}, storageKey);
	await expect(editor).toHaveValue('Local note');
	await editor.press('Control+Enter');
	await expect(editor).toBeHidden();
	expect((await board(page)).map((item: { text: string }) => item.text)).toEqual(['Remote note', 'Local note']);
	await tool.click();
	await canvas.click({ position: { x: 500, y: 400 } });
	await editor.fill('Discard me');
	await expect(page.locator('.saved-indicator')).toHaveText('Draft saved');
	await editor.press('Escape');
	await page.getByRole('dialog').getByRole('button', { name: 'Discard changes' }).click();
	await expect(editor).toBeHidden();
	await page.reload();
	await expect(tool).toBeVisible();
	await expect(editor).toHaveCount(0);
	expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('cojudge-text-draft:')))).toEqual([]);
});

test('a second tab leaves active drafts alone and conflicting edits keep both versions', async ({ page, context }) => {
	await openBoard(page);
	const editor = page.getByLabel('Whiteboard text');
	await page.getByRole('button', { name: 'Text (8 or T)', exact: true }).click();
	await page.locator('.drawing-canvas').click({ position: { x: 400, y: 300 } });
	await editor.fill('Original note');
	await editor.press('Control+Enter');
	await page.locator('.drawing-canvas').dblclick({ position: { x: 430, y: 315 } });
	await editor.fill('My revision');
	await expect(page.locator('.saved-indicator')).toHaveText('Draft saved');

	const other = await context.newPage();
	await openBoard(other);
	await expect(other.locator('.drawing-canvas')).toBeVisible();
	await other.evaluate(async () => { await navigator.locks.query(); });
	await expect(other.getByLabel('Whiteboard text')).toHaveCount(0);
	await other.evaluate((key) => {
		const saved = JSON.parse(localStorage.getItem(key)!);
		saved.elements[0].text = 'Other revision';
		localStorage.setItem(key, JSON.stringify(saved));
	}, storageKey);
	await expect(page.locator('.drawing-canvas').getByText('Other revision')).toHaveCount(1);
	await expect(editor).toHaveValue('My revision');
	await editor.press('Control+Enter');
	expect((await board(page)).map((item: { text: string }) => item.text)).toEqual(['Other revision', 'My revision']);
});

test('canvas shortcuts do not paint a focus ring after pointer input', async ({ page }) => {
	await openBoard(page);
	const canvas = page.locator('.drawing-canvas');
	const surface = page.locator('.canvas-surface');
	await canvas.click();
	await page.keyboard.press('2');
	await expect(canvas).toBeFocused();
	await expect(canvas).toHaveCSS('outline-style', 'none');
	await expect(surface).toHaveCSS('box-shadow', 'none');
	await page.getByRole('button', { name: 'Open main menu' }).click();
	await expect(surface).toHaveCSS('box-shadow', 'none');
	await page.keyboard.press('Shift+Tab');
	await expect(canvas).toBeFocused();
	await expect(surface).not.toHaveCSS('box-shadow', 'none');
	await canvas.click();
	await expect(surface).toHaveCSS('box-shadow', 'none');
});

test('a wide board switches to compact tools when its panel gets short', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await openBoard(page);
	const board = page.locator('.whiteboard-page');
	const toolbar = page.getByRole('toolbar', { name: 'Drawing tools' });
	const lock = toolbar.getByRole('button', { name: 'Lock active tool' });
	await expect(lock).toBeVisible();
	await board.evaluate(el => { el.style.height = '460px'; });
	await expect(lock).toBeHidden();
	await expect(toolbar).toHaveCSS('bottom', '76px');
	await page.keyboard.press('Alt+z');
	await expect(toolbar).toHaveCSS('bottom', '17px');
	await board.evaluate(el => { el.style.height = '650px'; });
	await expect(lock).toBeVisible();
});
