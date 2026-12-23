<script lang="ts">
    import { page } from '$app/stores';
    import Duel from '$lib/components/Duel.svelte';
    export let data;
</script>

<svelte:head><title>Duel · Cojudge</title></svelte:head>
{#if data.duelsEnabled}
    {#key $page.url.href}
        <Duel room={$page.params.id || ''} initial={$page.url.searchParams.get('problem') || ''} mode={$page.url.searchParams.get('practice') === '1' ? 'solo' : $page.url.searchParams.get('mode') || ''} />
    {/key}
{:else}
    <p>Duels are disabled on this server. <a href="/">Back to Cojudge</a></p>
{/if}
