<script lang="ts">
    import Tooltip from './Tooltip.svelte';
    import userSettingsStorage from '$lib/stores/userSettingsStorage';
    import { effectiveTheme, themeChoices, themeBaseOf, themePlugins } from '$lib/themes';

    export let tooltipPosition: 'bottom' | 'left' = 'bottom';

    let showSettings = false;
    let settingsContainer: HTMLElement | null = null;
    const fontSizes: number[] = Array.from({ length: 13 }, (_, i) => 12 + i); // 12..24

    function changeTheme(theme: string) {
        userSettingsStorage.update(s => ({ ...s, theme, themeBase: themeBaseOf(theme, $themePlugins) }));
    }
</script>

<svelte:window
    on:click={e => { if (!settingsContainer?.contains(e.target as Node)) showSettings = false; }}
    on:keydown={e => { if (e.key === 'Escape') showSettings = false; }}
/>

<div class="settings-wrapper" bind:this={settingsContainer}>
    <Tooltip text={"Settings"} pos={tooltipPosition}>
        <button
            class="icon-button"
            aria-expanded={showSettings}
            title="Editor Settings"
            aria-label="Editor Settings"
            on:click={() => (showSettings = !showSettings)}
        >
            <!-- Cog icon -->
            <svg width="16px" height="16px" viewBox="0 0 32 32" id="Lager_100" data-name="Lager 100" xmlns="http://www.w3.org/2000/svg">
                <path id="Path_78" data-name="Path 78" d="M30.329,13.721l-2.65-.441a11.922,11.922,0,0,0-1.524-3.653l1.476-2.066a1.983,1.983,0,0,0-.211-2.553l-.428-.428a1.983,1.983,0,0,0-2.553-.211L22.373,5.845A11.922,11.922,0,0,0,18.72,4.321l-.441-2.65A2,2,0,0,0,16.306,0h-.612a2,2,0,0,0-1.973,1.671l-.441,2.65A11.922,11.922,0,0,0,9.627,5.845L7.561,4.369a1.983,1.983,0,0,0-2.553.211l-.428.428a1.983,1.983,0,0,0-.211,2.553L5.845,9.627A11.922,11.922,0,0,0,4.321,13.28l-2.65.441A2,2,0,0,0,0,15.694v.612a2,2,0,0,0,1.671,1.973l2.65.441a11.922,11.922,0,0,0,1.524,3.653L4.369,24.439a1.983,1.983,0,0,0,.211,2.553l.428.428a1.983,1.983,0,0,0,2.553.211l2.066-1.476a11.922,11.922,0,0,0,3.653,1.524l.441,2.65A2,2,0,0,0,15.694,32h.612a2,2,0,0,0,1.973-1.671l.441-2.65a11.922,11.922,0,0,0,3.653-1.524l2.066,1.476a1.983,1.983,0,0,0,2.553-.211l.428-.428a1.983,1.983,0,0,0,.211-2.553l-1.476-2.066a11.922,11.922,0,0,0,1.524-3.653l2.65-.441A2,2,0,0,0,32,16.306v-.612A2,2,0,0,0,30.329,13.721ZM16,22a6,6,0,1,1,6-6A6,6,0,0,1,16,22Z"
                    fill="currentColor"/>
            </svg>
        </button>
    </Tooltip>
    {#if showSettings}
        <div class="settings-dropdown" role="dialog" aria-label="Editor settings">
            <label for="font-size-select">Font size</label>
            <select id="font-size-select" bind:value={$userSettingsStorage.editorFontSize}>
                {#each fontSizes as size}
                    <option value={size}>{size}px</option>
                {/each}
            </select>
            <label for="theme-select">Theme</label>
            <select id="theme-select" value={effectiveTheme($userSettingsStorage.theme, $userSettingsStorage.themeBase, $themePlugins)} on:change={(e) => changeTheme(e.currentTarget.value)}>
                {#each themeChoices($themePlugins) as choice (choice.id)}
                    <option value={choice.id}>{choice.label}</option>
                {/each}
            </select>
            <label for="vim-mode-select">Key Bindings</label>
            <select id="vim-mode-select" bind:value={$userSettingsStorage.vimMode}>
                <option value="off">Standard</option>
                <option value="on">Vim</option>
            </select>
            <label for="indent-select">Indentation</label>
            <select id="indent-select" bind:value={$userSettingsStorage.editorIndentation}>
                <option value="2-spaces">2 spaces</option>
                <option value="4-spaces">4 spaces</option>
                <option value="tab">Tab</option>
            </select>
        </div>
    {/if}
</div>

<style>
    .icon-button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 6px;
        background: transparent;
        color: var(--color-text-secondary);
        border: 1px solid transparent;
        cursor: pointer;
        transition: all 0.2s ease-in-out;
    }

    .icon-button:hover {
        transform: translateY(-2px);
    }

    /* Settings dropdown */
    .settings-wrapper {
        position: relative;
        display: inline-block;
    }
    .settings-dropdown {
        position: absolute;
        top: 36px;
        right: 0;
        border: 1px solid var(--color-border);
        background-color: var(--color-bg);
        border-radius: var(--border-radius-md);
        padding: var(--spacing-2);
        box-shadow: 0 8px 24px rgba(0,0,0,0.25);
        z-index: 20;
        min-width: 170px;
        max-height: 55dvh;
        overflow: auto;
        display: grid;
        gap: var(--spacing-1);
    }
    .settings-dropdown label {
        font-size: 0.85rem;
        color: var(--color-text-secondary);
    }
    .settings-dropdown select {
        background: var(--color-bg);
        color: var(--color-text);
        border: 1px solid var(--color-border);
        border-radius: 6px;
        padding: 6px 8px;
        font-family: inherit;
    }
</style>
