<script lang="ts">
	import { page } from '$app/stores';
	import { onMount } from 'svelte';
	import AppDialog from '$lib/components/AppDialog.svelte';
	import { startCloudSync, stopCloudSync } from '$lib/cloudSync';
	import { isDesktopRuntime } from '$lib/firebaseSettings';
	import favicon from '$lib/assets/favicon.svg';
	import { themePlugins } from '$lib/themes';
	import backgroundImage, { backgroundAreaForPath } from '$lib/stores/backgroundImage';
	import '../app.css';

	let { children, data } = $props();

	// Theme packs are read server-side; keep the client store in sync so the
	// editor and the theme pickers can offer them.
	$effect(() => {
		themePlugins.set(data.themes ?? []);
	});

	// Background image only on the areas the user enabled (home / problem pages).
	const backgroundArea = $derived(backgroundAreaForPath($page.url.pathname));
	const showBackground = $derived(
		!!$backgroundImage.image && backgroundArea !== null && $backgroundImage.showOn[backgroundArea]
	);
	// Lets opaque page wrappers (the problem workspace) turn transparent while it shows.
	$effect(() => {
		if (showBackground) document.documentElement.dataset.bgImage = '';
		else delete document.documentElement.dataset.bgImage;
	});

	let zoom = 1;

	function isMacOS(): boolean {
		return /Mac|iPhone|iPad|iPod/.test(navigator.platform);
	}

	async function handleZoomShortcut(event: KeyboardEvent): Promise<void> {
		if (!event.metaKey || event.ctrlKey || event.altKey) return;

		const zoomIn = event.key === '+' || event.key === '=' || event.code === 'Equal';
		const zoomOut = event.key === '-' || event.code === 'Minus';
		const resetZoom = event.key === '0' || event.code === 'Digit0';
		if (!zoomIn && !zoomOut && !resetZoom) return;

		event.preventDefault();
		event.stopPropagation();

		if (resetZoom) {
			zoom = 1;
		} else if (zoomIn) {
			zoom = Math.min(10, zoom + 0.2);
		} else {
			zoom = Math.max(0.2, zoom - 0.2);
		}

		const { getCurrentWebview } = await import('@tauri-apps/api/webview');
		await getCurrentWebview().setZoom(zoom);
	}

	// F11 toggles fullscreen in the desktop app (#261). macOS has its own
	// native fullscreen (green button, Ctrl+Cmd+F); browsers already handle F11.
	async function handleFullscreenShortcut(event: KeyboardEvent): Promise<void> {
		if (event.key !== 'F11' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
		event.preventDefault();
		const { getCurrentWindow } = await import('@tauri-apps/api/window');
		const appWindow = getCurrentWindow();
		await appWindow.setFullscreen(!(await appWindow.isFullscreen()));
	}

	onMount(() => {
		if (!isDesktopRuntime() || isMacOS()) return;
		window.addEventListener('keydown', handleFullscreenShortcut);
		return () => window.removeEventListener('keydown', handleFullscreenShortcut);
	});

	onMount(() => {
		if (location.pathname === '/duel' || location.pathname.startsWith('/duel/')) return;
		void startCloudSync();
		return stopCloudSync;
	});

	onMount(() => {
		if (!isDesktopRuntime() || !isMacOS()) return;

		// Tauri disables its native mousewheel zoom polyfill on macOS. Keep the
		// keyboard shortcut available without affecting Whiteboard's canvas zoom.
		window.addEventListener('keydown', handleZoomShortcut, true);
		return () => window.removeEventListener('keydown', handleZoomShortcut, true);
	});
</script>

<svelte:head>
	<title>Offline Code Judge for LeetCode-style problems - Cojudge</title>
	<link rel="icon" href={favicon} />
</svelte:head>

<!-- Theme-pack palettes (validated colours only), available before first paint. -->
{#if data.themesCss}
	{@html `<style data-cojudge-themes>${data.themesCss}</style>`}
{/if}

<!-- Shown only on macOS desktop (overlay title bar): drag area behind the traffic lights. -->
<div class="titlebar-drag" data-tauri-drag-region aria-hidden="true"></div>

{@render children?.()}
<AppDialog />

<!-- User background image: painted behind the app (negative z-index), so it shows in
     empty areas while cards, tables and the editor keep their solid backgrounds. -->
{#if showBackground}
	<div
		class="app-background-image"
		aria-hidden="true"
		style:background-image={`url("${$backgroundImage.image}")`}
		style:opacity={$backgroundImage.opacity}
	></div>
{/if}

<style>
	.app-background-image {
		position: fixed;
		inset: 0;
		z-index: -1;
		pointer-events: none;
		background-position: center;
		background-size: cover;
		background-repeat: no-repeat;
	}
	/* The problem page paints its gaps with a solid .workspace; let the image show there. */
	:global(html[data-bg-image] .workspace) {
		background-color: transparent;
	}
</style>
