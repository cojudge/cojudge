<script lang="ts">
    import { onMount } from 'svelte';
    import logo from '../../../src-tauri/icons/Square71x71Logo.png';
    import problemShot from '../../../screenshots/problem.png';
    import debuggerShot from '../../../screenshots/debugger.png';
    import cliShot from '../../../screenshots/cli.png';
    import progressShot from '../../../screenshots/progresstracker.png';
    import pluginsShot from '../../../screenshots/plugins.jpg';
    import competeShot from '../../../screenshots/compete.png';

    let { downloads = 0 }: { downloads?: number } = $props();

    const REPO = 'https://github.com/cojudge/cojudge';
    const RAW = 'https://raw.githubusercontent.com/cojudge/cojudge/main';

    type OsKey = 'mac' | 'linux' | 'windows';
    type Method = { label: string; prompt: string; command: string };
    const installs: Record<OsKey, { label: string; methods: Method[] }> = {
        mac: { label: 'macOS', methods: [
            { label: 'curl', prompt: '$', command: `curl -fsSL ${RAW}/install-desktop.sh | sh` }
        ] },
        linux: { label: 'Linux', methods: [
            { label: 'curl', prompt: '$', command: `curl -fsSL ${RAW}/install-desktop.sh | sh` }
        ] },
        windows: { label: 'Windows', methods: [
            { label: 'PowerShell', prompt: '>', command: `irm ${RAW}/install-desktop.ps1 | iex` },
            { label: 'winget', prompt: '>', command: 'winget install -e --id Cojudge.Cojudge --source winget' }
        ] }
    };
    const osOrder: OsKey[] = ['mac', 'linux', 'windows'];

    const shots = [
        { id: 'problem', title: 'Problem view', src: problemShot, desc: 'Statement, examples and hints on the left; an editor for 8 languages on the right. Run the sample tests or submit against the hidden ones, judged in a Docker sandbox on your machine.' },
        { id: 'debugger', title: 'Debugger', src: debuggerShot, desc: 'Step through your solution line by line in any of the 8 languages, with a data-structure visualizer.' },
        { id: 'cli', title: 'CLI', src: cliShot, desc: 'Prefer your own editor? cojudge init writes the starter code; cojudge run and cojudge submit judge it from the terminal.' },
        { id: 'progress', title: 'Progress', src: progressShot, desc: 'Courses grouped by pattern, with solved counts per category, bookmarks and search across problem titles and statements.' },
        { id: 'plugins', title: 'Plugins', src: pluginsShot, desc: 'Install runtimes, themes and problem packs to make Cojudge work the way you like. Installed plugins work fully offline.' },
        { id: 'compete', title: 'Compete', src: competeShot, desc: 'Practise under pressure with a solo Mock Contest: random problems from the sets you pick, a time limit and a solved / attempted / skipped breakdown. Or host a Duel or a multi-player Contest on your local network, with live standings and penalty time. Results are kept in Past contests.' }
    ];

    let os = $state<OsKey>('mac');
    let shot = $state(0);
    let copied = $state(false);
    let method = $state(0);
    let current = $derived(installs[os].methods[Math.min(method, installs[os].methods.length - 1)]);

    onMount(() => {
        // `/` shows the app once the demo cookie is set, so Back from the demo
        // would land in the app. Pin this history entry to `/?landing`.
        if (!location.search) history.replaceState(history.state, '', '/?landing' + location.hash);
        const ua = `${navigator.userAgent} ${(navigator as any).userAgentData?.platform ?? navigator.platform ?? ''}`.toLowerCase();
        if (ua.includes('win')) os = 'windows';
        else if (/linux|x11|cros/.test(ua) && !ua.includes('android')) os = 'linux';
        else os = 'mac';
    });

    let starToast = $state(false);
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    function showStarToast() {
        starToast = true;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => (starToast = false), 6000);
    }

    async function copy() {
        try {
            await navigator.clipboard.writeText(current.command);
            copied = true;
            setTimeout(() => (copied = false), 1500);
            showStarToast();
        } catch {
            /* clipboard unavailable */
        }
    }
</script>

<svelte:head>
    <title>Cojudge — Offline code judge for LeetCode-style practice</title>
</svelte:head>

<div class="landing">
    <header class="nav">
        <a class="brand" href="/?landing">
            <img src={logo} alt="" width="32" height="32" />
            <span>Cojudge</span>
        </a>
        <nav>
            <a href="/?demo" class="nav-demo">Demo</a>
            <a class="gh" href={REPO} target="_blank" rel="noreferrer">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
                <span class="star-label"><svg class="star" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.55 4.43 1.07 6.27L12 17.15 6.38 20.1l1.07-6.27L2.9 9.4l6.3-.9Z"/></svg>Star<span class="gh-long">&nbsp;on GitHub</span></span>
            </a>
        </nav>
    </header>

    <section class="hero">
        <div class="hero-left">
            <h1>Solve 1000+ curated algorithmic problems in 8 languages offline.</h1>
            <p class="lead">
                All problems are verified and picked from classic problemsets such as <a class="src" href="https://www.teamblind.com/post/new-year-gift-curated-list-of-top-75-leetcode-questions-to-save-your-time-oam1oreu" target="_blank" rel="noreferrer">Blind 75<svg class="ext" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M10 14 20 4"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg></a>, <a class="src" href="https://neetcode.io/practice?tab=neetcode150" target="_blank" rel="noreferrer">NeetCode 150<svg class="ext" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M10 14 20 4"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg></a> and <a class="src" href="https://cses.fi/problemset/" target="_blank" rel="noreferrer">CSES<svg class="ext" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M10 14 20 4"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg></a>. Tackle difficult problems with only you, the problem and the judge.
            </p>

            <div class="term">
                <div class="term-main">
                    <div class="methods" role="tablist" aria-label="Install method">
                        {#each installs[os].methods as m, i}
                            <button role="tab" aria-selected={method === i} class:active={method === i} onclick={() => (method = i)}>{m.label}</button>
                        {/each}
                    </div>
                    <code><span class="prompt">{current.prompt}</span> {current.command}</code>
                </div>
                <button class="copy" onclick={copy} aria-label="Copy install command" title="Copy">
                    {#if copied}
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5" /></svg>
                    {:else}
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
                    {/if}
                </button>
            </div>

            <div class="term-row">
                <div class="tabs" role="tablist" aria-label="Operating system">
                    {#each osOrder as key}
                        <button role="tab" aria-selected={os === key} class:active={os === key} onclick={() => { os = key; method = 0; }}>
                            {installs[key].label}
                        </button>
                    {/each}
                </div>
            </div>

            <div class="cta">
                <a class="btn" href={`${REPO}/releases/latest`} target="_blank" rel="noreferrer" onclick={showStarToast}>
                    <span class="btn-title">All downloads from latest GitHub release</span>
                    <span class="btn-sub">.dmg · .exe · .deb · .rpm · .AppImage</span>
                </a>
            </div>

            <p class="proof">
                {#if downloads > 0}<span>{downloads.toLocaleString('en-US')}+ downloads</span><span aria-hidden="true">·</span>{/if}
                <span>MIT licensed</span><span aria-hidden="true">·</span>
                <a href={REPO} target="_blank" rel="noreferrer">Star on GitHub</a>
            </p>

            {#if starToast}
                <div class="toast" role="status">
                    <span>Thanks for trying Cojudge! If it helps you, a star on GitHub helps others find it.</span>
                    <a href={REPO} target="_blank" rel="noreferrer" onclick={() => (starToast = false)}>Star</a>
                    <button aria-label="Dismiss" onclick={() => (starToast = false)}>×</button>
                </div>
            {/if}
        </div>

        <div class="hero-right">
            <div class="shot-tabs" role="tablist" aria-label="Screenshots">
                {#each shots as s, i}
                    <button role="tab" aria-selected={shot === i} class:active={shot === i} onclick={() => (shot = i)}>{s.title}</button>
                {/each}
            </div>
            <div class="window">
                <div class="window-bar"><span></span><span></span><span></span></div>
                <img src={shots[shot].src} alt={shots[shot].title} />
            </div>
            <p class="shot-desc"><strong>{shots[shot].title}.</strong> {shots[shot].desc}</p>
        </div>
    </section>

</div>

<style>
    .landing {
        --ink: #1d1a16;
        --muted: #6b6358;
        --line: #e6dccb;
        --paper: #fbf6ee;
        --accent: #e8720c;
        min-height: 100vh;
        color: var(--ink);
        background-color: var(--paper);
        background-image: radial-gradient(#d9cdb8 1px, transparent 1px);
        background-size: 22px 22px;
        font-family: var(--font-sans, system-ui, sans-serif);
    }
    a { color: inherit; text-decoration: none; }
    .nav {
        max-width: 1160px; margin: 0 auto; padding: 18px 24px;
        display: flex; align-items: center; justify-content: space-between;
        border-bottom: 1px solid var(--line);
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 1.15rem; }
    .brand img { border-radius: 8px; }
    nav { display: flex; align-items: center; gap: 22px; font-size: 0.95rem; color: var(--muted); }
    nav a:hover { color: var(--ink); }
    .nav-demo { color: var(--accent) !important; font-weight: 600; }
    .gh {
        display: inline-flex; align-items: center; gap: 8px; color: var(--ink);
        padding: 8px 14px; border: 1px solid var(--line); border-radius: 10px; background: #fff;
    }
    .gh { white-space: nowrap; }
    .gh .star-label { display: inline-flex; align-items: center; gap: 6px; }
    .gh .star { color: #c9a227; }
    .gh:hover .star { fill: #e3b341; color: #e3b341; }
    .proof { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0 0; color: var(--muted); font-size: 0.9rem; }
    .proof a { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line); }
    .proof a:hover { color: var(--ink); text-decoration-color: var(--accent); }
    .toast {
        position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 50;
        display: flex; align-items: center; gap: 14px; max-width: calc(100vw - 32px);
        padding: 12px 14px 12px 18px; background: var(--ink); color: #f3ede3; border-radius: 12px;
        box-shadow: 0 12px 32px rgba(0,0,0,0.25); font-size: 0.92rem; animation: toast-in 0.2s ease-out;
    }
    .toast a { flex: none; padding: 6px 12px; border-radius: 8px; background: #f3ede3; color: var(--ink); font-weight: 600; }
    .toast button { flex: none; border: 0; background: transparent; color: #9c9286; font-size: 1.2rem; cursor: pointer; padding: 0 4px; }
    .toast button:hover { color: #fff; }
    @keyframes toast-in { from { opacity: 0; transform: translate(-50%, 8px); } }
    .hero {
        max-width: 1160px; margin: 0 auto; padding: 56px 24px 64px;
        display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 48px; align-items: start;
    }
    h1 { font-size: clamp(2rem, 3.6vw, 3rem); line-height: 1.1; margin: 0 0 16px; letter-spacing: -0.02em; }
    .lead .src { color: var(--ink); text-decoration: underline; text-decoration-color: var(--accent); text-underline-offset: 3px; }
    .lead .src .ext { display: inline-block; margin-left: 3px; vertical-align: 0.05em; opacity: 0.7; }
    .lead .src:hover { color: var(--accent); }
    .lead { color: var(--muted); font-size: 1.08rem; line-height: 1.6; margin: 0 0 28px; }
    .term {
        display: flex; align-items: stretch; background: #141210; color: #f3ede3;
        clip-path: polygon(0 0, calc(100% - 26px) 0, 100% 26px, 100% 100%, 0 100%);
    }
    .term-main { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: flex-start; min-height: 140px; padding: 14px 22px; gap: 8px; }
    .term code {
        display: block; font-family: var(--font-mono, monospace); font-size: 0.88rem; line-height: 1.6;
        white-space: normal; word-break: break-all; background: none; color: inherit; padding: 4px 0; scrollbar-width: thin;
    }
    .methods { display: flex; gap: 4px; }
    .methods button {
        border: 1px solid #3a352f; background: transparent; color: #9c9286; font: inherit; font-size: 0.78rem;
        padding: 3px 10px; border-radius: 6px; cursor: pointer;
    }
    .methods button.active { background: #f3ede3; color: #141210; border-color: #f3ede3; }
    .prompt { color: var(--accent); font-weight: 700; }
    .copy {
        border: 0; border-left: 1px solid #2e2a25; background: transparent; color: #cfc6b8;
        padding: 0 20px; cursor: pointer;
    }
    .copy:hover { color: #fff; }
    .term-row { display: flex; justify-content: space-between; align-items: center; margin: 14px 0 26px; gap: 12px; flex-wrap: wrap; }
    .tabs, .shot-tabs {
        display: inline-flex; padding: 4px; gap: 2px; border: 1px solid var(--line); border-radius: 10px; background: #fff;
    }
    .tabs button, .shot-tabs button {
        border: 0; background: transparent; padding: 8px 16px; border-radius: 7px; cursor: pointer;
        font: inherit; font-size: 0.92rem; color: var(--muted);
    }
    .tabs button.active, .shot-tabs button.active { background: var(--ink); color: #fff; }

    .cta { display: flex; gap: 14px; flex-wrap: wrap; }
    .btn {
        display: flex; flex-direction: column; gap: 2px; padding: 14px 22px; min-width: 200px;
        border: 1px solid var(--line); border-radius: 12px; background: #fff;
        box-shadow: 0 2px 0 rgba(0,0,0,0.04);
    }
    .btn:hover { transform: translateY(-1px); }
    .btn-title { font-weight: 600; font-size: 1.05rem; }
    .btn-sub { font-size: 0.8rem; opacity: 0.7; font-family: var(--font-mono, monospace); }
    .hero-right { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
    .shot-tabs { align-self: flex-start; flex-wrap: wrap; }
    .window {
        border-radius: 12px; overflow: hidden; background: #1b1916;
        box-shadow: 0 24px 60px rgba(60, 40, 10, 0.18), 0 0 0 1px rgba(0,0,0,0.06);
    }
    .window-bar { display: flex; align-items: center; gap: 6px; padding: 10px 12px; background: #24211d; }
    .window-bar span { width: 10px; height: 10px; border-radius: 50%; background: #ff5f57; }
    .window-bar span:nth-child(2) { background: #febc2e; }
    .window-bar span:nth-child(3) { background: #28c840; }
    .window img { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: contain; object-position: center; }
    .shot-desc { color: var(--muted); line-height: 1.55; margin: 0; }
    .shot-desc strong { color: var(--ink); }
    @media (max-width: 900px) {
        .hero { grid-template-columns: 1fr; padding-top: 32px; }
            nav a:not(.gh):not(.nav-demo) { display: none; }
    }
    @media (max-width: 480px) {
        .nav { padding: 14px 16px; }
        nav { gap: 14px; }
        .gh { padding: 7px 11px; }
        .gh-long { display: none; }
    }
</style>
