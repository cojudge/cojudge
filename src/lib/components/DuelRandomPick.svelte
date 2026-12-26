<script lang="ts">
    import { defaultPoints, levels, levelOf, type DuelCatalog, type PickRequest } from '$lib/duelPicks';

    export let catalog: DuelCatalog;
    export let excluded: string[];
    export let busy: boolean;
    export let add: (pick: PickRequest) => void;
    import { readSetup, remember } from '$lib/duelSetup';
    export let mode: string;
    const saved = readSetup(mode).filters;
    let set = saved?.set || '';
    let category = saved?.category || '';
    let difficulty: typeof levels[number] | '' = saved?.difficulty || '';
    let count = saved?.count || 1;
    let points = { ...defaultPoints, ...saved?.points };
    function validateFilters(items: DuelCatalog) {
        const selected = items.courses.find(item => item.id === set);
        if (!selected) set = '';
        if (selected ? !Object.hasOwn(selected.categories, category) : !items.problems.some(item => item.category === category)) category = '';
    }
    $: if (catalog.problems.length) validateFilters(catalog);
    $: if (catalog.problems.length) remember(mode, { filters: { set, category, difficulty, count, points } });

    $: course = catalog.courses.find(c => c.id === set);
    $: categories = course ? Object.keys(course.categories) :
        [...new Set(catalog.problems.flatMap(p => p.category ? [p.category] : []))].sort();
    $: members = course ? new Set(category ? course.categories[category] : Object.values(course.categories).flat()) : null;
    $: matches = catalog.problems.filter(p => {
        const level = levelOf(p.difficulty);
        return level && (!difficulty || level === difficulty) && !excluded.includes(p.id) &&
            (members ? members.has(p.id) : !category || p.category === category);
    });
    $: label = [course?.title || 'All problems', category.replaceAll('-', ' '), difficulty].filter(Boolean).join(' · ');
</script>

<form on:submit|preventDefault={() => add({ ids: matches.map(p => p.id), count, points: difficulty ? { [difficulty]: points[difficulty] } : points, label })}>
    <div class="fields">
        <label>Problem set
            <select bind:value={set} on:change={() => category = ''}>
                <option value="">All problems</option>
                {#each catalog.courses as c}<option value={c.id}>{c.title}</option>{/each}
            </select>
        </label>
        <label>Difficulty
            <select bind:value={difficulty}>
                <option value="">Any difficulty</option>
                {#each levels as level}<option>{level}</option>{/each}
            </select>
        </label>
        <label>Category
            <select bind:value={category}>
                <option value="">Any category</option>
                {#each categories as key}<option value={key}>{key.replaceAll('-', ' ')}</option>{/each}
            </select>
        </label>
    </div>
    <div class="fields">
        <label>Count<input type="number" min="1" max={Math.min(100, matches.length)} bind:value={count} required /></label>
        {#each levels as level}
            {@const disabled = difficulty !== '' && difficulty !== level}
            <label class:disabled>{level} pts
                <input type="number" min="1" max="1000000" bind:value={points[level]} {disabled} required />
            </label>
        {/each}
    </div>
    <div class="actions">
        <span aria-live="polite">
            {matches.length} matching {matches.length === 1 ? 'problem' : 'problems'} · Drawn at start
            {#if count && count === matches.length}
                <br />Every match will be included. Broaden the filters for a surprise.
            {/if}
        </span>
        <button disabled={busy || !count || count > matches.length}>Add random pick</button>
    </div>
</form>

<style>
    form { display: grid; gap: 14px; margin: 16px 0; }
    .fields, .actions { display: flex; gap: 12px; flex-wrap: wrap; }
    .actions { justify-content: space-between; align-items: center; }
    span, label { font-size: 14px; color: var(--color-text-secondary); }
    label { flex: 1 1 110px; display: grid; gap: 6px; min-width: 0; }
    input, select, button { border-radius: 8px; font: inherit; padding: 9px 10px; }
    input, select { min-width: 0; width: 100%; color: var(--color-text); border: 1px solid var(--color-border); background: var(--color-bg); }
    button { border: none; color: var(--color-primary-text); background: var(--color-primary); font-weight: 600; cursor: pointer; }
    .disabled, button:disabled { opacity: .5; cursor: default; }
</style>
