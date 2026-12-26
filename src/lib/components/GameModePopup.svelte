<script lang="ts">
    import DuelDuration from './DuelDuration.svelte';
    import { readSetup, saveLobby } from '$lib/duelSetup';
    import { defaultPoints } from '$lib/duelPicks';
    import { createEventDispatcher, onMount } from 'svelte';
    import { showAlert } from '$lib/dialogs';
    import { fade, scale } from 'svelte/transition';

    export let desktop = false;
    let invite = '';
    async function duelWindow(duel: string) {
        busy = true;
        try {
            const { invoke } = await import('@tauri-apps/api/core');
            await invoke('new_window', { duel });
            dispatch('close');
        } catch (err) {
            failure = String(err);
        } finally {
            busy = false;
        }
    }
    export let duelMode = false;
    /** Opened from the Compete menu item: start on the mode chooser. */
    export let compete = false;
    /** Duel and Mock Contest are unavailable on demo/exam sites. */
    export let multiplayer = true;
    let choosing = compete;
    export let duelsEnabled = false;
    const setup = readSetup('duel');
    let duration = setup.duration || 1800;
    let firstProblem = setup.duration ? ':saved' : '';
    let hostName = setup.hostName || '';
    let busy = false;
    let failure = '';

    async function hostDuel() {
        if (busy) return;
        busy = true;
        failure = '';
        try {
            const slug = firstProblem && !firstProblem.startsWith(':') ? firstProblem : undefined;
            const pick = !firstProblem && problems.length ? {
                ids: problems.map(p => p.id), count: 1, label: poolLabel || 'Current course', points: defaultPoints
            } : undefined;
            const response = await fetch('/api/duel', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'create', name: hostName.trim() || undefined, slug, pick, value: duration,
                    setup: firstProblem === ':saved' ? setup : { ...setup, problems: [], picks: [] } })
            });
            const room = await response.json();
            if (!response.ok) throw new Error(room.message || 'Could not create the duel.');
            sessionStorage.setItem('duel:' + room.id, room.token);
            saveLobby(room);
            window.location.assign('/duel/' + room.id);
        } catch (err) {
            failure = err instanceof Error ? err.message : 'Could not create the duel.';
            busy = false;
        }
    }

    export let problems: { id: string; title: string; difficulty: string; link?: string; category?: string }[] = [];
    export let solvedSet: Record<string, boolean> = {};
    export let currentProblemId: string | null = null;
    export let poolLabel: string | null = null;

    const dispatch = createEventDispatcher();
    let dialog: HTMLDivElement;
    onMount(() => { dialog.focus(); });

    const INCLUDE_SOLVED_STORAGE_KEY = 'cojudge-game-include-solved';
    let includeSolved = false;
    const COUNTDOWN_STORAGE_KEY = 'cojudge-game-countdown-settings';
    let countdownEnabled = false;
    let countdownMinutes = 15;

    if (typeof window !== 'undefined') {
        try {
            includeSolved = localStorage.getItem(INCLUDE_SOLVED_STORAGE_KEY) === 'true';
            const saved = JSON.parse(localStorage.getItem(COUNTDOWN_STORAGE_KEY) || 'null');
            if (saved && typeof saved === 'object') {
                countdownEnabled = saved.enabled === true;
                if (Number.isFinite(saved.minutes)) countdownMinutes = Math.max(1, Math.min(60, Math.round(saved.minutes)));
            }
        } catch { /* use defaults */ }
    }

    function persistIncludeSolved() {
        if (typeof window !== 'undefined') {
            localStorage.setItem(INCLUDE_SOLVED_STORAGE_KEY, String(includeSolved));
        }
    }

    function persistCountdownSettings() {
        if (typeof window !== 'undefined') {
            localStorage.setItem(COUNTDOWN_STORAGE_KEY, JSON.stringify({ enabled: countdownEnabled, minutes: countdownMinutes }));
        }
    }

    function gameUrl(problemId: string) {
        persistCountdownSettings();
        const params = new URLSearchParams({ gameMode: '1' });
        if (countdownEnabled) {
            params.set('countdown', '1');
            params.set('minutes', String(countdownMinutes));
        }
        return `/problems/${problemId}?${params.toString()}`;
    }

    async function startGame() {
        if (currentProblemId) {
            window.location.href = gameUrl(currentProblemId);
            return;
        }
        let pool = problems;
        if (!includeSolved) {
            pool = problems.filter(p => !solvedSet[p.id]);
        }
        if (pool.length === 0) {
            await showAlert('Try enabling "Include solved problems" to expand the available pool.', {
                title: 'No problems available'
            });
            return;
        }
        const randomIndex = Math.floor(Math.random() * pool.length);
        const chosen = pool[randomIndex];
        window.location.href = gameUrl(chosen.id);
    }

    function handleBackdropClick(e: MouseEvent) {
        if (e.target === e.currentTarget) {
            dispatch('close');
        }
    }
</script>

<div bind:this={dialog} class="modal-backdrop" on:click={handleBackdropClick} on:keydown={(e) => { if (e.key === 'Escape') dispatch('close'); }} role="dialog" aria-modal="true" aria-labelledby="game-mode-title" tabindex="-1" transition:fade={{ duration: 200 }}>
    <div class="modal" transition:scale={{ start: 0.95, duration: 200 }}>
        <button class="close-btn" on:click={() => dispatch('close')} aria-label="Close">&times;</button>
        {#if choosing}
            <h2 id="game-mode-title">Compete</h2>
            <div class="choices">
                <button class="choice" on:click={() => { choosing = false; duelMode = false; }}>
                    <strong>Game</strong><span>One random problem against the clock, ranked by runs and submits.</span>
                </button>
                {#if multiplayer}
                    <button class="choice" disabled={!desktop && !duelsEnabled} on:click={() => window.location.assign('/duel?practice=1')}>
                        <strong>Mock Contest <em class="badge new">New</em></strong><span>Solo timed contest with several problems and scoring.</span>
                    </button>
                    <button class="choice" on:click={() => { choosing = false; duelMode = true; }}>
                        <strong>Duel <em class="badge beta" title="Plays over your local network. Still being tested, so expect rough edges.">Beta</em></strong><span>1v1 timed contest against another player.</span>
                    </button>
                    <button class="choice" disabled={!desktop && !duelsEnabled} on:click={() => window.location.assign('/duel?mode=contest')}>
                        <strong>Contest <em class="badge beta" title="Plays over your local network. Still being tested, so expect rough edges.">Beta</em></strong><span>Host a multi-player contest on this computer. Players join with your invite link over your local network. Ranked by points, then penalty time.</span>
                    </button>
                    <a class="history" href="/contests" data-sveltekit-reload>Past contests →</a>
                    {#if !desktop && !duelsEnabled}<p class="note">Mock Contest, Duel hosting and Contest need the server started with <code>COJUDGE_DUELS=1</code>.</p>{/if}
                {/if}
            </div>
        {:else if duelMode && desktop}
            <h2 id="game-mode-title">Duel</h2>
            <div class="rules">
                <p>Host a duel in this window. Your regular progress stays unchanged.</p>
                <p>Host on a trusted network or join with an invite from another player.</p>
            </div>
            <button class="start-btn" disabled={busy} on:click={() => window.location.assign('/duel')}>Host duel</button>
            <form class="join" on:submit|preventDefault={() => duelWindow(invite.trim())}>
                <label class="field">Invite link
                    <input type="url" placeholder="Paste a duel link" required bind:value={invite} />
                </label>
                <button class="start-btn" disabled={busy || !invite.trim()}>Join duel</button>
            </form>
            {#if failure}<p role="alert">{failure}</p>{/if}
        {:else if duelMode}
            <h2 id="game-mode-title">Host a Duel</h2>
            <div class="rules">
                <p>Challenge another player to a timed coding contest.</p>
                <ul>
                    <li>The first accepted solution claims each problem’s points.</li>
                    <li>The higher score wins when time runs out.</li>
                </ul>
                {#if duelsEnabled}
                    <p>In the lobby, add more problems, set points and share the invite with someone you trust. You start the clock.</p>
                {:else}
                    <p>To host, start the Cojudge web server with <code>COJUDGE_DUELS=1</code> and reload this page. Only share the server with someone you trust.</p>
                {/if}
            </div>
            {#if duelsEnabled}
                <form on:submit|preventDefault={hostDuel}>
                    <label class="field">Display name
                        <input placeholder="Host" maxlength="32" bind:value={hostName} />
                    </label>
                    <label class="field">First problem
                        <select bind:value={firstProblem}>
                            {#if setup.duration}<option value=":saved">Reuse last duel problems</option>{/if}
                            <option value="">{problems.length ? 'Random at start · ' + (poolLabel || 'this course') : 'Choose in lobby'}</option>
                            {#if problems.length}<option value=":lobby">Choose in lobby</option>{/if}
                            {#each problems as problem}
                                <option value={problem.id}>{problem.title}</option>
                            {/each}
                        </select>
                    </label>
                    <div class="duel-time"><DuelDuration bind:seconds={duration} /></div>
                    {#if failure}<p role="alert">{failure}</p>{/if}
                    <button class="start-btn" disabled={busy || !duration}>{busy ? 'Creating…' : 'Create lobby'}</button>
                </form>
            {:else}
                <button class="start-btn" on:click={() => dispatch('close')}>Close</button>
            {/if}
        {:else}
        <h2 id="game-mode-title">Game Mode</h2>
        <div class="rules">
            <p>{currentProblemId ? 'Play this problem in game mode.' : poolLabel ? `A random problem from ${poolLabel} will be selected for you to solve under time pressure.` : 'A random problem will be selected for you to solve under time pressure.'}</p>
            <ul>
                <li>A timer starts as soon as the problem loads.</li>
                <li>Your previous solution (if any) will be hidden — you start fresh.</li>
                <li>Your rank is based on three factors:</li>
            </ul>
            <table class="scoring-table">
                <tbody>
                    <tr>
                        <td><strong>Run Code</strong></td>
                        <td>Fewer runs = better (moderate weight)</td>
                    </tr>
                    <tr>
                        <td><strong>Submit Code</strong></td>
                        <td>Fewer submits = better (highest penalty)</td>
                    </tr>
                    <tr>
                        <td><strong>Time Spent</strong></td>
                        <td>Shorter time = better</td>
                    </tr>
                </tbody>
            </table>
            <p class="rank-info">Final rank: <strong>S</strong> (best) → <strong>A</strong> → <strong>B</strong> → <strong>C</strong></p>
        </div>
        <label class="toggle-label">
            <input type="checkbox" bind:checked={countdownEnabled} on:change={persistCountdownSettings} />
            Enable Time Limit
        </label>
        {#if countdownEnabled}
            <div class="countdown-control">
                <button type="button" aria-label="Decrease countdown" on:click={() => { countdownMinutes = Math.max(1, countdownMinutes - 1); persistCountdownSettings(); }}>-</button>
                <strong>{countdownMinutes} mins</strong>
                <button type="button" aria-label="Increase countdown" on:click={() => { countdownMinutes = Math.min(60, countdownMinutes + 1); persistCountdownSettings(); }}>+</button>
            </div>
        {/if}
        {#if !currentProblemId}
            <label class="toggle-label">
                <input type="checkbox" bind:checked={includeSolved} on:change={persistIncludeSolved} />
                Include already solved problems
            </label>
        {/if}
        <button class="start-btn" on:click={startGame}>Start</button>
        {/if}
    </div>
</div>

<style>
    .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.5);
        display: grid;
        place-items: center;
        z-index: 1000;
    }
    .modal {
        background: var(--color-bg);
        color: var(--color-text);
        border: 1px solid var(--color-border);
        border-radius: var(--border-radius-md, 12px);
        padding: 2rem;
        max-width: 480px;
        max-height: 92dvh;
        overflow-y: auto;
        width: 90%;
        position: relative;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
    }
    .join { margin-top: 1.5rem; padding-top: 1.25rem; border-top: 1px solid var(--color-border); }
    .field {
        display: grid;
        gap: 0.4rem;
        margin-bottom: 1.25rem;
        font-size: 0.9rem;
    }
    .field input, .field select {
        width: 100%;
        min-width: 0;
        padding: 0.6rem;
        border: 1px solid var(--color-border);
        border-radius: 6px;
        background: var(--color-surface);
        color: var(--color-text);
    }
    .field option { background: var(--color-bg); }
    .duel-time { margin-bottom: 1.25rem; }
    button:disabled { opacity: 0.55; cursor: default; }
    [role=alert] { margin-bottom: 1rem; color: var(--color-error, #d05050); }
    .close-btn {
        position: absolute;
        top: 0.75rem;
        right: 0.75rem;
        background: none;
        border: none;
        font-size: 1.5rem;
        cursor: pointer;
        color: var(--color-text-secondary);
        width: 32px;
        height: 32px;
        display: grid;
        place-items: center;
        border-radius: 6px;
    }
    .close-btn:hover {
        background: var(--color-surface-hover);
    }
    h2 {
        margin: 0 0 1rem;
        font-size: 1.35rem;
        color: var(--color-text);
    }
    .rules {
        font-size: 0.9rem;
        line-height: 1.6;
        color: var(--color-text-secondary);
        margin-bottom: 1.25rem;
    }
    .rules p {
        margin: 0 0 0.5rem;
    }
    .rules ul {
        margin: 0 0 0.75rem;
        padding-left: 1.25rem;
    }
    .rules li {
        margin-bottom: 0.25rem;
    }
    .scoring-table {
        width: 100%;
        margin-bottom: 0.75rem;
        border-collapse: collapse;
        color: var(--color-text);
    }
    .scoring-table td {
        padding: 0.25rem 0.5rem;
    }
    .scoring-table td:first-child {
        width: 35%;
        font-weight: 600;
        color: var(--color-text);
    }
    .rank-info {
        font-size: 0.9rem;
        text-align: center;
        margin-top: 0.5rem;
        color: var(--color-text);
    }
    .countdown-control {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin: -0.5rem 0 1.25rem 1.65rem;
        color: var(--color-text);
    }
    .countdown-control button {
        width: 30px;
        height: 30px;
        border: 1px solid var(--color-border);
        border-radius: 6px;
        background: var(--color-surface);
        color: var(--color-text);
        font-size: 1.2rem;
        cursor: pointer;
    }
    .countdown-control strong {
        min-width: 65px;
        text-align: center;
        font-variant-numeric: tabular-nums;
    }
    .toggle-label {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.9rem;
        margin-bottom: 1.25rem;
        cursor: pointer;
        color: var(--color-text);
    }
    .toggle-label input {
        width: 16px;
        height: 16px;
    }
    .start-btn {
        display: block;
        width: 100%;
        padding: 0.75rem;
        background: var(--color-primary);
        color: var(--color-primary-text);
        border: none;
        border-radius: var(--border-radius-sm, 8px);
        font-size: 1rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s ease-in-out;
    }
    .start-btn:hover {
        transform: translateY(-2px);
    }
    .start-btn:active {
        transform: translateY(-1px);
    }
    .choices { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }
    .choice { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 14px 16px; border: 1px solid var(--color-border); border-radius: 10px; background: var(--color-bg-secondary, transparent); color: var(--color-text); cursor: pointer; }
    .choice:hover:not(:disabled) { border-color: var(--color-primary, currentColor); }
    .choice:disabled { opacity: .5; cursor: not-allowed; }
    .choice span, .note { color: var(--color-text-secondary); font-size: 13px; }
    .history { align-self: flex-end; font-size: 14px; color: var(--color-text-secondary); }
    .history:hover { color: var(--color-primary); }
    .badge { margin-left: 6px; padding: 0.1rem 0.4rem; border-radius: 999px; font-size: 0.68rem; font-style: normal; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; vertical-align: 2px; }
    .badge.new { background: color-mix(in srgb, var(--color-easy) 16%, transparent); color: var(--color-easy); }
    .badge.beta { background: color-mix(in srgb, var(--color-medium) 18%, transparent); color: var(--color-medium); }
</style>
