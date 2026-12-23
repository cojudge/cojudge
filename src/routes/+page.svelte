<script lang="ts">
    import AppHome from './AppHome.svelte';
    import DemoLanding from '$lib/components/DemoLanding.svelte';

    let { data } = $props();
</script>

{#if data.showLanding}
    <DemoLanding downloads={data.downloads} />
{:else}
    <AppHome {data} />
{/if}
