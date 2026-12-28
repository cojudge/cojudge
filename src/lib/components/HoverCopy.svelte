<script lang="ts">
    /**
     * Wraps an input/output block with a copy button in the top-right corner
     * that appears on hover (same look as the problem statement examples).
     */
    export let text: string | null | undefined = '';
    export let label = 'Copy';
    /** Adds a "View" button next to the copy button. */
    export let onView: (() => void) | null = null;

    let copied = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function copy() {
        try {
            await navigator.clipboard.writeText(text ?? '');
            copied = true;
            clearTimeout(timer);
            timer = setTimeout(() => (copied = false), 1500);
        } catch (err) {
            console.error('Copy failed', err);
        }
    }
</script>

<div class="hover-copy" class:viewable={onView !== null}>
    <slot />
    {#if onView}
        <button type="button" class="hover-view-btn" title="View as tables" on:click={onView}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 10v10" /></svg>
            View
        </button>
    {/if}
    <button
        type="button"
        class="hover-copy-btn"
        class:copied
        title={copied ? 'Copied!' : label}
        aria-label={label}
        on:click={copy}
    >
        {#if copied}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        {:else}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
        {/if}
    </button>
</div>

<style>
    .hover-copy {
        position: relative;
    }
    /* Keep text clear of the button. */
    .hover-copy :global(pre),
    .hover-copy :global(textarea) {
        padding-right: 2.5rem;
    }
    .viewable :global(textarea) {
        padding-right: 7.5rem;
    }
    .hover-view-btn {
        position: absolute;
        top: 6px;
        right: 40px;
        display: flex;
        align-items: center;
        gap: 5px;
        height: 26px;
        padding: 0 8px;
        border: 1px solid var(--color-border, rgba(127, 127, 127, 0.3));
        border-radius: 6px;
        background: var(--color-bg, transparent);
        color: var(--color-text);
        font-size: 0.75rem;
        cursor: pointer;
        z-index: 1;
    }
    .hover-view-btn:hover {
        border-color: var(--color-text-secondary);
    }
    .hover-copy-btn {
        position: absolute;
        top: 6px;
        right: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 5px;
        border: 1px solid var(--color-border, rgba(127, 127, 127, 0.3));
        border-radius: 6px;
        background: var(--color-bg, transparent);
        color: var(--color-text);
        cursor: pointer;
        z-index: 1;
    }
    .hover-view-btn,
    .hover-copy-btn {
        opacity: 0;
        transition: opacity 0.15s;
    }
    .hover-copy:hover .hover-view-btn,
    .hover-view-btn:focus-visible,
    .hover-copy:hover .hover-copy-btn,
    .hover-copy-btn:focus-visible,
    .hover-copy-btn.copied {
        opacity: 1;
    }
    @media (hover: none) and (pointer: coarse) {
        .hover-view-btn,
        .hover-copy-btn {
            opacity: 0.7;
        }
    }
</style>
