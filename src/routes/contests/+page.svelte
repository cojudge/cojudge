<script lang="ts">
    import { page } from '$app/stores';
    import type { ContestRecord } from '$lib/server/duel';

    type Summary = { id: string; mode: string; host: string; startedAt: number; finishedAt: number; duration: number;
        winner: string | null; problems: number; players: number; top: { name: string; score: number } | null };
    const labels: Record<string, string> = { solo: 'Mock contest', duel: 'Duel', contest: 'Contest' };

    let list: Summary[] | null = null;
    let record: ContestRecord | null = null;
    let message = '';
    $: id = $page.url.searchParams.get('id');
    $: void load(id);

    async function load(id: string | null) {
        message = '';
        try {
            const response = await fetch('/api/contests' + (id ? '?id=' + encodeURIComponent(id) : ''));
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Could not load the history.');
            if (id) record = data; else { list = data; record = null; }
        } catch (e) { message = e instanceof Error ? e.message : 'Could not load the history.'; }
    }
    const when = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    function clock(seconds: number) {
        const mmss = [Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
        return seconds >= 3600 ? Math.floor(seconds / 3600) + ':' + mmss : mmss;
    }
    function cell(p: ContestRecord['players'][number], slug: string) {
        const wrong = p.wrong[slug] ?? 0;
        if (p.solved[slug] !== undefined) return '✓ ' + clock(p.solved[slug]) + (wrong ? ' (−' + wrong + ')' : '');
        return wrong ? '−' + wrong : '';
    }
    const result = (r: { mode: string; winner: string | null; players: unknown }) =>
        r.mode === 'solo' ? 'Practice' : r.winner ? r.winner + ' won' : 'No winner';
</script>

<svelte:head><title>Past contests · Cojudge</title></svelte:head>

<main>
    <nav>
        {#if record}<a href="/contests">← Past contests</a>{:else}<a href="/" data-sveltekit-reload>← Home</a>{/if}
        <span>Saved on this computer only</span>
    </nav>
    {#if message}<p role="alert">{message}</p>{/if}
    {#if record}
        <header>
            <h1>{labels[record.mode]} · {result(record)}</h1>
            <p class="sub">{when(record.finishedAt)} · {clock(Math.round((record.finishedAt - record.startedAt) / 1000))} of {clock(record.duration)}
                · hosted by {record.host}{record.mode === 'contest' && !record.hostCompetes ? ' (organizer)' : ''}{record.forfeited ? ` · ${record.forfeited} forfeited` : ''}</p>
        </header>
        {#if record.mode === 'solo' && record.players[0]}
            {@const me = record.players[0]}
            {@const solved = record.problems.filter(p => me.solved[p.slug] !== undefined).length}
            {@const attempted = record.problems.filter(p => me.solved[p.slug] === undefined && (me.wrong[p.slug] ?? 0) > 0).length}
            <section class="breakdown" aria-label="Result breakdown">
                <div class="ok"><b>{solved}</b><span>Solved</span></div>
                <div class="bad"><b>{attempted}</b><span>Attempted, not solved</span></div>
                <div><b>{record.problems.length - solved - attempted}</b><span>Not attempted</span></div>
            </section>
        {/if}
        <section>
            <h2>Final standings</h2>
            <div class="table"><table>
                <thead><tr><th>#</th><th class="name">Player</th><th>Pts</th>{#if record.mode === 'contest'}<th title="Minutes to each accepted solution plus {record.penaltyMinutes} per rejected submission">Penalty (min)</th>{/if}
                    {#each record.problems as p, i (p.slug)}<th title={p.title}>{String.fromCharCode(65 + i)}</th>{/each}</tr></thead>
                <tbody>
                    {#each record.players as p}
                        <tr class:left={p.left}><td>{p.rank}</td><td class="name">{p.name}{p.left ? ' · left' : ''}</td><td>{p.score}</td>
                            {#if record.mode === 'contest'}<td>{p.penalty}</td>{/if}
                            {#each record.problems as q (q.slug)}<td class:solved={p.solved[q.slug] !== undefined}>{cell(p, q.slug)}</td>{/each}</tr>
                    {/each}
                </tbody>
            </table></div>
        </section>
        <section>
            <h2>Problems</h2>
            {#each record.problems as p, i (p.slug)}
                <div class="row"><strong><span class="letter">{String.fromCharCode(65 + i)}</span>{p.title}</strong><span>{p.points} pts{#if record.mode === 'solo'} · {record.players[0]?.solved[p.slug] !== undefined ? '✓ solved' : (record.players[0]?.wrong[p.slug] ?? 0) > 0 ? `✗ ${record.players[0].wrong[p.slug]} wrong` : 'not attempted'}{:else} · {p.solvers} solved{/if}</span></div>
            {/each}
        </section>
    {:else if list}
        <header><h1>Past contests</h1>
            <p class="sub">Final standings of finished duels, contests and mock contests you hosted. Submitted code isn’t saved.</p></header>
        {#if !list.length}
            <section><p>No finished contests yet. Start one from <strong>Compete</strong> on the home page.</p></section>
        {:else}
            <section class="list">
                {#each list as c (c.id)}
                    <a class="item" href={'/contests?id=' + c.id}>
                        <div><strong>{labels[c.mode]} · {result(c)}</strong>
                            <span>{when(c.finishedAt)} · {c.players} player{c.players === 1 ? '' : 's'} · {c.problems} problem{c.problems === 1 ? '' : 's'}</span></div>
                        <span class="score">{c.top ? c.top.name + ' · ' + c.top.score + ' pts' : ''}</span>
                    </a>
                {/each}
            </section>
        {/if}
    {:else if !message}<p>Loading…</p>{/if}
</main>

<style>
    main { max-width: 860px; margin: 0 auto; padding: 20px 24px 32px; color: var(--color-text); font-size: 15px; }
    nav, .row, .item { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    nav { margin-bottom: 16px; font-weight: 600; }
    nav span, .sub, .row span, .item span { color: var(--color-text-secondary); }
    nav span { font-size: 13px; font-weight: 400; }
    a { color: inherit; }
    h1 { font-size: 22px; margin: 0; font-weight: 600; }
    h2 { font-size: 18px; font-weight: 600; margin: 0 0 8px; }
    .sub { margin: 4px 0 0; font-size: 14px; }
    section { padding: 16px 18px; border: 1px solid var(--color-border); border-radius: 12px; background: var(--color-surface); margin: 12px 0; }
    .row { padding: 10px 0; border-top: 1px solid var(--color-border); }
    .list { padding: 6px 18px; }
    .item { padding: 12px 0; text-decoration: none; border-top: 1px solid var(--color-border); }
    .item:first-child { border-top: 0; }
    .item:hover strong { color: var(--color-primary); }
    .item div { display: flex; flex-direction: column; gap: 3px; }
    .item span { font-size: 13px; }
    .score { white-space: nowrap; }
    .breakdown { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; text-align: center; }
    .breakdown div { display: flex; flex-direction: column; gap: 2px; }
    .breakdown b { font-size: 28px; }
    .breakdown span { font-size: 13px; color: var(--color-text-secondary); }
    .breakdown .ok b { color: color-mix(in srgb, var(--color-primary) 68%, var(--color-text)); }
    .breakdown .bad b { color: #c2410c; }
    .letter { display: inline-block; min-width: 1.6em; color: var(--color-text-secondary); }
    .table { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
    th, td { padding: 7px 8px; text-align: center; border-bottom: 1px solid var(--color-border); white-space: nowrap; }
    th { font-size: 12px; color: var(--color-text-secondary); font-weight: 600; }
    th.name, td.name { text-align: left; width: 100%; }
    tr.left td { opacity: .55; }
    td.solved { color: color-mix(in srgb, var(--color-primary) 68%, var(--color-text)); font-weight: 600; }
</style>
