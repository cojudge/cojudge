<script lang="ts">
    import { onDestroy } from 'svelte';
    export let example: { input: string; output: string };
    export let stdio = false;
    export let visible = false;
    onDestroy(() => clearTimeout(copiedExampleTimer));

    let copiedExampleKey: string | null = null;
    let copiedExampleTimer: ReturnType<typeof setTimeout> | undefined;
    async function copyExample(key: string, text: string) {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                // LAN guests can join over HTTP without the Clipboard API.
                const field = document.createElement('textarea');
                field.value = text;
                field.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
                document.body.append(field);
                try {
                    field.select();
                    if (!document.execCommand('copy')) throw new Error('Copy unavailable');
                } finally {
                    field.remove();
                }
            }
            copiedExampleKey = key;
            clearTimeout(copiedExampleTimer);
            copiedExampleTimer = setTimeout(() => (copiedExampleKey = null), 1500);
        } catch (err) {
            console.error('Failed to copy example', err);
        }
    }
</script>

{#each [['input', example.input], ['output', example.output]] as [kind, text]}
    <div class="example-block" class:stdio-example={stdio} class:visible>
        <pre class="example-{kind}">{text}</pre>
        <button
            type="button"
            class="example-copy-btn"
            class:copied={copiedExampleKey === kind}
            title={copiedExampleKey === kind ? 'Copied!' : `Copy ${kind}`}
            aria-label={`Copy ${kind}`}
            on:click={() => copyExample(kind, text)}
        >
            {#if copiedExampleKey === kind}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            {:else}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            {/if}
        </button>
    </div>
{/each}

<style>
    pre {
        background: var(--color-second-bg);
        color: var(--color-text);
        padding: var(--spacing-2);
        border-radius: 6px;
        overflow: auto;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, 'Roboto Mono', 'Courier New', monospace;
        font-size: 0.9rem;
        margin: var(--spacing-2) 0;
    }

    .example-block { position: relative; }
    .example-block pre { padding-right: 2.5rem; }
    .example-copy-btn {
        position: absolute;
        top: 6px;
        right: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 5px;
        border: 1px solid var(--color-border, rgba(127,127,127,0.3));
        border-radius: 6px;
        background: var(--color-bg, transparent);
        color: var(--color-text);
        cursor: pointer;
        opacity: 0;
        transition: opacity 0.15s;
    }
    .visible .example-copy-btn,
    .example-block:hover .example-copy-btn,
    .example-copy-btn:focus-visible,
    .example-copy-btn.copied { opacity: 1; }
    @media (hover: none) { .example-copy-btn { opacity: 0.7; } }
    .example-input::before { content: 'Input: '; font-weight: 700; }
    .example-output::before { content: 'Output: '; font-weight: 700; }
    /* stdio samples are multi-line: put the label on its own line. */
    .stdio-example .example-input::before,
    .stdio-example .example-output::before { display: block; }
</style>
