<script lang="ts">
    export let seconds: number;
    export let pending = false;
    export let draft: number | undefined = undefined;
    export let save: ((value: number) => void) | undefined = undefined;
    let hours = Math.floor(seconds / 3600);
    let minutes = Math.floor(seconds % 3600 / 60);
    // Keep sub-minute precision for a lobby configured by the CLI.
    const showSeconds = seconds % 60 !== 0;
    let remainder = seconds % 60;
    $: total = (hours || 0) * 3600 + (minutes || 0) * 60 + (remainder || 0);
    $: valid = Number.isInteger(hours) && Number.isInteger(minutes) && hours >= 0 &&
        minutes >= 0 && minutes < 60 && Number.isInteger(remainder) && remainder >= 0 && remainder < 60 && total > 0 && total <= 86400;
    $: pending = !!save && total !== seconds;
    $: draft = valid ? total : undefined;
    $: if (!save) seconds = valid ? total : 0;
</script>

<div class="duration">
    <strong>Time limit</strong>
    <label><input aria-label="Hours" type="number" min="0" max="24" bind:value={hours} required /> hr</label>
    <label><input aria-label="Minutes" type="number" min="0" max="59" bind:value={minutes} required /> min</label>
    {#if showSeconds}
        <label><input aria-label="Seconds" type="number" min="0" max="59" bind:value={remainder} required /> sec</label>
    {/if}
    {#if save && total !== seconds}
        <button type="button" disabled={!valid} on:click={() => save?.(total)}>Apply</button>
    {/if}
    {#if !valid}<small>Choose {showSeconds ? '1 second' : '1 minute'} to 24 hours.</small>{/if}
</div>

<style>
    .duration, label { display: flex; align-items: center; gap: 8px; }
    .duration { flex-wrap: wrap; gap: 12px; }
    input, button { font: inherit; padding: 8px; border: 1px solid var(--color-border); border-radius: 8px; color: inherit; background: var(--color-bg); }
    input { width: 68px; }
    button { cursor: pointer; }
    small { flex-basis: 100%; color: var(--color-error, #c64e40); }
</style>
