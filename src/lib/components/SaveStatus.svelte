<script lang="ts">
    import { saveStatus } from '$lib/stores/saveStatus';
    import { fade } from 'svelte/transition';
    import Tooltip from "./Tooltip.svelte";

    const labels = { saving: 'Saving', saved: 'Saved', failed: 'Not saved' };
    const hints = {
        saving: 'Saving to local storage',
        saved: 'Saved to local storage',
        failed: 'Browser storage is full. Recent changes will be lost when you close or reload this page. Copy your code somewhere safe, then free up space.'
    };
</script>

{#if $saveStatus !== 'idle'}
    <Tooltip text={hints[$saveStatus]}>
        <span 
            class="save-status" 
            class:saving={$saveStatus === 'saving'}
            class:saved={$saveStatus === 'saved'}
            class:failed={$saveStatus === 'failed'}
            transition:fade={{ duration: 200 }}
        >
            {labels[$saveStatus]}
        </span>
    </Tooltip>
{/if}

<style>
    .save-status {
        font-size: 0.85rem;
        transition: color 0.2s ease;
        user-select: none;
    }
    .saving {
        color: var(--color-text-secondary);
    }
    .saved {
        color: var(--color-text-secondary);
    }
    .failed {
        color: var(--color-error, #dc2626);
        font-weight: 600;
    }
</style>
