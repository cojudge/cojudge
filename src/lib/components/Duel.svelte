<script lang="ts">
    import Tooltip from './Tooltip.svelte';
    import { readSetup, remember, saveLobby } from '$lib/duelSetup';
    import { showAlert, showConfirm } from '$lib/dialogs';
    import DuelDuration from './DuelDuration.svelte';
    import DuelRandomPick from './DuelRandomPick.svelte';
    import type { DuelCatalog, PickRequest } from '$lib/duelPicks';
    import { onMount, tick } from 'svelte';
    import type { Duel } from '$lib/server/duel';
    import { isDesktopOrigin } from '$lib/desktopOrigin';

    import DuelRuntimes from './DuelRuntimes.svelte';
    let runtimeHint = 'Checking runtimes…';
    let runtimePanel: DuelRuntimes;
    import DuelEditor from './DuelEditor.svelte';
    let problem = '';
    let standings: HTMLDialogElement;
    let statementWidth = 40;
    let catalog: DuelCatalog = { problems: [], courses: [] };
    let pickMode = 'random';
    let timePending = false;
    let draftDuration: number | undefined;
    let catalogRequested = false;
    let judging = false;
    let addresses: string[] = [];
    let address = '127.0.0.1';
    export let room = '';
    export let initial = '';
    /** Mode for a new lobby: solo, duel or contest. */
    export let mode = '';

    let state: (ReturnType<Duel['state']> & { remoteGuest?: boolean }) | undefined;
    let name = '';
    let slug = '';
    let message = '';
    let busy = false;
    let invite = '';
    // Web host on localhost: invite links must use one of the server's network addresses instead.
    let lan: string[] = [];
    let lanHost = '';
    // The server has network addresses but listens on loopback only: other computers can't connect.
    let lanBlocked = false;
    const loopback = () => /^(localhost|127\.|\[::1\]$)/.test(location.hostname);
    const desktopOrigin = () => isDesktopOrigin(location, '__TAURI_INTERNALS__' in window);
    function lanInvite(ip: string) {
        lanHost = ip;
        invite = `${location.protocol}//${ip}${location.port ? ':' + location.port : ''}/duel/${room}`;
    }
    let copied = false;
    let copyTimer: ReturnType<typeof setTimeout>;
    let claim = '';
    const previous = new Set<string>();
    let dismiss: ReturnType<typeof setTimeout>;
    let polling = false;
    let expired = false;
    let generation = 0;
    $: host = state && state.you === state.host;
    // A contest host organizes from the standings dashboard unless they opted in to compete.
    $: organizer = contest && host && !state?.hostCompetes;
    $: guestCount = state ? state.players.filter(p => p.id !== state?.host).length : 0;
    $: contest = state?.mode === 'contest';
    $: me = state?.players.find(p => p.id === state?.you);
    $: noun = state?.practice ? 'mock contest' : contest ? 'contest' : 'duel';
    // Contest: each player solves independently. Duel: the first solve closes a problem.
    $: closed = (slug: string) => !!state && (state.exclusive
        ? !!state.problems.find(p => p.slug === slug)?.solvedBy
        : me?.solved[slug] !== undefined);
    // Set when the host removes this browser's seat; stops the join form from inviting them straight back.
    let removed = false;
    $: canJoin = !!state && !removed && !state.practice && !state.finished && !state.you && !state.locked &&
        state.players.length < state.capacity && !(state.mode === 'duel' && state.started);
    const confirmations: Record<string, { title: string; message: string; label: string }> = {
        end: { title: 'End duel now?', message: 'The duel finishes immediately and the winner is decided by the current scores.', label: 'End duel' },
        endContest: { title: 'End contest now?', message: 'The contest finishes immediately and the current standings become final.', label: 'End contest' },
        leaveContest: { title: 'Leave contest?', message: 'You keep your current standing but can’t submit again.', label: 'Leave contest' },
        finish: { title: 'Finish contest?', message: 'Your mock contest ends now with your current score.', label: 'Finish' },
        quit: { title: 'Forfeit duel?', message: 'Your opponent will be declared the winner. This cannot be undone.', label: 'Forfeit' },
        cancel: { title: 'Cancel lobby?', message: 'The lobby closes and the invite link stops working.', label: 'Cancel lobby' },
        leave: { title: 'Leave lobby?', message: 'Your seat is freed. You can rejoin with the invite link while the lobby is open.', label: 'Leave lobby' }
    };

    async function confirmAction(kind: string) {
        const action = kind === 'finish' || kind === 'endContest' ? 'end' : kind === 'leaveContest' ? 'quit' : kind;
        const { title, label } = confirmations[kind];
        const message = kind === 'cancel' && state?.practice ? 'The mock contest lobby closes.' : confirmations[kind].message;
        await confirmed(title, message, label, () => update(action));
    }

    async function toggleUnsandboxed(allow: boolean) {
        if (allow && !await showConfirm('Guest programs will run as you, with access to your files and network. Only allow trusted guests. This browser will keep this setting on for future rooms of this type until you turn it off.', {
            title: 'Run guest code without Docker?', confirmLabel: 'Allow', cancelLabel: 'Keep Docker only', tone: 'danger'
        })) return;
        await update('guest-local', '', allow ? 1 : 0);
    }

    async function claimedAlert(who: string, title: string) {
        if (standings?.open) standings.close(); // the app dialog can't sit above a native modal
        await showAlert(`${who} solved ${title} first, so this problem is closed. Pick another one from Standings.`, {
            title: `${who} claimed ${title}`, confirmLabel: 'Choose another problem'
        });
        if (state && !state.finished && standings && !standings.open) standings.showModal();
    }

    async function kick(id: string, name: string) {
        await confirmed('Remove ' + name + '?', name + ' leaves the ' + noun + ' and that seat can’t come back.' + (contest ? ' Lock joins to stop new players using the invite.' : ''), 'Remove', () => update('kick', id));
    }

    async function confirmed(title: string, message: string, label: string, run: () => unknown) {
        // Standings is a native modal in the top layer; the app dialog can't sit above it.
        const reopen = standings?.open;
        if (reopen) standings.close();
        const ok = await showConfirm(message, { title, confirmLabel: label, cancelLabel: 'Go back', tone: 'danger' });
        if (ok) void run();
        else if (reopen && state && !state.finished) standings.showModal();
    }
    $: editing = host && !state?.started && !state?.startsIn && !state?.finished;
    $: if (editing && state) remember(state.mode, { pickMode, address, lanHost });
    $: countdownMin = Math.floor((state?.countdown ?? 60) / 60);
    $: countdownSec = (state?.countdown ?? 60) % 60;
    function saveCountdown(min: number, sec: number) {
        const total = Math.max(0, Math.floor(min || 0)) * 60 + Math.max(0, Math.min(59, Math.floor(sec || 0)));
        if (total !== state?.countdown) void update('set-countdown', '', total);
    }
    $: totalProblems = state ? state.randomPicks.reduce((n, pick) => n + pick.count, state.problems.length + state.hiddenProblems) : 0;
    $: startHint = [
        runtimeHint,
        !state?.practice && guestCount < 1 && 'Waiting for another player to join.',
        !totalProblems && 'Add at least one problem.',
        timePending && 'Apply the time limit.',
        busy && 'Updating the lobby…'
    ].filter(Boolean).join(' ');
    $: current = state?.problems.find(p => p.slug === problem);
    $: result = state?.finished && !state.started ? 'Lobby cancelled' : state?.practice ? 'Contest complete'
        : state?.winner ? player(state, state.winner) + ' wins' : contest ? 'Final standings' : 'Draw';
    $: ranked = state ? [...state.players].sort((a, b) => a.rank - b.rank) : [];
    function cell(p: NonNullable<typeof state>['players'][number], slug: string) {
        const wrong = p.wrong[slug] ?? 0;
        if (p.solved[slug] !== undefined) return '✓ ' + clock(p.solved[slug]) + (wrong ? ' (−' + wrong + ')' : '');
        return wrong ? '−' + wrong : '';
    }

    function dismissStandings(event: MouseEvent) {
        // The backdrop and the dialog padding both target the dialog itself.
        if (!standings?.open || event.target !== standings) return;
        const { left, right, top, bottom } = standings.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
            standings.close();
        }
    }

    function loadCatalog() {
        if (catalogRequested) return;
        catalogRequested = true;
        fetch('/api/duel', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'catalog' })
        }).then(response => response.json()).then(items => {
            if (!items.problems) throw new Error();
            catalog = items;
        }).catch(() => { catalogRequested = false; message = 'Could not load the problem catalog.'; });
    }

    function player(s: NonNullable<typeof state>, id: string) {
        return s.players.find(p => p.id === id)?.name;
    }
    function clock(seconds: number) {
        const mmss = [Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
        return seconds >= 3600 ? Math.floor(seconds / 3600) + ':' + mmss : mmss;
    }
    async function update(action: string, target?: string, value?: number, pick?: PickRequest) {
        const poll = action === 'state';
        if (expired || busy || (poll && polling)) return;
        if (poll) polling = true;
        else busy = true;
        const request = ++generation;
        try {
            const token = sessionStorage.getItem('duel:' + room);
            const setup = action === 'create' ? readSetup(mode || 'duel') : undefined;
            const response = await fetch('/api/duel', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, address, setup, expectedRuntimes: action === 'start' ? runtimePanel?.selection() : undefined, id: room, token, slug: target, target, value, pick, name: name.trim() || setup?.hostName, mode: action === 'create' && mode || undefined })
            });
            const data = await response.json();
            if (request !== generation) return;
            if (response.status === 404 && (poll || action === 'cancel' || action === 'leave')) {
                expired = true;
                sessionStorage.removeItem('duel:' + room);
                return;
            }
            if (!response.ok) throw new Error(data.message || 'Room unavailable');
            if (data.token) sessionStorage.setItem('duel:' + data.id, data.token);
            if (data.setup) {
                if (action === 'cancel') {
                    data.setup.engines = { ...runtimePanel?.engines(), ...data.setup.engines };
                    if (timePending && draftDuration) data.setup.duration = draftDuration;
                    if (name.trim()) data.setup.hostName = name.trim();
                }
                saveLobby(data, action === 'cancel');
            }
            if (!state && data.you === data.host && action !== 'create') {
                const saved = readSetup(data.mode);
                pickMode = saved.pickMode === 'specific' ? 'specific' : 'random';
                if (saved.address && data.addresses?.includes(saved.address)) address = saved.address;
                if (saved.lanHost && data.lan?.includes(saved.lanHost)) lanInvite(saved.lanHost);
                if (sessionStorage.getItem('duel-skipped:' + room)) {
                    message = 'Some saved settings or problems are unavailable. Review the lobby before starting.';
                    sessionStorage.removeItem('duel-skipped:' + room);
                }
            }
            if (action === 'create') {
                location.replace('/duel/' + data.id);
                return;
            }
            if (data.left) {
                sessionStorage.removeItem('duel:' + room);
                name = '';
            }
            if (action === 'rename') name = '';
            if (action === 'add') slug = '';
            const next: NonNullable<typeof state> = data;
            for (const p of next.problems) {
                if (next.exclusive && p.solvedBy && !previous.has(p.slug)) {
                    if (state && problem) {
                        claim = player(next, p.solvedBy) + ' claimed ' + p.title + ' (+' + p.points + ')';
                        clearTimeout(dismiss);
                        dismiss = setTimeout(() => claim = '', 6000);
                        // Someone else took the problem this player is looking at: easy to miss, so say it loudly.
                        if (p.slug === problem && p.solvedBy !== next.you && !next.finished) void claimedAlert(player(next, p.solvedBy) ?? 'Your opponent', p.title);
                    }
                    previous.add(p.slug);
                }
            }
            const showResults = next.finished && !state?.finished && next.started && next.you;
            const organizing = next.mode === 'contest' && next.you === next.host && !next.hostCompetes;
            if (next.started && next.you && !problem && !organizing) {
                problem = next.problems[0].slug;
            }
            state = next;
            if (showResults) {
                await tick();
                if (standings && !standings.open) standings.showModal();
                standings?.scrollTo(0, 0);
            }
            if (next.you === next.host && !next.started && !next.finished) loadCatalog();
            lanBlocked = !!data.lanBlocked && !desktopOrigin() && loopback();
            if (data.lan?.length && !desktopOrigin() && loopback()) {
                lan = data.lan;
                if (!lan.includes(lanHost)) lanInvite(lan[0]);
            }
            if (data.addresses) {
                addresses = data.addresses;
                invite = data.invite || '';
            }
            if (action !== 'state') message = '';
        } catch (err) {
            if (action === 'start') void runtimePanel?.refresh();
            message = err instanceof Error ? err.message : 'Connection failed';
            if (/removed you/.test(message)) {
                // Drop the dead credentials and keep watching the scoreboard as a spectator.
                sessionStorage.removeItem('duel:' + room);
                sessionStorage.setItem('duel-removed:' + room, '1');
                removed = true;
                message = '';
                problem = '';
                standings?.open && standings.close();
            }
        } finally {
            if (poll) polling = false;
            else busy = false;
        }
    }

    onMount(() => {
        removed = !!room && sessionStorage.getItem('duel-removed:' + room) === '1';
        if (!room) { void update('create', initial); return; }
        if (!desktopOrigin()) {
            const link = new URL('/duel/' + room, location.origin);
            if (loopback()) link.hostname = 'guest.localhost';
            invite = link.href;
        }
        void update('state');
        const timer = setInterval(() => {
            if (!state?.finished && !(editing && document.activeElement?.matches('input[type=number]'))) void update('state');
        }, 1000);
        return () => {
            generation++;
            clearInterval(timer);
            clearTimeout(copyTimer);
            clearTimeout(dismiss);
        };
    });
</script>

<svelte:window on:click={dismissStandings} />

<main class:playing={!!current}>
    {#if expired}
        <h1>Room unavailable or expired</h1>
        <p role="alert">This room is no longer available. You don’t need to cancel it.</p>
        {#if state?.remoteGuest || location.hostname === 'guest.localhost'}
            <p>You can close this invite window.</p>
        {:else}
            <button class="home" on:click={() => location.replace('/')}>Back to home</button>
        {/if}
    {:else if current && state?.you}
        <nav>
            <button class="quiet" on:click={() => standings.showModal()}>{state.practice ? 'Problems' : 'Standings'}</button>
            <!-- Status lives in the top bar so the workspace below never shifts. -->
            <span class="bar-status" role="status">{#if me?.left}You left this contest. Your standing is kept.
                {:else if closed(current.slug)}{state.practice ? 'Solved. Open Problems to choose another.' : !state.exclusive ? 'Solved. Open Standings to choose another.' :
                    player(state, current.solvedBy ?? '') + ' claimed this problem. Open Standings to choose another.'}
                {:else if claim}{claim}{/if}</span>
            {#if state.practice}
                <strong class="total">Score: {state.players[0].score} pts</strong>
            {:else if contest && me}
                <strong class="total">Rank #{me.rank} of {state.players.length} · {me.score} pts</strong>
            {:else}
                <strong class="total">{state.players.map(p => p.name + ' ' + p.score).join('  ·  ')}</strong>
            {/if}
            {#if state.finished}
                <strong>{result}</strong>
            {:else}
                <strong class="clock" class:hours={state.duration >= 3600}>{clock(state.remaining)}</strong>
            {/if}
        </nav>
        {#if message}<p role="alert">{message}</p>{/if}
        {#key current.slug}
            <DuelEditor bind:statementWidth bind:judging {room} player={state.you} slug={current.slug} title={current.title} points={current.points} solved={closed(current.slug)} locked={state.finished || !!me?.left || closed(current.slug)} />
        {/key}
        <dialog aria-label={state.practice ? 'Problems' : 'Standings'} bind:this={standings}>
            {@render board()}
        </dialog>
    {:else}
        {@render board()}
    {/if}
</main>

{#snippet board()}
    {#if editing}
        <datalist id="duel-problems">
            {#each catalog.problems as item}<option value={item.id}>{item.title}</option>{/each}
        </datalist>
    {/if}
    {#if current}
        <nav><strong>{state?.practice ? 'Problems' : 'Standings'}</strong><button class="quiet" on:click={() => standings.close()}>Close</button></nav>
    {/if}
    <header>
        <div>
            <h1>{state?.finished ? result : state?.startsIn ? (contest ? 'Contest' : 'Duel') + ' starting…' : state?.practice ? 'Mock contest' : state?.started ? (contest ? 'Contest' : 'Duel') + ' in progress' : room && state ? (contest ? 'Contest' : 'Duel') + ' lobby' : 'Opening lobby…'}</h1>
            {#if state?.finished && state.started && !state.practice}
                {#if state.endedByHost}
                    <p class="early-end">The host ended this {noun} early.</p>
                {/if}
                <p class="sub">Duration <b>{clock(state.elapsed)}</b> · Time limit <b>{clock(state.duration)}</b></p>
            {/if}
            {#if state && !current && !state.finished && !state.started && !state.startsIn}
                <p class="sub">{state?.practice ? 'Solve against the clock on your own. Regular progress stays unchanged.'
                    : contest ? `Everyone can solve every problem. Ranked by points, then penalty time (solve time + ${state?.penaltyMinutes} min per rejected submission).`
                    : 'First accepted solution claims the points. Highest score when time runs out wins.'}</p>
            {/if}
        </div>
        {#if state && !state.finished && !editing}<div class="timer"><span>{state.started ? 'Time left' : 'Time limit'}</span><b>{clock(state.remaining)}</b></div>{/if}
    </header>
    {#if state?.startsIn && !state.finished}
        <section class="countdown" role="status">
            <span>Starting in</span><b>{clock(state.startsIn)}</b>
            <span>{state.you && !organizer ? 'Get ready — the first problem opens automatically.' : 'The clock starts automatically.'}</span>
        </section>
    {/if}
    {#if message}<p role="alert">{message}</p>{/if}
    {#if !room && message}
        <button on:click={() => update('create')}>Open empty lobby</button>
    {:else if canJoin && state}
        <section>
            <h2>{contest ? 'Join the contest' : 'Take the guest seat'}</h2>
            <p>Play only with someone you trust. The host’s server runs the code you submit.</p>
            <form on:submit|preventDefault={() => update('join')}>
                <input aria-label="Display name" placeholder="Display name (optional)" maxlength="32" bind:value={name} />
                <button disabled={busy}>{contest ? 'Join contest' : 'Join duel'}</button>
            </form>
        </section>
    {/if}
    {#if state}
        {#if state.practice}
            {#if state.started}
                <section class="line controls">
                    <b>{state.players[0].score} pts</b>
                    <strong>{state.problems.filter(p => p.solvedBy).length} / {totalProblems} solved</strong>
                    <span>{clock(state.elapsed)} elapsed</span>
                </section>
                {#if state.finished && me}
                    {@const solved = state.problems.filter(p => me.solved[p.slug] !== undefined).length}
                    {@const attempted = state.problems.filter(p => me.solved[p.slug] === undefined && (me.wrong[p.slug] ?? 0) > 0).length}
                    <section class="breakdown" aria-label="Result breakdown">
                        <div class="ok"><b>{solved}</b><span>Solved</span></div>
                        <div class="bad"><b>{attempted}</b><span>Attempted, not solved</span></div>
                        <div><b>{state.problems.length - solved - attempted}</b><span>Not attempted</span></div>
                    </section>
                {/if}
            {/if}
        {:else if contest}
            <section class="standings" class:lobby={!state.started}>
                <div class="line">
                    <h2>{state.started ? 'Standings' : 'Players'} <em>{state.players.length} / {state.capacity}</em></h2>
                    {#if host && !state.finished}
                        <button class="quiet" disabled={busy} on:click={() => update(state?.locked ? 'unlock' : 'lock')}>
                            {state.locked ? 'Unlock joins' : 'Lock joins'}</button>
                    {:else if state.locked}<span>Joins locked</span>{/if}
                </div>
                <div class="table">
                    <table>
                        <thead><tr>
                            <th>#</th><th class="name">Player</th><th>Pts</th><th title="Minutes to each accepted solution plus {state.penaltyMinutes} per rejected submission">Penalty (min)</th>
                            {#if state.started}{#each state.problems as p, i (p.slug)}<th title={p.title}>{String.fromCharCode(65 + i)}</th>{/each}{/if}
                            {#if host && !state.finished}<th></th>{/if}
                        </tr></thead>
                        <tbody>
                            {#each ranked as p (p.id)}
                                <tr class:you={p.id === state.you} class:left={p.left}>
                                    <td>{state.started ? p.rank : ''}</td>
                                    <td class="name">{p.name}{p.id === state.you ? ' · you' : p.id === state.host ? ' · host' : ''}{p.left ? ' · left' : ''}</td>
                                    <td>{p.score}</td>
                                    <td>{p.penalty}</td>
                                    {#if state.started}{#each state.problems as q (q.slug)}<td class:solved={p.solved[q.slug] !== undefined}>{cell(p, q.slug)}</td>{/each}{/if}
                                    {#if host && !state.finished}
                                        <td>{#if p.id !== state.host}<button class="quiet kick" disabled={busy} on:click={() => kick(p.id, p.name)}>Remove</button>{/if}</td>
                                    {/if}
                                </tr>
                            {/each}
                        </tbody>
                    </table>
                    {#if !state.players.length}<p>No players yet.{host ? ' Share the invite link below.' : ''}</p>{/if}
                    {#if state.started}
                        <p class="legend">Ties on points go to the lower penalty: minutes from the start to each accepted solution, plus {state.penaltyMinutes} per rejected submission on problems you solved.</p>
                    {/if}
                </div>
                {#if organizer && state.started && !state.finished && invite && !state.locked}
                    <p class="late">Late joins are open: <code>{invite}</code></p>
                {/if}
            </section>
        {:else}
            <div class="scores">
                {#each [state.players[0], state.players[1]] as p, i}
                    <section class:guest={i === 1}>
                        <small>{i ? 'GUEST' : 'HOST'} {p && p.id === state.you ? ' · YOU' : ''}</small>
                        <div class="line"><h2>{p?.name || (state.finished ? 'No guest' : 'Waiting for guest…')}</h2><b>{p?.score ?? '–'} <em>pts</em></b></div>
                        {#if i === 1 && p && editing}<button class="quiet kick" disabled={busy} on:click={() => kick(p.id, p.name)}>Remove</button>{/if}
                    </section>
                {/each}
            </div>
        {/if}
        {#if host && !state.practice && !state.finished}
            <section>
                <h2>Guest access</h2>
                <p>Share only on a trusted private network. Guest code runs in Docker on this computer unless you allow otherwise below. Your practice server stays private.</p>
                {#if addresses.length && invite}
                    <button class="quiet" on:click={() => update('unshare')}>Stop sharing</button>
                {:else if addresses.length}
                    <div class="line">
                        <select aria-label="Network interface" bind:value={address}>
                            {#each addresses as ip}<option value={ip}>{ip === '127.0.0.1' ? 'This computer only' : ip}</option>{/each}
                        </select>
                        <button disabled={busy} on:click={() => update('share')}>Create invite</button>
                    </div>
                {/if}
                <label class="compete unsafe"><input type="checkbox" checked={state.guestsUnsandboxed} disabled={busy}
                    on:click|preventDefault={() => toggleUnsandboxed(!state?.guestsUnsandboxed)} />
                    <strong>Let guests run code without Docker</strong>
                    <span>Guest code runs as you and can access your files.</span></label>
            </section>
        {/if}
        {#if editing}
            <section>
                {#key state.guestsUnsandboxed}
                    <DuelRuntimes {room} mode={state.mode} bind:this={runtimePanel} bind:hint={runtimeHint} {busy} />
                {/key}
            </section>
            <section>
                {#if !state.practice}
                <form on:submit|preventDefault={() => update('rename')}>
                    <label for="host-name">Display name</label>
                    <input id="host-name" placeholder={state.hostName} maxlength="32" bind:value={name} />
                    <button class="quiet" disabled={busy || !name.trim()}>Save name</button>
                </form>
                {/if}
                {#if invite && !state.practice}
                <label for="invite">Invite link{#if lan.length > 1}
                    <select class="lan" aria-label="Network address" value={lanHost} on:change={e => lanInvite(e.currentTarget.value)}>
                        {#each lan as ip}<option value={ip}>{ip}</option>{/each}
                    </select>{/if}</label>
                <div class="line">
                    <input id="invite" readonly value={invite} on:click={e => e.currentTarget.select()} />
                    <button class="quiet copy" on:click={async () => {
                        try {
                            await navigator.clipboard.writeText(invite);
                            copied = true;
                            clearTimeout(copyTimer);
                            copyTimer = setTimeout(() => copied = false, 1000);
                        }
                        catch { message = 'Select the invite link and copy it manually.'; }
                    }}>{copied ? 'Copied' : 'Copy link'}</button>
                </div>
                {#if lanBlocked}
                    <p class="hint warn">Only this computer can open this link: the server isn’t accepting network connections.
                        To let other computers join, restart it with <code>COJUDGE_DUELS=1 HOST=0.0.0.0 node build</code>
                        (the desktop app’s <code>desktop:dev</code> listens on this computer only; packaged builds use “Guest access → Create invite”).</p>
                {:else if lan.length}
                    <p class="hint">Players on other computers open this link. If it doesn’t load for them, allow port {location.port || 80} through this computer’s firewall.</p>
                {/if}
                {/if}
                {#if contest}
                    <label class="compete"><input type="checkbox" checked={state.hostCompetes} disabled={busy}
                        on:change={e => update('compete', '', e.currentTarget.checked ? 1 : 0)} />
                        I’m also competing <span>— otherwise you run the contest from the standings dashboard</span></label>
                {/if}
                <div class="line controls">
                    <div class="limits">
                        {#key state.duration}
                            <DuelDuration seconds={state.duration} bind:pending={timePending} bind:draft={draftDuration} save={seconds => update('set-timelimit', '', seconds)} />
                        {/key}
                        {#if !state.practice}
                            {#key state.countdown}
                                <div class="countdown-input">
                                    <strong>Countdown</strong>
                                    <label><input type="number" min="0" max="60" aria-label="Countdown minutes" value={countdownMin}
                                        on:change={e => saveCountdown(e.currentTarget.valueAsNumber, countdownSec)} /> min</label>
                                    <label><input type="number" min="0" max="59" aria-label="Countdown seconds" value={countdownSec}
                                        on:change={e => saveCountdown(countdownMin, e.currentTarget.valueAsNumber)} /> sec</label>
                                </div>
                            {/key}
                        {/if}
                    </div>
                    {#if startHint}
                        <div class="start-hint">
                            <Tooltip text={startHint}>
                                <span id="duel-start-hint" hidden>{startHint}</span>
                                <button disabled aria-describedby="duel-start-hint">{state.practice || contest ? 'Start contest' : 'Start duel'}</button>
                            </Tooltip>
                        </div>
                    {:else}
                        <button on:click={() => update('start')}>{state.practice || contest ? 'Start contest' : 'Start duel'}</button>
                    {/if}
                </div>
            </section>
        {:else if state.finished}
            {#if state.forfeited}<p>{player(state, state.forfeited)} forfeited.</p>{/if}
        {:else if !state.you && !canJoin}
            <p>{removed ? 'The host removed you from this contest. ' : state.locked ? 'The host locked this contest. ' : contest ? 'This contest is full. ' : 'Both seats are taken. '}You’re watching the scoreboard.</p>
        {:else if !state.started && !state.startsIn && state.you}
            <p>Waiting for the host to start…</p>
        {/if}
        <section>
            <div class="line">
                <h2>Problems</h2>
                {#if editing}
                    <select aria-label="Problem selection" bind:value={pickMode}>
                        <option value="random">Random pick</option>
                        <option value="specific">Specific problem</option>
                    </select>
                {:else if contest && me}
                    <span>{Object.keys(me.solved).length} / {totalProblems} solved</span>
                {:else if state.exclusive}
                    <span>{state.problems.filter(p => p.solvedBy).length} / {totalProblems} claimed</span>
                {/if}
            </div>
            {#if editing && pickMode === 'random'}
                <DuelRandomPick mode={state.mode} {catalog} {busy} excluded={state.problems.map(p => p.slug)}
                    add={pick => update('add-random', undefined, undefined, pick)} />
            {:else if editing}
                <form on:submit|preventDefault={() => update('add', slug.trim())}>
                    <input list="duel-problems" aria-label="Problem slug" placeholder="Problem slug, e.g. two-sum" bind:value={slug} required />
                    <button class="quiet" disabled={busy}>Add problem</button>
                </form>
            {/if}
            {#each state.randomPicks as pick (pick.id)}
                <div class="row">
                    <div>
                        <strong>{pick.count} × Random · {pick.label}</strong>
                        <div><span>{Object.entries(pick.points).map(([level, score]) => level + ' ' + score).join(' · ')} pts</span></div>
                    </div>
                    {#if editing}
                        <button class="quiet" disabled={busy} on:click={() => update('remove-random', pick.id)}>Remove</button>
                    {:else}<span>Revealed at start</span>{/if}
                </div>
            {/each}
            {#if state.hiddenProblems}
                <div class="row"><strong>{state.hiddenProblems} problem{state.hiddenProblems === 1 ? '' : 's'}</strong><span>Revealed when the clock starts</span></div>
            {/if}
            {#each state.problems as p (p.slug)}
                <div class="row">
                    <strong>{p.title}</strong>
                    {#if editing}
                        <label><input aria-label={'Points for ' + p.slug} type="number" min="1" max="1000000" value={p.points}
                            on:change={e => update('set', p.slug, e.currentTarget.valueAsNumber)} /> pts</label>
                        <button class="quiet" on:click={() => update('remove', p.slug)}>Remove</button>
                    {:else}
                        <span>{p.points} pts{contest && state.started ? ' · ' + p.solvers + ' solved' : ''}</span>
                        {#if closed(p.slug)}<strong class="solved">✓ {state.exclusive ? player(state, p.solvedBy ?? '') : 'Solved'}</strong>
                        {:else if state.started && !state.finished && me && !me.left}
                            <button disabled={judging && problem !== p.slug} on:click={() => {
                                standings.close();
                                problem = p.slug;
                                claim = '';
                            }}>{problem === p.slug ? 'Resume' : 'Solve →'}</button>
                        {:else if state.finished && me && !state.exclusive}
                            {#if (me.wrong[p.slug] ?? 0) > 0}<span class="attempted">✗ {me.wrong[p.slug]} wrong</span>{:else}<span>Not attempted</span>{/if}
                        {:else if !organizer && (state.you || !state.started)}<span>{state.started ? (state.exclusive ? 'Unclaimed' : 'Unsolved') : 'Ready'}</span>{/if}
                    {/if}
                </div>
            {/each}
            {#if !totalProblems}<p>No problems added yet.</p>{/if}
        </section>
        {#if !state.practice}<footer>{contest ? 'Contest' : 'Duel'} ID &nbsp; {room}</footer>{/if}
        {#if state.finished}
            {#if !host}
                <p>You can close this invite window to leave the session.</p>
            {:else}
                <button class="home" on:click={() => location.replace('/')}>Back to home</button>
                {#if host && state.started}<a class="history" href={'/contests?id=' + room} data-sveltekit-reload>View in Past contests →</a>{/if}
            {/if}
        {:else if state.you}
            <div class="line controls">
                {#if state.started}
                    {#if host}<button class="quiet" on:click={() => confirmAction(state?.practice ? 'finish' : contest ? 'endContest' : 'end')}>{state.practice ? 'Finish contest' : contest ? 'End contest' : 'End duel'}</button>
                    {/if}
                    {#if contest}{#if !host && !me?.left}<button class="quiet" on:click={() => confirmAction('leaveContest')}>Leave contest</button>{/if}
                    {:else if !state.practice}<button class="quiet" on:click={() => confirmAction('quit')}>Forfeit</button>{/if}
                {:else}
                    <button class="quiet" on:click={() => confirmAction(host ? 'cancel' : 'leave')}>
                        {host ? 'Cancel lobby' : 'Leave lobby'}
                    </button>
                {/if}
            </div>
        {/if}
    {/if}
{/snippet}

<style>
    main { max-width: 860px; margin: 0 auto; padding: 20px 24px 32px; color: var(--color-text); font-size: 15px; }
    nav, header, .line, form, .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    nav, footer, p, span, em { color: var(--color-text-secondary); }
    nav { margin-bottom: 16px; font-weight: 600; }
    small, nav span { font-size: 11px; letter-spacing: .13em; font-weight: 700; }
    small, .solved { color: color-mix(in srgb, var(--color-primary) 68%, var(--color-text)); }
    .guest small { color: #8985ee; }
    h1, h2, b, strong { overflow-wrap: anywhere; line-height: 1.2; }
    h1 { font-size: 22px; margin: 0; font-weight: 600; }
    header { align-items: flex-start; margin-bottom: 4px; }
    .early-end { margin: 8px 0 0; color: var(--color-text); font-weight: 600; border-left: 3px solid var(--color-primary); padding-left: 10px; }
    .sub b { font-size: inherit; font-variant-numeric: tabular-nums; }
    .sub { margin: 4px 0 0; font-size: 14px; }
    h2 { font-size: 20px; font-weight: 600; margin: 0; }
    b { font-size: 32px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    em { font-size: 14px; font-style: normal; }
    .timer { display: flex; align-items: baseline; gap: 8px; flex: none; white-space: nowrap; }
    header > div:first-child { flex: 1 1 auto; min-width: 0; }
    .timer span { font-size: 13px; }
    .timer b { font-size: 22px; }
    .clock, .timer b { font-family: ui-monospace, monospace; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .clock { min-width: 5ch; text-align: right; }
    .clock.hours { min-width: 8ch; }
    /* The monospace clock has different font metrics; line up text baselines, not boxes. */
    main.playing > nav { align-items: baseline; }
    .bar-status { flex: 1 1 auto; min-width: 0; margin-left: 4px; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    p, form, .controls { margin: 14px 0; }
    section { padding: 16px 18px; border: 1px solid var(--color-border); border-radius: 12px; background: var(--color-surface); margin: 12px 0; }
    .scores { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    .kick { margin-top: 8px; padding: 4px 10px; font-size: 13px; }
    .standings .table { overflow: auto; margin-top: 10px; }
    /* Fixed height in the lobby so joining players don't push the rest of the page down. */
    .standings.lobby .table { height: 15rem; }
    .standings .table { max-height: 50vh; }
    .standings thead th { position: sticky; top: 0; background: var(--color-surface); }
    .countdown { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
    .countdown b { font-size: 34px; font-family: ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    .limits { display: flex; flex-direction: column; gap: 10px; }
    /* Same label column and field spacing as DuelDuration, so the two rows line up. */
    .countdown-input, .countdown-input label { display: flex; align-items: center; gap: 8px; }
    .countdown-input { gap: 12px; }
    .countdown-input strong, .limits :global(.duration > strong) { min-width: 6.5em; }
    .countdown-input label, .limits :global(.duration > label) { min-width: 108px; }
    .countdown-input input[type=number] { width: 68px; flex: none; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
    th, td { padding: 7px 8px; text-align: center; border-bottom: 1px solid var(--color-border); white-space: nowrap; }
    th { font-size: 12px; color: var(--color-text-secondary); font-weight: 600; }
    th.name, td.name { text-align: left; width: 100%; }
    tr.you td { background: color-mix(in srgb, var(--color-primary) 8%, transparent); }
    tr.left td { opacity: .55; }
    td.solved { color: color-mix(in srgb, var(--color-primary) 68%, var(--color-text)); font-weight: 600; }
    td .kick { margin: 0; }
    .compete { display: flex; align-items: center; justify-content: flex-start; gap: 8px; margin: 12px 0 4px; font-weight: 600; }
    .compete input { flex: none; width: 16px; height: 16px; padding: 0; margin: 0; }
    .compete.unsafe { margin-top: 14px; display: grid; grid-template-columns: auto 1fr; }
    .unsafe strong { font: inherit; }
    .unsafe span { grid-column: 2; }
    @media (min-width: 840px) {
        .compete.unsafe { grid-template-columns: auto max-content 1fr; }
        .unsafe span { grid-column: 3; }
    }
    .compete span { font-weight: 400; color: var(--color-text-secondary); font-size: 14px; }
    .late { font-size: 14px; margin: 10px 0 0; }
    .hint { font-size: 13px; margin: 6px 0 0; }
    .hint.warn { color: #c2410c; }
    .legend { font-size: 13px; margin: 8px 0 0; color: var(--color-text-secondary); }
    select.lan { margin-left: 8px; font-size: 13px; padding: 2px 6px; }
    .breakdown { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; text-align: center; }
    .breakdown div { display: flex; flex-direction: column; gap: 2px; }
    .breakdown b { font-size: 28px; }
    .breakdown span { font-size: 13px; color: var(--color-text-secondary); }
    .breakdown .ok b { color: color-mix(in srgb, var(--color-primary) 68%, var(--color-text)); }
    .breakdown .bad b, .attempted { color: #c2410c; }
    .history { display: block; text-align: center; margin-top: 10px; font-size: 14px; color: var(--color-text-secondary); }
    .late code { user-select: all; }
    .scores section { margin: 10px 0 0; }
    .line { margin-top: 6px; }
    .controls { flex-wrap: wrap; }
    .row { border-top: 1px solid var(--color-border); margin-top: 16px; padding-top: 16px; }
    .row > :first-child { flex: 1; }
    .row > :last-child { min-width: 100px; text-align: center; }
    input, button { font: inherit; border-radius: 8px; padding: 9px 14px; }
    input, .quiet { background: var(--color-bg); border: 1px solid var(--color-border); color: inherit; }
    input { min-width: 0; flex: 1; }
    input[type=number] { width: 100px; }
    button { background: var(--color-primary); color: var(--color-primary-text); font-weight: 600; cursor: pointer; }
    .home { width: 100%; margin-top: 16px; }
    .practice { display: inline-flex; align-items: center; gap: 8px; margin-top: 16px; cursor: pointer; font-weight: 600; }
    .practice input { width: 18px; height: 18px; accent-color: var(--color-primary); }
    .start-hint button { pointer-events: none; }
    .start-hint :global(.tooltip-box) {
        width: max-content;
        max-width: min(240px, 80vw);
        white-space: normal;
        left: auto;
        right: 0;
        transform: none;
    }
    button:disabled { opacity: .5; cursor: default; }
    footer { font-size: 12px; overflow-wrap: anywhere; }
    main.playing {
        position: fixed;
        inset: var(--titlebar-height, 0px) 0 0;
        max-width: none;
        padding: 10px 14px 14px;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }
    .total { margin-left: auto; }
    /* Fixed width so the invite input doesn't shift between 'Copy link' and 'Copied'. */
    .copy { flex: none; min-width: 7.5em; }
    dialog {
        margin: auto;
        width: min(820px, 94vw);
        max-height: 90dvh;
        overflow: auto;
        padding: 0 22px 22px;
        border: 1px solid var(--color-border);
        border-radius: 16px;
        background: var(--color-bg);
        color: inherit;
    }
    dialog::backdrop { background: rgb(0 0 0 / .48); }
    dialog nav { position: sticky; top: 0; background: var(--color-bg); padding: 14px 0; }
    .playing nav { margin-bottom: 12px; flex-wrap: wrap; }
    select { padding: 9px; background: var(--color-bg); color: inherit; border: 1px solid var(--color-border); border-radius: 8px; }
    [role=alert] { color: #e26b59; }
    @media(max-width: 640px) {
        main { padding: 20px 14px; }
        section { padding: 14px; }
        .scores { gap: 8px; }
        .scores .line, form, .row { flex-wrap: wrap; }
        .row > :first-child { flex-basis: 100%; }
        h2 { font-size: 17px; }
        b { font-size: 24px; }
        form input { flex-basis: 100%; }
    }
</style>
