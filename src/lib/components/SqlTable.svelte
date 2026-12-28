<script lang="ts">
    export let table: { columns: string[]; rows: (string | null)[][] };
    export let name = '';
</script>

{#if name}<span class="table-name">{name}</span>{/if}

<!-- svelte-ignore a11y-no-noninteractive-tabindex (keyboard scrolling for wide results) -->
<div class="sql-table" role="region" aria-label={name || 'Query result'} tabindex="0">
    <table>
        <thead>
            <tr>{#each table.columns as column}<th scope="col">{column}</th>{/each}</tr>
        </thead>
        <tbody>
            {#each table.rows as row}
                <tr>
                    {#each row as cell}
                        <td class:null={cell === null}>{cell === null ? 'NULL' : cell}</td>
                    {/each}
                </tr>
            {:else}
                <tr><td class="null" colspan={table.columns.length}>No rows</td></tr>
            {/each}
        </tbody>
    </table>
</div>
<span class="row-count">{table.rows.length} {table.rows.length === 1 ? 'row' : 'rows'}</span>

<style>
    .table-name {
        display: block;
        /* Padding, not margin: it must not collapse out from under the copy button. */
        padding: 0.6rem 0 0.5rem;
        font-family: var(--font-mono);
        font-size: 0.85rem;
        font-weight: 600;
        color: var(--color-text);
    }
    .sql-table {
        max-width: 100%;
        max-height: 20rem;
        overflow: auto;
        border: 1px solid var(--color-border);
        border-radius: 6px;
    }
    table {
        width: 100%;
        border-collapse: separate;
        border-spacing: 0;
        font-family: var(--font-mono);
        font-size: 0.85rem;
        color: var(--color-text);
    }
    th,
    td {
        padding: 0.4rem 0.75rem;
        text-align: left;
        white-space: pre;
        border-bottom: 1px solid var(--color-border);
    }
    /* Keep the last column clear of the copy button. */
    th:last-child,
    td:last-child {
        padding-right: 2.75rem;
    }
    th {
        position: sticky;
        top: 0;
        font-weight: 600;
        /* Opaque: rows scroll underneath. */
        background: linear-gradient(var(--color-second-bg), var(--color-second-bg)), var(--color-bg);
    }
    tbody tr:last-child td {
        border-bottom: none;
    }
    tbody tr:hover td {
        background: var(--color-surface-hover);
    }
    .null {
        color: var(--color-text-secondary);
        font-style: italic;
        opacity: 0.75;
    }
    .row-count {
        display: block;
        margin: 0.25rem 0 0.75rem;
        font-size: 0.75rem;
        color: var(--color-text-secondary);
    }
</style>
