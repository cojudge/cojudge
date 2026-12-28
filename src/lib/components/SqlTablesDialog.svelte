<script lang="ts">
    import { parseSqlInput, type SqlTableColumns } from '$lib/sqlInput';
    import SqlTable from './SqlTable.svelte';

    export let columns: SqlTableColumns;

    let dialog: HTMLDialogElement;
    let title = '';
    let result: ReturnType<typeof parseSqlInput> | null = null;

    export function show(raw: unknown, heading: string) {
        title = heading;
        result = parseSqlInput(raw, columns);
        dialog.showModal();
    }
</script>

<!-- Esc closes natively; a click on the dialog element itself is the backdrop. -->
<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
<dialog
    bind:this={dialog}
    aria-label={title}
    on:click={(e) => e.target === dialog && dialog.close()}
    on:close={() => (result = null)}
>
    <div class="content">
        <header>
            <h2>{title}</h2>
            <button type="button" class="close" aria-label="Close" on:click={() => dialog.close()}>✕</button>
        </header>
        <div class="body">
            {#if result && 'error' in result}
                <p class="error" role="alert">{result.error}</p>
            {:else if result}
                {#each result.tables as table (table.name)}
                    <SqlTable {table} name={table.name} />
                {/each}
            {/if}
        </div>
    </div>
</dialog>

<style>
    dialog {
        width: min(48rem, calc(100vw - 2rem));
        max-height: min(85vh, 56rem);
        margin: auto;
        padding: 0;
        border: 1px solid var(--color-border);
        border-radius: var(--border-radius-md);
        background: var(--color-bg);
        color: var(--color-text);
        overflow: hidden;
    }
    dialog::backdrop {
        background: rgba(0, 0, 0, 0.5);
    }
    .content {
        display: flex;
        flex-direction: column;
        max-height: inherit;
    }
    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0.75rem 1.25rem;
        border-bottom: 1px solid var(--color-border);
    }
    h2 {
        margin: 0;
        font-size: 1.1rem;
    }
    .close {
        padding: 0.35rem 0.6rem;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: var(--color-text-secondary);
        font-size: 1rem;
        cursor: pointer;
    }
    .close:hover {
        background: var(--color-surface-hover);
        color: var(--color-text);
    }
    .body {
        padding: 0.5rem 1.25rem 1rem;
        overflow-y: auto;
    }
    .error {
        color: var(--color-incorrect);
        overflow-wrap: anywhere;
    }
</style>
