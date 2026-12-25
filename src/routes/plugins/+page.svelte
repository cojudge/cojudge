<script lang="ts">
	import { onMount, onDestroy, tick } from 'svelte';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import { showConfirm } from '$lib/dialogs';
	import Tooltip from '$lib/components/Tooltip.svelte';
	import userSettingsStorage from '$lib/stores/userSettingsStorage';
	import { selectTheme, themePlugins } from '$lib/themes';
	import { get } from 'svelte/store';

	type Installed = {
		id: string;
		name: string;
		version: string;
		description: string;
		source: string;
		enabled: boolean;
		kind?: 'problems' | 'runtime' | 'theme';
		installedAt?: number;
		/** icon.png bundled in the installed plugin (shown offline). */
		hasIcon?: boolean;
		/** A built-in problem set shown as a fake installed item: toggle-only,
		 *  no Upgrade/Uninstall (see builtinRows). */
		builtin?: boolean;
		problems?: number;
	};
	/** A problem set that ships with Cojudge (Blind 75, NeetCode 150, ...):
	 *  no install/uninstall, just an on/off tab toggle. */
	type BuiltinCourse = {
		id: string;
		title: string;
		description: string;
		problems: number;
		enabled: boolean;
	};
	type CatalogEntry = {
		id: string;
		name: string;
		description: string;
		source: string;
		version: string;
		problems?: number;
		kind?: "problems" | "runtime" | "theme";
		/** Card image URL from the catalog; installed plugins borrow it by id. */
		thumbnail?: string;
	};
	/** Background install job from GET /api/plugins (`install` field). */
	type InstallJob = {
		id: string;
		action: 'install' | 'upgrade';
		source: string;
		targetId?: string;
		label: string;
		status: 'running' | 'succeeded' | 'failed' | 'cancelled';
		progress: {
			phase: string;
			dependency?: string;
			id?: string;
			received?: number;
			total?: number;
			fraction?: number;
			current?: number;
			section?: string;
		};
		startedAt: number;
		finishedAt?: number;
		error?: string;
		plugin?: { id: string; name: string; version: string };
	};

	// From the URL on the first render (also server-side), so a link to Explore never flashes the Installed tab.
	let tab = $state<'installed' | 'explore'>(page.url.searchParams.get('tab') === 'explore' ? 'explore' : 'installed');
	let installed = $state<Installed[]>([]);
	let builtinCourses = $state<BuiltinCourse[]>([]);
	/** Visible problem sets (core + enabled packs); 1 blocks hiding the last one. */
	let visibleCourseCount = $state(2);
	let catalog = $state<CatalogEntry[]>([]);
	let catalogError = $state('');
	let catalogLoaded = $state(false);
	let pluginsDir = $state('');
	let busy = $state<string | null>(null);
	// Result of an action (install, uninstall, toggle...): a toast in the
	// bottom-right corner that dismisses itself.
	let notice = $state('');
	let noticeIsError = $state(false);
	let noticeTimer: ReturnType<typeof setTimeout> | null = null;

	function showNotice(text: string, isError = false) {
		notice = text;
		noticeIsError = isError;
		if (noticeTimer) clearTimeout(noticeTimer);
		noticeTimer = setTimeout(() => (notice = ''), isError ? 8000 : 4000);
	}

	function dismissNotice() {
		if (noticeTimer) clearTimeout(noticeTimer);
		noticeTimer = null;
		notice = '';
	}

	// Search, type filter and pagination (same controls on both tabs).
	// Page size follows the window height so a page fits without scrolling.
	let pageSize = $state(8);
	let query = $state('');
	let kindFilter = $state<'all' | 'problems' | 'runtime' | 'theme'>('all');
	// Installed: by install time. Explore: the catalog lists entries in the
	// order they were added, so its position stands in for "added" time.
	let sortOrder = $state<'latest' | 'oldest'>('latest');
	let pageIndex = $state(0);
	const KIND_LABELS = { problems: 'Problem pack', runtime: 'Runtime', theme: 'Theme' } as const;

	function matches(p: { id: string; name: string; description: string; source: string; kind?: string }): boolean {
		if (kindFilter !== 'all' && (p.kind ?? 'problems') !== kindFilter) return false;
		const q = query.trim().toLowerCase();
		if (!q) return true;
		return [p.name, p.id, p.description, p.source].some((v) => (v ?? '').toLowerCase().includes(q));
	}
	let customSource = $state('');
	let installJob = $state<InstallJob | null>(null);
	let cancelling = $state(false);
	/** Theme id in use, so a theme pack can show "In use". */
	let activeTheme = $state(get(userSettingsStorage).theme);
	/** Height of the pinned pager + install bar; the notice sits above them. */
	let bottomHeight = $state(0);

	const runningJob = $derived(installJob?.status === 'running' ? installJob : null);
	const isBusy = $derived(busy !== null || runningJob !== null);

	/** https://github.com/owner/repo for GitHub sources; null for local paths. */
	function githubUrl(source: string): string | null {
		const m = /^(?:https?:\/\/)?(?:github\.com\/)?([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?(?:@.*)?$/.exec(source.trim());
		if (!m || source.startsWith('/') || source.startsWith('.')) return null;
		return `https://github.com/${m[1]}/${m[2]}`;
	}

	/** GitHub release page of the catalog version: offline .cojudge files (runtimes: one per platform). */
	function offlineUrl(e: CatalogEntry): string | null {
		const base = githubUrl(e.source);
		return base && e.version ? `${base}/releases/tag/v${encodeURIComponent(e.version)}` : null;
	}

	const UPLOAD_CHUNK = 384 * 1024; // under adapter-node's 512 KB body limit
	let fileInput = $state<HTMLInputElement | null>(null);
	let uploadName = $state('');
	let uploadPct = $state<number | null>(null);

	/**
	 * Send picked .cojudge/.zip/.tar.gz files to the server in chunks, then install
	 * the main one in the background. Extra files ride along as its required
	 * bundles (e.g. the Java grader next to a C++ runtime), so nothing is
	 * fetched. The grader is never the main file when something else is picked.
	 */
	async function installFromFiles(picked: File[]) {
		const files = [...picked].sort((a, b) => Number(a.name.startsWith('runtime-java-')) - Number(b.name.startsWith('runtime-java-')));
		const totalBytes = files.reduce((n, f) => n + f.size, 0) || 1;
		busy = `file:${files[0].name}`;
		uploadName = files.length > 1 ? `${files[0].name} (+${files.length - 1} more)` : files[0].name;
		uploadPct = 0;
		dismissNotice();
		let upload = '';
		try {
			const post = async (query: string, body?: Blob) => {
				// Explicit type: a typeless Blob body arrives empty in SvelteKit.
				const res = await fetch(`/api/plugins/upload?${query}`, {
					method: 'POST',
					headers: body ? { 'Content-Type': 'application/octet-stream' } : undefined,
					body
				});
				const data = await res.json().catch(() => ({}));
				if (res.status === 409 && data.job) return { adopt: data.job };
				if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
				return data;
			};
			let sent = 0;
			for (const [i, file] of files.entries()) {
				const name = encodeURIComponent(file.name);
				if (i === 0) ({ upload } = await post(`name=${name}`));
				else await post(`upload=${upload}&name=${name}`);
				for (let off = 0; off < file.size; off += UPLOAD_CHUNK) {
					const chunk = file.slice(off, off + UPLOAD_CHUNK);
					await post(`upload=${upload}&name=${name}&offset=${off}`, chunk);
					sent += chunk.size;
					uploadPct = sent / totalBytes;
				}
			}
			const data = await post(`upload=${upload}&done=1`);
			installJob = data.adopt ?? data.job;
			upload = '';
			startPolling(installJob!.id);
		} catch (error) {
			if (upload) void fetch(`/api/plugins/upload?upload=${upload}`, { method: 'DELETE' });
			showNotice(error instanceof Error ? error.message : String(error), true);
		} finally {
			busy = null;
			uploadPct = null;
			if (fileInput) fileInput.value = '';
		}
	}

	const installedById = $derived(new Map(installed.map((p) => [p.id, p])));
	const catalogById = $derived(new Map(catalog.map((e) => [e.id, e])));
	/** Tile icons shipped with Cojudge for its built-in problem sets
	 *  (static/builtin/, served offline like an installed plugin's icon.png). */
	const BUILTIN_ICONS: Record<string, string> = {
		blind75: '/builtin/blind75.png',
		nc150: '/builtin/nc150.png'
	};
	/** Thumbnail for a card: catalog entries carry one, installed plugins reuse it by id. */
	function thumbnailOf(id: string, own?: string): string | undefined {
		const mine = installedById.get(id);
		if (mine?.hasIcon) return `/api/plugins/icon/${encodeURIComponent(id)}?v=${mine.installedAt ?? 0}`;
		if (BUILTIN_ICONS[id]) return BUILTIN_ICONS[id];
		return own ?? catalogById.get(id)?.thumbnail;
	}

	/** Built-in problem sets as fake installed items: same card, same
	 *  search/filter/pagination, but toggle-only (no Upgrade/Uninstall). */
	const builtinRows = $derived<Installed[]>(
		builtinCourses.map((c) => ({
			id: c.id,
			name: c.title,
			version: '',
			description: c.problems > 0 ? `Ships with Cojudge · ${c.problems} problems` : 'Ships with Cojudge',
			source: '',
			enabled: c.enabled,
			kind: 'problems',
			installedAt: 0,
			builtin: true,
			problems: c.problems
		}))
	);
	/** Installed list incl. built-ins, oldest first. Built-ins carry
	 *  installedAt 0 (they ship with Cojudge, before any pack), so Latest
	 *  puts them on the last page and Oldest on the first — they sort like
	 *  the oldest installs instead of repeating in a section on every page. */
	const sortedAll = $derived(
		[...builtinRows, ...installed]
			.map((p, i) => ({ p, i }))
			.sort((a, b) => (a.p.installedAt ?? 0) - (b.p.installedAt ?? 0) || a.i - b.i)
			.map((x) => x.p)
	);
	const ordered = $derived<(Installed | CatalogEntry)[]>(
		(() => {
			if (tab !== 'installed') {
				return sortOrder === 'latest' ? [...catalog].reverse() : catalog;
			}
			return sortOrder === 'latest' ? [...sortedAll].reverse() : sortedAll;
		})()
	);
	const filtered = $derived(ordered.filter(matches));
	const pageCount = $derived(Math.max(1, Math.ceil(filtered.length / pageSize)));
	const currentPage = $derived(Math.min(pageIndex, pageCount - 1));
	const pageItems = $derived(filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize));
	const visibleInstalled = $derived(tab === 'installed' ? (pageItems as Installed[]) : []);
	const visibleCatalog = $derived(tab === 'explore' ? (pageItems as CatalogEntry[]) : []);
	const isLastVisibleCourse = $derived(visibleCourseCount <= 1);

	function goToPage(i: number) {
		anchorId = '';
		pageIndex = Math.max(0, Math.min(pageCount - 1, i));
	}

	/** ← / → change page, unless typing in a field or using a modifier. */
	function onKeydown(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
		const el = e.target as HTMLElement | null;
		if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
		if (filtered.length === 0) return;
		const next = currentPage + (e.key === 'ArrowLeft' ? -1 : 1);
		if (next < 0 || next >= pageCount) return;
		e.preventDefault();
		goToPage(next);
	}

	/**
	 * The list area fills the height left between the filters and the pager
	 * (the page is exactly one window tall), so its clientHeight is the room
	 * for cards. Page size = that room / the tallest card on screen, so every
	 * page fits. Only re-fit on resize, tab or filter changes, never when
	 * paging: a page size that depended on the current page's cards would
	 * jump between pages and send Next back to page 1.
	 */
	let listArea = $state<HTMLElement | null>(null);

	function fitPageSize() {
		const area = listArea;
		const list = area?.querySelector<HTMLElement>('.cards');
		if (!area || !list) return;
		const cards = [...list.querySelectorAll<HTMLElement>(':scope > .card')];
		if (cards.length === 0) return;
		const gap = parseFloat(getComputedStyle(list).rowGap) || 12;
		// Leave out an install's progress block: it is temporary, and counting
		// it would shrink the page, push that card off it, grow the page back
		// and so on (the card flickers on and off while downloading).
		const height = (c: HTMLElement) => {
			const prog = c.querySelector<HTMLElement>('.card-progress');
			return c.offsetHeight - (prog ? prog.offsetHeight + (parseFloat(getComputedStyle(prog).marginTop) || 0) : 0);
		};
		const cardH = Math.max(...cards.map(height)) + gap;
		setPageSize(Math.max(1, Math.floor((area.clientHeight + gap) / cardH)));
	}

	function setPageSize(next: number) {
		if (next === pageSize) return;
		const first = currentPage * pageSize;
		pageSize = next;
		// Keep a highlighted card on screen, else the page's first card.
		const anchor = anchorId ? filtered.findIndex((e) => e.id === anchorId) : -1;
		pageIndex = Math.floor((anchor >= 0 ? anchor : first) / next);
	}

	// Re-fit when the list area changes size (window resize, tab switch).
	$effect(() => {
		const area = listArea;
		if (!area) return;
		let last = -1;
		const ro = new ResizeObserver(() => {
			if (area.clientHeight === last) return;
			last = area.clientHeight;
			fitPageSize();
		});
		ro.observe(area);
		return () => ro.disconnect();
	});

	// ...and when what is listed changes (catalog load, filters), but not
	// on page changes.
	$effect(() => {
		void tab;
		void catalogLoaded;
		// Ids, not the array: install polling replaces it every 500 ms.
		void installedKey;
		void query;
		void kindFilter;
		tick().then(fitPageSize);
	});

	const installedKey = $derived([...installed, ...builtinCourses].map((p) => p.id).join('\n'));

	function setTab(next: 'installed' | 'explore') {
		if (tab !== next) pageIndex = 0;
		tab = next;
	}

	async function load(withCatalog = false) {
		const res = await fetch(`/api/plugins${withCatalog ? '?catalog=1' : ''}`);
		const data = await res.json();
		installed = data.installed ?? [];
		builtinCourses = data.builtinCourses ?? [];
		visibleCourseCount = data.visibleCourseCount ?? visibleCourseCount;
		pluginsDir = data.pluginsDir ?? '';
		installJob = data.install ?? null;
		if (withCatalog) {
			catalog = data.catalog ?? [];
			catalogError = data.catalogError ?? '';
			catalogLoaded = true;
		}
		// A job left running by an earlier visit (or another tab) resumes here.
		if (installJob?.status === 'running') startPolling(installJob.id);
	}

	/**
	 * Catalog only, off the critical path: the Installed tab borrows catalog
	 * thumbnails by id, so it loads in the background without delaying the
	 * list. Offline simply means no thumbnails.
	 */
	async function loadCatalog() {
		if (catalogLoaded) return;
		try {
			const res = await fetch('/api/plugins?catalog=1');
			const data = await res.json();
			catalog = data.catalog ?? [];
			catalogError = data.catalogError ?? '';
		} catch (error) {
			catalogError = error instanceof Error ? error.message : 'Could not load the plugin catalog';
		} finally {
			catalogLoaded = true;
		}
	}

	async function act(action: string, payload: { id?: string; source?: string }, label: string) {
		busy = payload.id ?? payload.source ?? action;
		dismissNotice();
		try {
			const res = await fetch('/api/plugins', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, ...payload })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			showNotice(label);
			await load(catalogLoaded);
			await invalidateAll();
		} catch (error) {
			showNotice(error instanceof Error ? error.message : String(error), true);
		} finally {
			busy = null;
		}
	}

	// --- Background installs: start, poll progress, cancel -------------------
	// Installs/upgrades run as server-side jobs (202 + {job}); the POST no
	// longer blocks until the download finishes. We poll GET /api/plugins
	// for the job's progress until it settles, then refresh the lists.

	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let pollJobId: string | null = null;

	function stopPolling() {
		if (pollTimer) clearInterval(pollTimer);
		pollTimer = null;
		pollJobId = null;
	}

	function startPolling(jobId: string) {
		if (pollJobId === jobId && pollTimer) return;
		stopPolling();
		pollJobId = jobId;
		pollTimer = setInterval(() => void pollOnce(), 500);
		void pollOnce();
	}

	async function pollOnce() {
		const jobId = pollJobId;
		if (!jobId) return;
		try {
			const res = await fetch(`/api/plugins${catalogLoaded ? '?catalog=1' : ''}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = await res.json();
			const job = (data.install ?? null) as InstallJob | null;
			if (!job || job.id !== jobId) {
				finishPolling('interrupted', null);
				return;
			}
			installed = data.installed ?? installed;
			builtinCourses = data.builtinCourses ?? builtinCourses;
			visibleCourseCount = data.visibleCourseCount ?? visibleCourseCount;
			pluginsDir = data.pluginsDir ?? pluginsDir;
			installJob = job;
			if (job.status !== 'running') finishPolling(job.status, job);
		} catch {
			// Transient failure (e.g. server busy): keep polling.
		}
	}

	function finishPolling(status: InstallJob['status'] | 'interrupted', job: InstallJob | null) {
		stopPolling();
		cancelling = false;
		busy = null;
		if (status === 'succeeded' && job) {
			showNotice(`${job.action === 'upgrade' ? 'Upgraded' : 'Installed'} ${job.plugin?.name ?? job.label}`);
		} else if (status === 'failed' && job) {
			showNotice(job.error ?? 'Install failed', true);
		} else if (status === 'cancelled') {
			showNotice('Install cancelled');
		} else if (status === 'interrupted') {
			showNotice('Install interrupted — the server restarted. Check the list below.', true);
			installJob = null;
		}
		void load(catalogLoaded);
		if (status === 'succeeded') void invalidateAll();
	}

	async function startInstall(action: 'install' | 'upgrade', payload: { source?: string; id?: string }) {
		busy = payload.id ?? payload.source ?? action;
		dismissNotice();
		try {
			const res = await fetch('/api/plugins', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, ...payload })
			});
			const data = await res.json();
			if (res.status === 409 && data.job) {
				// Another tab/session is already installing: adopt its job.
				installJob = data.job;
				busy = null;
				startPolling(data.job.id);
				return;
			}
			if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
			installJob = data.job;
			busy = null;
			startPolling(data.job.id);
		} catch (error) {
			showNotice(error instanceof Error ? error.message : String(error), true);
			busy = null;
		}
	}

	async function cancelInstall() {
		if (!runningJob || cancelling) return;
		cancelling = true;
		try {
			await fetch('/api/plugins', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'cancelInstall', id: runningJob.id })
			});
			// The next poll observes the cancelled status and settles the UI.
		} catch {
			cancelling = false;
			showNotice('Could not reach the server to cancel the install', true);
		}
	}

	/** owner/repo regardless of URL form, .git suffix or @ref. */
	function normalizeSource(s: string): string {
		return s
			.trim()
			.toLowerCase()
			.replace(/^https?:\/\//, '')
			.replace(/^github\.com\//, '')
			.replace(/\.git$/, '')
			.replace(/\/$/, '')
			.split('@')[0];
	}

	function isInstallingSource(source: string): boolean {
		return runningJob !== null && normalizeSource(runningJob.source) === normalizeSource(source);
	}

	/** True when the running job's own card is on screen (so it shows progress + Cancel inline). */
	const jobHasCard = $derived.by(() => {
		if (!runningJob) return false;
		if (tab === 'installed') return !!runningJob.targetId && installedById.has(runningJob.targetId);
		return catalog.some((e) => !installedById.has(e.id) && isInstallingSource(e.source));
	});

	function jobTitle(job: InstallJob): string {
		if (job.targetId) return installedById.get(job.targetId)?.name ?? job.label;
		return catalog.find((e) => normalizeSource(e.source) === normalizeSource(job.source))?.name ?? job.label;
	}

	function fmtBytes(n: number): string {
		if (n < 1024) return `${n} B`;
		if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
		return `${(n / (1024 * 1024)).toFixed(1)} MB`;
	}

	function progressLabel(job: InstallJob): string {
		const p = job.progress;
		const label = phaseLabel(p);
		return p.dependency && p.phase !== 'done' ? `Also installing ${p.dependency}: ${label}` : label;
	}

	function phaseLabel(p: InstallJob['progress']): string {
		switch (p.phase) {
			case 'resolve':
				return 'Looking up latest release…';
			case 'download': {
				const pct = p.fraction != null ? ` (${Math.round(p.fraction * 100)}%)` : '';
				if (p.total) return `Downloading… ${fmtBytes(p.received ?? 0)} of ${fmtBytes(p.total)}${pct}`;
				return p.received ? `Downloading… ${fmtBytes(p.received)}` : 'Downloading…';
			}
			case 'verify':
				return 'Checking bundled runtime…';
			case 'extract':
				return p.current ? `Unpacking archive… ${p.current.toLocaleString()} files` : 'Unpacking archive…';
			case 'stage': {
				const what = p.section === 'courses' ? 'courses' : 'problems';
				const count = p.total ? ` ${p.current ?? 0} of ${p.total}` : '';
				return `Installing ${what}…${count}`;
			}
			case 'installing':
				return 'Finishing…';
			case 'prepare':
				return 'Building C++ standard library (one-time, can take a few minutes)…';
			case 'requires':
				return `Installing ${p.id ?? 'required plugin'}…`;
			case 'done':
				return 'Done';
			default:
				return 'Working…';
		}
	}

	function elapsedLabel(job: InstallJob): string {
		const secs = Math.max(0, Math.round((Date.now() - job.startedAt) / 1000));
		return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
	}

	onDestroy(() => {
		stopPolling();
		if (noticeTimer) clearTimeout(noticeTimer);
	});

	function openExplore() {
		setTab('explore');
		if (!catalogLoaded) void load(true);
	}

	/** `?highlight=<id>`: scroll to that card and flash it once (links from the editor). */
	let highlightId = $state('');
	let flashId = $state('');
	/** Card page re-fits must keep on screen (cleared when the user pages or filters). */
	let anchorId = '';

	async function flashCard(id: string) {
		await tick();
		const el = document.querySelector(`[data-plugin-id="${CSS.escape(id)}"]`);
		if (!el) return;
		el.scrollIntoView({ behavior: 'smooth', block: 'center' });
		flashId = id;
		setTimeout(() => {
			if (flashId === id) flashId = '';
		}, 1600);
	}

	$effect(() => {
		if (highlightId && catalogLoaded && tab === 'explore') {
			const id = highlightId;
			highlightId = '';
			// Show the card even if a search or later page would hide it.
			query = '';
			kindFilter = 'all';
			const idx = filtered.findIndex((e) => e.id === id);
			pageIndex = idx >= 0 ? Math.floor(idx / pageSize) : 0;
			anchorId = id;
			// Fit the page size first (it may move the card to another page).
			void tick().then(() => {
				fitPageSize();
				return flashCard(id);
			});
		}
	});

	/**
	 * Center the ? on the heading's capital letters. Flexbox centers it on
	 * the line box, and where the letters sit in that box depends on the
	 * font (SF on macOS vs others), so measure the font once it has loaded.
	 */
	let helpEl = $state<HTMLElement | null>(null);
	let revealing = $state(false);
	let revealError = $state('');

	/** Same as Manage problems' "Open folder": the OS file manager at the plugins folder. */
	async function revealPluginsDir() {
		revealing = true;
		revealError = '';
		try {
			// Linux opens the parent of the given path, so point inside the folder.
			const res = await fetch('/api/reveal-file', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ filePath: `${pluginsDir.replace(/[\\/]+$/, '')}/.` })
			});
			if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
		} catch {
			revealError = 'Could not open the folder automatically; open the path above manually.';
		} finally {
			revealing = false;
		}
	}
	async function alignHelp() {
		await document.fonts?.ready;
		const help = helpEl;
		const h1 = help?.parentElement;
		const text = h1?.firstChild;
		if (!help || !h1 || !text || text.nodeType !== Node.TEXT_NODE) return;
		const ctx = document.createElement('canvas').getContext('2d');
		if (!ctx) return;
		const cs = getComputedStyle(h1);
		ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
		const word = ctx.measureText('Plugins');
		const capH = ctx.measureText('H').actualBoundingBoxAscent;
		const range = document.createRange();
		range.selectNodeContents(text);
		const box = range.getBoundingClientRect();
		const contentH = word.fontBoundingBoxAscent + word.fontBoundingBoxDescent;
		const baseline = box.top + (box.height - contentH) / 2 + word.fontBoundingBoxAscent;
		help.style.transform = '';
		const r = help.getBoundingClientRect();
		const shift = baseline - capH / 2 - (r.top + r.bottom) / 2;
		if (Number.isFinite(shift)) help.style.transform = `translateY(${shift.toFixed(1)}px)`;
	}

	onMount(() => {
		void alignHelp();
		void load();
		if (tab === 'installed') void loadCatalog();
		const params = new URLSearchParams(location.search);
		highlightId = params.get('highlight') ?? '';
		if (tab === 'explore') openExplore();
		// "In use" on theme packs. Store subscriptions are explicit here: this
		// component is in runes mode, where `$store` is not available.
		return userSettingsStorage.subscribe((settings) => {
			activeTheme = settings.theme;
		});
	});
</script>

<svelte:window onkeydown={onKeydown} />

<svelte:head>
	<title>Plugins · Cojudge</title>
</svelte:head>

{#snippet kindTag(kind: string | undefined)}
	{@const k = kind === 'runtime' || kind === 'theme' ? kind : 'problems'}
	<button
		type="button"
		class="tag tag-{k}"
		title="Show only {KIND_LABELS[k].toLowerCase()}"
		onclick={() => { kindFilter = k; goToPage(0); }}
	>{KIND_LABELS[k]}</button>
{/snippet}

{#snippet progressBar(job: InstallJob)}
	<div
		class="progress"
		role="progressbar"
		aria-label={progressLabel(job)}
		aria-valuemin="0"
		aria-valuemax="100"
		aria-valuenow={job.progress.fraction != null ? Math.round(job.progress.fraction * 100) : undefined}
	>
		<div
			class="fill"
			class:indeterminate={job.progress.fraction == null}
			style={job.progress.fraction != null ? `width: ${Math.round(job.progress.fraction * 100)}%` : undefined}
		></div>
	</div>
{/snippet}

{#snippet cardProgress(job: InstallJob)}
	<div class="card-progress">
		<span class="progress-text" aria-live="polite">{progressLabel(job)} · {elapsedLabel(job)}</span>
		{@render progressBar(job)}
	</div>
{/snippet}

{#snippet pager()}
	<nav class="pager" aria-label="Pages">
		<Tooltip text="←" pos="top">
			<button disabled={currentPage === 0} onclick={() => goToPage(currentPage - 1)} aria-keyshortcuts="ArrowLeft">‹ Prev</button>
		</Tooltip>
		<span>Page {currentPage + 1} of {pageCount} · {filtered.length} plugin{filtered.length === 1 ? '' : 's'}</span>
		<Tooltip text="→" pos="top">
			<button disabled={currentPage >= pageCount - 1} onclick={() => goToPage(currentPage + 1)} aria-keyshortcuts="ArrowRight">Next ›</button>
		</Tooltip>
	</nav>
{/snippet}

{#snippet cancelButton()}
	<button class="danger" disabled={cancelling} onclick={cancelInstall}>
		{cancelling ? 'Cancelling…' : 'Cancel'}
	</button>
{/snippet}

<main class="plugins-page" style="--bottom-h: {bottomHeight}px">
	<header>
		<a class="back" href="/">← Problems</a>
		<h1>
			Plugins
			<span class="help" bind:this={helpEl} tabindex="0" role="button" aria-label="About plugins" aria-describedby="plugins-help">
				?
				<span class="help-tip" id="plugins-help" role="tooltip">
					Problem packs add problems and courses; runtimes run code on your computer without Docker; themes restyle the app and the code editor. Installed plugins work offline. The built-in problem sets (Blind 75, NeetCode 150) appear in the Installed list too, marked Built-in — they can be shown or hidden here, but not upgraded or uninstalled.
					{#if pluginsDir}
						<span class="dir">Folder: <code>{pluginsDir}</code></span>
						<button class="open-dir" type="button" onclick={revealPluginsDir} disabled={revealing}>{revealing ? 'Opening…' : 'Open folder'}</button>
						{#if revealError}<span class="dir error">{revealError}</span>{/if}
					{/if}
				</span>
			</span>
		</h1>
	</header>

	<div class="tabs" role="tablist">
		<button role="tab" aria-selected={tab === 'installed'} class:active={tab === 'installed'} onclick={() => setTab('installed')}>
			Installed ({installed.length + builtinCourses.length})
		</button>
		<button role="tab" aria-selected={tab === 'explore'} class:active={tab === 'explore'} onclick={openExplore}>
			Explore
		</button>
	</div>

	{#if (tab === 'installed' && installed.length > 0) || (tab === 'explore' && catalog.length > 0)}
		<div class="filters">
			<input
				class="search"
				type="search"
				placeholder="Search plugins"
				aria-label="Search plugins"
				bind:value={query}
				oninput={() => goToPage(0)}
			/>
			<label class="kind">
				Sort by
				<select bind:value={sortOrder} onchange={() => goToPage(0)} aria-label="Sort plugins">
					<option value="latest">Latest</option>
					<option value="oldest">Oldest</option>
				</select>
			</label>
			<label class="kind">
				Show
				<select bind:value={kindFilter} onchange={() => goToPage(0)}>
					<option value="all">All</option>
					<option value="problems">Problem packs</option>
					<option value="runtime">Runtimes</option>
					<option value="theme">Themes</option>
				</select>
			</label>
		</div>
	{/if}

	{#if runningJob && !jobHasCard}
		<div class="install-banner">
			<div class="install-text">
				<strong>
					{runningJob.action === 'upgrade' ? 'Upgrading' : 'Installing'}
					{jobTitle(runningJob)}
				</strong>
				<span aria-live="polite">{progressLabel(runningJob)} · {elapsedLabel(runningJob)}</span>
				{@render progressBar(runningJob)}
			</div>
			<button class="danger" disabled={cancelling} onclick={cancelInstall}>
				{cancelling ? 'Cancelling…' : 'Cancel install'}
			</button>
		</div>
	{/if}

	{#if tab === 'installed'}
		<div class="list-area" bind:this={listArea}>
		{#if installed.length === 0 && builtinCourses.length === 0}
			<p class="empty">No plugins installed yet. You can install problem packs, runtimes and themes from <button class="link" onclick={openExplore}>Explore</button>.</p>
		{/if}
		<ul class="cards">
			{#each visibleInstalled as p (p.id)}
				<li class="card" class:disabled={!p.enabled}>
					{#if thumbnailOf(p.id)}
						<img class="thumb" src={thumbnailOf(p.id)} alt="" width="56" height="56" loading="lazy" decoding="async" onerror={(ev) => ((ev.currentTarget as HTMLImageElement).style.display = 'none')} />
					{/if}
					<div class="meta">
						<h2>{p.name} {#if p.version}<span class="ver">v{p.version}</span>{/if}{@render kindTag(p.kind)}{#if p.builtin}<span class="tag tag-builtin">Built-in</span>{/if}</h2>
						<p>{p.description}</p>
						<p class="src"><code>{p.id}</code>{#if p.source}{' · '}{p.source}{/if}{#if p.kind === 'runtime'}{' · '}runs without Docker{/if}</p>
						{#if runningJob?.targetId === p.id}
							{@render cardProgress(runningJob)}
						{/if}
					</div>
					<div class="actions">
						{#if githubUrl(p.source)}
							<a class="gh" href={githubUrl(p.source)} target="_blank" rel="noopener noreferrer" title="View repository on GitHub" aria-label="View {p.name} on GitHub">
								<svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
							</a>
						{/if}
						<label
							class="toggle"
							title={p.builtin
								? p.enabled && isLastVisibleCourse
									? 'Keep at least one problem set enabled'
									: p.enabled ? 'Hide this problem set' : 'Show this problem set'
								: p.enabled ? 'Disable' : 'Enable'}
						>
							<input
								type="checkbox"
								checked={p.enabled}
								disabled={isBusy || (p.builtin && p.enabled && isLastVisibleCourse)}
								onchange={() => p.builtin
									? act(p.enabled ? 'disableCourse' : 'enableCourse', { id: p.id }, `${p.enabled ? 'Hidden' : 'Shown'} ${p.name}`)
									: act(p.enabled ? 'disable' : 'enable', { id: p.id }, `${p.enabled ? 'Disabled' : 'Enabled'} ${p.name}`)}
							/>
							{p.enabled ? 'Enabled' : 'Disabled'}
						</label>
						{#if p.kind === 'theme' && p.enabled}
							<button
								disabled={isBusy || activeTheme === p.id}
								title="Use this theme"
								onclick={() => selectTheme(p.id, get(themePlugins))}
							>
								{activeTheme === p.id ? 'In use' : 'Use theme'}
							</button>
						{/if}
						{#if runningJob?.targetId === p.id}
							{@render cancelButton()}
						{:else if !p.builtin && p.source && githubUrl(p.source)}
							<button disabled={isBusy} onclick={() => startInstall('upgrade', { id: p.id })}>Upgrade</button>
						{/if}
						{#if !p.builtin}
							<button
								class="danger"
								disabled={isBusy}
								onclick={async () => (await showConfirm(`Uninstall ${p.name}? Your progress is kept.`, { title: 'Uninstall plugin?', confirmLabel: 'Uninstall', tone: 'danger' })) && act('uninstall', { id: p.id }, `Uninstalled ${p.name}`)}
							>
								Uninstall
							</button>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
		{#if filtered.length === 0 && (query.trim() || kindFilter !== 'all')}
			<p class="empty">No plugins match. <button class="link" onclick={() => { query = ''; kindFilter = 'all'; pageIndex = 0; }}>Clear filters</button></p>
		{/if}
		</div>
	{:else}
		<div class="list-area" bind:this={listArea}>
		{#if !catalogLoaded}
			<p class="empty">Loading catalog…</p>
		{:else if catalogError}
			<p class="notice error">Catalog unavailable ({catalogError}). You can still install from GitHub, or with Install from .cojudge file below.</p>
		{/if}
		<ul class="cards">
			{#each visibleCatalog as e (e.id)}
				{@const mine = installedById.get(e.id)}
				<li class="card" class:flash={flashId === e.id} data-plugin-id={e.id}>
					{#if thumbnailOf(e.id, e.thumbnail)}
						<img class="thumb" src={thumbnailOf(e.id, e.thumbnail)} alt="" width="56" height="56" loading="lazy" decoding="async" onerror={(ev) => ((ev.currentTarget as HTMLImageElement).style.display = 'none')} />
					{/if}
					<div class="meta">
						<h2>{e.name} {#if e.version}<span class="ver">v{e.version}</span>{/if}{@render kindTag(e.kind)}</h2>
						<p>{e.description}</p>
						<p class="src">
							<code>{e.id}</code> · {e.source}{#if e.problems}{' · '}{e.problems} problems{/if}{#if e.kind === 'runtime'}{' · '}runs without Docker{/if}
							{#if offlineUrl(e)}
								{' · '}<a class="offline" href={offlineUrl(e)} target="_blank" rel="noopener noreferrer" title={e.kind === 'runtime' ? 'Download the .cojudge file for your platform, then use Install from .cojudge file on the offline computer' : 'Download the .cojudge file, then use Install from .cojudge file on the offline computer'}>Offline download ↗</a>
							{/if}
						</p>
						{#if runningJob && !mine && isInstallingSource(e.source)}
							{@render cardProgress(runningJob)}
						{/if}
					</div>
					<div class="actions">
						{#if githubUrl(e.source)}
							<a class="gh" href={githubUrl(e.source)} target="_blank" rel="noopener noreferrer" title="View repository on GitHub" aria-label="View {e.name} on GitHub">
								<svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
							</a>
						{/if}
						{#if mine}
							<span class="badge">Installed v{mine.version}{mine.enabled ? '' : ' (disabled)'}</span>
						{:else if isInstallingSource(e.source)}
							{@render cancelButton()}
						{:else}
							<button class="primary" disabled={isBusy} onclick={() => startInstall('install', { source: e.source })}>Install</button>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
		{#if filtered.length === 0 && (query.trim() || kindFilter !== 'all')}
			<p class="empty">No plugins match. <button class="link" onclick={() => { query = ''; kindFilter = 'all'; pageIndex = 0; }}>Clear filters</button></p>
		{/if}
		</div>
	{/if}

	<!-- Pinned bottom rows. The notice floats just above them, so showing one
	     never moves the pager or the install bar. -->
	<div class="bottom" bind:clientHeight={bottomHeight}>
		{#if filtered.length > 0}
			{@render pager()}
		{/if}
		{#if tab === 'explore'}
			<form
				class="custom"
				onsubmit={(ev) => {
					ev.preventDefault();
					const src = customSource.trim();
					if (src) void startInstall('install', { source: src });
				}}
			>
				<label for="custom-source">Install from GitHub</label>
				<input id="custom-source" placeholder="owner/repo" bind:value={customSource} disabled={isBusy} />
				<button class="primary" type="submit" disabled={isBusy || !customSource.trim()}>
					{isInstallingSource(customSource) ? 'Installing…' : 'Install'}
				</button>
				<input
					bind:this={fileInput}
					type="file"
					accept=".cojudge,.zip,.tar.gz,.tgz"
					multiple
					hidden
					onchange={(ev) => {
						const picked = Array.from((ev.currentTarget as HTMLInputElement).files ?? []);
						if (picked.length) void installFromFiles(picked);
					}}
				/>
				<button
					type="button"
					disabled={isBusy}
					title="Install a .cojudge file from a plugin's GitHub release, without internet. For a runtime, also pick the runtime-java file. Also accepts .zip / .tar.gz (e.g. GitHub's Source code zip)."
					aria-label={uploadPct !== null ? `Uploading ${uploadName}` : 'Install from .cojudge file'}
					onclick={() => fileInput?.click()}
				>
					{uploadPct !== null ? `Uploading… ${Math.round(uploadPct * 100)}%` : 'Install from .cojudge file…'}
				</button>
			</form>
		{/if}
	</div>

	<!-- Floats above the pinned bottom rows (measured), so a notice appearing
	     or being dismissed never shifts the layout. -->
	{#if notice}
		<div class="toast" class:error={noticeIsError} role={noticeIsError ? 'alert' : 'status'}>
			<span>{notice}</span>
			<button class="toast-close" aria-label="Dismiss" onclick={dismissNotice}>×</button>
		</div>
	{/if}

</main>

<style>
	/* Exactly one window tall: the list area takes the leftover height and
	   the pager stays pinned below it, so nothing scrolls or jumps. */
	.plugins-page {
		max-width: 860px;
		margin: 0 auto;
		padding: 1rem 1rem 0.75rem;
		color: var(--color-text);
		box-sizing: border-box;
		height: calc(100vh - var(--titlebar-height, 0px));
		height: calc(100dvh - var(--titlebar-height, 0px));
		display: flex;
		flex-direction: column;
		position: relative;
	}
	.list-area {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		/* A vertical list never scrolls sideways; wide card content wraps or
		   clips instead of stretching the row past the page. */
		overflow-x: hidden;
	}
	.back {
		color: var(--color-text-secondary);
		text-decoration: none;
		font-size: 0.9rem;
	}
	h1 {
		margin: 0.25rem 0 0.75rem;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.help {
		position: relative;
		/* Above the tabs and filters that come later in the page. */
		z-index: 30;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.25rem;
		height: 1.25rem;
		border-radius: 50%;
		border: 1px solid var(--color-border);
		color: var(--color-text-secondary);
		font-size: 0.8rem;
		font-weight: 600;
		cursor: help;
	}
	.help-tip {
		display: block;
		visibility: hidden;
		opacity: 0;
		transition: opacity 0.12s ease 0.25s, visibility 0s linear 0.37s;
		position: absolute;
		left: calc(100% + 0.5rem);
		/* Grow downward: the heading is near the top of the window, so a
		   vertically centered tip was cut off there. */
		top: -0.6rem;
		z-index: 20;
		width: max-content;
		max-width: min(440px, 100vw - 11rem);
		padding: 0.6rem 0.75rem;
		border-radius: var(--border-radius-sm);
		/* Some themes use a translucent surface: paint it over the opaque page
		   background so the tabs below don't show through. */
		background: linear-gradient(var(--color-surface), var(--color-surface)), var(--color-bg);
		border: 1px solid var(--color-border);
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
		color: var(--color-text-secondary);
		font-size: 0.85rem;
		font-weight: normal;
		line-height: 1.45;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	/* Hover off closes after a short delay, and an invisible bridge covers
	   the gap to the icon, so the pointer can move into the tip to select
	   the path or press Open folder. Stays open while focus is inside it. */
	.help-tip::before {
		content: '';
		position: absolute;
		right: 100%;
		top: 0;
		bottom: 0;
		width: 0.75rem;
	}
	.help:hover .help-tip,
	.help:focus-within .help-tip {
		display: block;
		visibility: visible;
		opacity: 1;
		transition-delay: 0s;
	}
	.help-tip {
		cursor: auto;
		user-select: text;
	}
	.open-dir {
		margin-top: 0.5rem;
		font-size: 0.8rem;
		padding: 0.25rem 0.6rem;
	}
	.dir.error {
		color: var(--color-incorrect);
	}
	.dir {
		display: block;
		margin-top: 0.35rem;
	}
	.tabs {
		display: flex;
		gap: 0.5rem;
		border-bottom: 1px solid var(--color-border);
		margin-bottom: 1rem;
	}
	.tabs button {
		background: none;
		font-weight: normal;
		border-radius: 0;
		transform: none !important;
		border: none;
		color: var(--color-text-secondary);
		padding: 0.5rem 0.75rem;
		cursor: pointer;
		border-bottom: 2px solid transparent;
		font-size: 0.95rem;
	}
	.tabs button.active {
		color: var(--color-text);
		border-bottom-color: var(--color-highlight);
	}
	.cards {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		/* One column capped at the container: the implicit auto column
		   sized to the widest card's max-content (long local path +
		   thumb + actions) and overflowed the list. */
		grid-template-columns: minmax(0, 1fr);
		gap: 0.75rem;
	}
	.card {
		display: flex;
		gap: 1rem;
		justify-content: space-between;
		align-items: flex-start;
		min-width: 0;
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--border-radius-md);
		padding: 0.9rem 1rem;
	}
	.card.disabled {
		opacity: 0.6;
	}
	.thumb {
		width: 64px;
		height: 64px;
		border-radius: 14px;
		object-fit: cover;
		flex-shrink: 0;
		/* Backs transparent logo tiles; full-bleed tiles paint over it. */
		background: var(--color-second-bg);
	}
	.meta {
		flex: 1;
		min-width: 0;
	}
	.meta h2 {
		margin: 0 0 0.25rem;
		font-size: 1.05rem;
	}
	.meta p {
		margin: 0.15rem 0;
		color: var(--color-text-secondary);
		font-size: 0.9rem;
		/* Local-path sources are one long token; let them break anywhere. */
		overflow-wrap: anywhere;
	}
	.ver {
		font-weight: normal;
		font-size: 0.8rem;
		color: var(--color-text-secondary);
	}
	.src {
		font-size: 0.8rem !important;
	}
	.actions {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		justify-content: flex-end;
		flex-wrap: wrap;
		flex-shrink: 0;
	}
	/* Narrow windows: drop the buttons under the text instead of squeezing it. */
	@media (max-width: 640px) {
		.card {
			flex-wrap: wrap;
		}
		.actions {
			margin-left: auto;
		}
	}
	/* Same look as the problem page's Run / Submit buttons (ExecutionPanel .btn). */
	button {
		background-color: var(--color-surface-hover);
		color: var(--color-text-primary);
		border: none;
		border-radius: var(--border-radius-sm);
		padding: 0.4rem 0.9rem;
		cursor: pointer;
		font-size: 0.85rem;
		font-weight: 600;
		transition: all 0.2s ease-in-out;
	}
	button:hover:not(:disabled) {
		transform: translateY(-2px);
	}
	button:active:not(:disabled) {
		transform: translateY(-1px);
	}
	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
		transform: none;
	}
	button.primary {
		background-color: var(--color-primary);
		color: var(--color-primary-text);
	}
	button.danger {
		color: var(--color-hard);
	}
	button.link {
		background: none;
		font-weight: normal;
		transform: none !important;
		border: none;
		padding: 0;
		color: var(--color-highlight);
		text-decoration: underline;
	}
	.toggle {
		display: flex;
		gap: 0.35rem;
		align-items: center;
		font-size: 0.85rem;
		cursor: pointer;
	}
	.gh {
		display: inline-flex;
		color: var(--color-text-secondary);
		padding: 0.25rem;
		border-radius: var(--border-radius-sm);
	}
	.gh:hover {
		color: var(--color-text);
		background: var(--color-surface-hover);
	}
	.badge {
		font-size: 0.8rem;
		color: var(--color-easy);
	}
	.notice {
		padding: 0.5rem 0.75rem;
		border-radius: var(--border-radius-sm);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
	}
	.notice.error {
		color: var(--color-incorrect);
	}
	.toast {
		position: absolute;
		right: 0;
		bottom: calc(var(--bottom-h, 0px) + 1.4rem);
		z-index: 5;
		display: flex;
		gap: 0.75rem;
		align-items: center;
		max-width: min(420px, calc(100vw - 2.5rem));
		padding: 0.6rem 0.6rem 0.6rem 0.9rem;
		border-radius: var(--border-radius-md);
		/* --color-surface is translucent in dark themes; layer it over the
		   page background so the cards underneath don't show through. */
		background: linear-gradient(var(--color-surface), var(--color-surface)), var(--color-bg);
		border: 1px solid var(--color-border);
		border-left: 4px solid var(--color-easy);
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
		font-size: 0.9rem;
		animation: toast-in 0.2s ease-out;
	}
	.toast.error {
		border-left-color: var(--color-incorrect);
	}
	.toast.error span {
		color: var(--color-incorrect);
	}
	.toast-close {
		background: none;
		padding: 0 0.35rem;
		font-size: 1.1rem;
		line-height: 1;
		color: var(--color-text-secondary);
		transform: none !important;
	}
	@keyframes toast-in {
		from {
			opacity: 0;
		}
	}
	.filters {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	.search {
		flex: 1;
		min-width: 0;
		background: var(--color-third-bg);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--border-radius-sm);
		padding: 0.5rem 0.75rem;
		font-size: 0.9rem;
	}
	.kind {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		font-size: 0.85rem;
		color: var(--color-text-secondary);
	}
	.kind select {
		background: var(--color-third-bg);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--border-radius-sm);
		padding: 0.4rem 0.5rem;
	}
	.bottom {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		flex-shrink: 0;
		margin-top: 0.75rem;
	}
	.pager {
		display: flex;
		gap: 1rem;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		font-size: 0.9rem;
		color: var(--color-text-secondary);
	}
	.install-banner {
		display: flex;
		gap: 1rem;
		align-items: center;
		justify-content: space-between;
		padding: 0.6rem 0.9rem;
		margin-bottom: 1rem;
		border-radius: var(--border-radius-sm);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
	}
	.install-text {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		flex: 1;
		min-width: 0;
		font-size: 0.9rem;
	}
	.install-text span {
		color: var(--color-text-secondary);
		font-size: 0.85rem;
	}
	.tag {
		display: inline-block;
		margin-left: 0.5rem;
		padding: 0.1rem 0.5rem;
		border-radius: 999px;
		border: 1px solid currentColor;
		background: transparent;
		font-size: 0.7rem;
		font-weight: 600;
		line-height: 1.4;
		vertical-align: middle;
		cursor: pointer;
		opacity: 0.85;
	}
	.tag:hover { opacity: 1; }
	.tag-builtin { color: var(--color-text-secondary); cursor: default; }
	.tag-problems { color: var(--color-highlight); }
	.tag-runtime { color: var(--color-easy); }
	.tag-theme { color: var(--color-medium); }

	.card-progress {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		margin-top: 0.5rem;
	}
	.progress-text {
		font-size: 0.85rem;
		opacity: 0.8;
	}
	.progress {
		height: 8px;
		margin-top: 0.3rem;
		border-radius: 999px;
		background: var(--color-third-bg);
		overflow: hidden;
	}
	.progress .fill {
		height: 100%;
		background: var(--color-primary);
		border-radius: 999px;
		transition: width 0.3s ease;
	}
	.progress .fill.indeterminate {
		width: 40%;
		animation: indeterminate-slide 1.2s ease-in-out infinite;
	}
	@keyframes indeterminate-slide {
		0% {
			transform: translateX(-110%);
		}
		100% {
			transform: translateX(280%);
		}
	}
	.empty {
		color: var(--color-text-secondary);
	}
	.custom {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		flex-shrink: 0;
	}
	.custom label {
		font-size: 0.9rem;
		color: var(--color-text-secondary);
	}
	/* One line at narrow widths: the repo field shrinks, labels don't wrap. */
	.custom label,
	.custom button {
		white-space: nowrap;
	}
	.custom input {
		min-width: 0;
	}
	.src .offline {
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.src .offline:hover {
		color: var(--color-primary, #e8873a);
	}
	.custom input {
		flex: 1;
		background: var(--color-third-bg);
		color: var(--color-text);
		border: 1px solid var(--color-border);
		border-radius: var(--border-radius-sm);
		padding: 0.4rem 0.6rem;
	}
	.card.flash {
		animation: card-flash 1.6s ease-out;
	}
	@keyframes card-flash {
		0%,
		40% {
			border-color: var(--color-primary, #e8873a);
			box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary, #e8873a) 35%, transparent);
		}
		100% {
			box-shadow: 0 0 0 0 transparent;
		}
	}
</style>
