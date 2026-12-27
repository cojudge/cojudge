<script lang="ts">
    import Tooltip from './Tooltip.svelte';
    import { remember } from '$lib/duelSetup';
    export let mode: string;
    import WhiteboardIcon from './WhiteboardIcon.svelte';
    import { onMount } from 'svelte';
    import { languageNames, runtimeSelection, type Engine, type RuntimeRow } from '$lib/duelRuntimes';

    const unlockHint = 'Under Guest access, check “Let guests run code without Docker” and confirm. Only do this for trusted guests.';

    export let room: string;
    export let busy: boolean;
    export let hint: string;
    let rows: RuntimeRow[] = [];
    let allowLocal = false;
    let checking = false;
    let failure = '';
    $: count = rows.filter(row => row.selected).length;
    $: hint = checking ? 'Checking runtimes…' : failure || (rows.some(row => row.unavailable)
        ? 'A selected engine is unavailable. Choose another engine or uncheck the language.'
        : !count ? 'Select at least one language to start.' : '');

    export function selection() {
        return runtimeSelection(rows);
    }

    export function engines() {
        return Object.fromEntries(rows.filter(row => row.selected).map(row => [row.language, row.selected]));
    }

    export async function refresh(target?: string, value?: Engine | null) {
        if (checking) return;
        checking = true;
        failure = '';
        try {
            const response = await fetch('/api/duel', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: target ? 'runtime' : 'runtimes', target, value,
                    id: room, token: sessionStorage.getItem('duel:' + room) })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Runtime check failed.');
            rows = data.rows;
            remember(mode, { engines: { ...data.engines, ...engines() } });
            allowLocal = data.allowLocal;
        } catch (err) {
            failure = err instanceof Error ? err.message : 'Runtime check failed. Try refreshing.';
        } finally {
            checking = false;
        }
    }

    onMount(() => { void refresh(); });
</script>

<header>
    <h2>Contest languages</h2>
    <button disabled={checking || busy} on:click={() => refresh()}>Refresh</button>
</header>
<p>Participants can use the checked languages. Each program runs on this computer with the selected engine.</p>
{#if rows.length}
    <div class="grid">
        {#each rows as row (row.language)}
            {@const plugin = allowLocal && row.plugin}
            <div class="runtime">
                <label>
                    <input type="checkbox" checked={!!row.selected || row.unavailable}
                        disabled={busy || checking || (!plugin && !row.docker && !row.unavailable)}
                        on:click|preventDefault={() => refresh(row.language, row.selected || row.unavailable ? null : plugin ? 'plugin' : 'docker')} />
                    {languageNames[row.language]}
                </label>
                <div class="engines">
                    {#each ['plugin', 'docker'] as engine}
                        {@const installed = engine === 'plugin' ? row.plugin : row.docker}
                        {@const locked = engine === 'plugin' && !allowLocal && installed}
                        {#if locked}
                            <Tooltip text={unlockHint} floating wrap>
                                <button class="locked" disabled aria-label={languageNames[row.language] + ' plugin, locked'} aria-describedby="guest-plugin-hint">
                                    Plugin <WhiteboardIcon name="lock" size={15} />
                                </button>
                            </Tooltip>
                        {:else}
                            <button aria-pressed={row.selected === engine}
                                aria-label={languageNames[row.language] + ' ' + engine}
                                disabled={busy || checking || !installed}
                                title={installed ? 'Detected' : 'Not detected'}
                                on:click={() => refresh(row.language, engine as Engine)}>
                                {engine === 'plugin' ? 'Plugin' : 'Docker'}{!installed ? ' –' : ''}
                            </button>
                        {/if}
                    {/each}
                </div>
            </div>
        {/each}
    </div>
    <p>“–” means no enabled plugin or pulled Docker image was detected.
        {#if !allowLocal}<span id="guest-plugin-hint">Locked plugins require permission under Guest access.</span>{/if}</p>
{/if}
<div role="status">
    <strong>{hint || count + (count === 1 ? ' language enabled' : ' languages enabled')}</strong>
    {#if !checking && !failure && rows.length && !rows.some(row => row.docker || (allowLocal && row.plugin))}
        <p>Start Docker and pull a language image{allowLocal ? ' or enable a runtime in Plugins' : ''}, then refresh.</p>
    {/if}
</div>

<style>
    header, .runtime, label, .engines { display: flex; align-items: center; gap: 8px; }
    header, .runtime { justify-content: space-between; }
    h2 { font-size: 18px; margin: 0; }
    p { font-size: 14px; color: var(--color-text-secondary); margin: 8px 0 12px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr)); gap: 0 24px; }
    .runtime { padding: 9px 0; border-top: 1px solid var(--color-border); flex-wrap: wrap; container-type: inline-size; }
    .engines { display: grid; grid-template-columns: repeat(2, 86px); margin-left: auto; }
    @container (max-width: 300px) {
        .engines { width: 100%; grid-template-columns: repeat(2, 1fr); }
    }
    input { accent-color: var(--color-primary); width: 16px; height: 16px; margin: 0; }
    label, strong { font-size: 14px; font-weight: 600; }
    button { background: var(--color-bg); color: inherit; border: 1px solid var(--color-border); border-radius: 6px; padding: 6px 10px; font-size: 13px; cursor: pointer; }
    button[aria-pressed=true] { color: var(--color-primary); border-color: currentColor; background: color-mix(in srgb, var(--color-primary) 12%, transparent); }
    .locked { width: 100%; display: flex; align-items: center; justify-content: center; gap: 4px; pointer-events: none; }
    .engines :global(.tooltip-container) { cursor: help; }
    button:disabled { opacity: .5; cursor: default; }
</style>
