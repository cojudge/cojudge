<script lang="ts">
    /**
     * Shown next to "Docker engine not detected": points to the language's
     * runtime plugin (Explore, highlighted) or, when it is installed but set
     * to Docker, switches to it (same as choosing Local in the engine dropdown).
     */
    import { LOCAL_RUNTIME_PLUGINS, exploreRuntimeUrl } from '$lib/localRuntimes';
    import { showAlert } from '$lib/dialogs';
    import { goto } from '$app/navigation';

    export let language: string;
    /** `runtime` from /api/image/status, when a runtime plugin is installed. */
    export let runtime: { id: string; enabled: boolean } | null = null;

    $: pluginId = LOCAL_RUNTIME_PLUGINS[language];

    async function useLocal() {
        if (!runtime) return;
        try {
            const res = await fetch('/api/plugins', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'enable', id: runtime.id })
            });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
            window.dispatchEvent(new CustomEvent('cojudge:engine-changed', { detail: { language } }));
        } catch (e: any) {
            void showAlert(`Could not switch to the local runtime: ${e?.message ?? e}`, { title: 'Engine not changed' });
        }
    }
</script>

{#if runtime && !runtime.enabled}
    <button class="link-btn" on:click={useLocal} style="margin-left: 0.5rem;" title="Run {language} with the installed local runtime instead of Docker">Use local runtime</button>
{:else if !runtime && pluginId}
    <!-- A button, not a link: same look as "Check again" / "Configure" next to it. -->
    <button class="link-btn" on:click={() => goto(exploreRuntimeUrl(pluginId))} style="margin-left: 0.5rem;" title="Open the runtime in Plugins → Explore">
        {language === 'sql' ? 'Install SQLite' : 'Run without Docker'}
    </button>
{/if}

<style>
    /* Same look as the panels' .link-btn (their styles are component-scoped). */
    .link-btn {
        background: none;
        border: none;
        color: var(--color-text-secondary);
        text-decoration: underline;
        cursor: pointer;
        padding: 0;
        /* Buttons don't inherit font by default; without this the link text
           renders in the UA font metrics and sits off the surrounding text's
           baseline. */
        font: inherit;
    }
</style>
