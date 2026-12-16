<script lang="ts">
    /**
     * Where code for `language` runs. With a runtime plugin installed for it
     * (e.g. runtime-java), a dropdown switches between the local runtime and
     * Docker by enabling/disabling that plugin; otherwise it shows `fallback`.
     * Other panels listen for `cojudge:engine-changed` to refresh their status.
     */
    import { onMount } from 'svelte';
    import { showAlert } from '$lib/dialogs';

    export let language: string;
    /** Text shown when there is no choice to make (e.g. the image name). */
    export let fallback = '';

    type Runtime = { id: string; name: string; enabled: boolean };
    let runtime: Runtime | null = null;
    let busy = false;
    let requestSeq = 0;

    async function refresh(lang: string) {
        const seq = ++requestSeq;
        try {
            const res = await fetch(`/api/image/status?language=${encodeURIComponent(lang)}`);
            const body = await res.json();
            if (seq === requestSeq) runtime = body.runtime ?? null;
        } catch {
            if (seq === requestSeq) runtime = null;
        }
    }

    $: refresh(language);

    // Stay in sync when the engine is switched elsewhere (e.g. "Use local runtime").
    onMount(() => {
        const onChanged = () => refresh(language);
        window.addEventListener('cojudge:engine-changed', onChanged);
        return () => window.removeEventListener('cojudge:engine-changed', onChanged);
    });

    async function choose(engine: string) {
        if (!runtime || busy) return;
        const enable = engine === 'local';
        if (enable === runtime.enabled) return;
        busy = true;
        try {
            const res = await fetch('/api/plugins', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: enable ? 'enable' : 'disable', id: runtime.id })
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
            runtime = { ...runtime, enabled: enable };
            window.dispatchEvent(new CustomEvent('cojudge:engine-changed', { detail: { language } }));
        } catch (e: any) {
            void showAlert(`Could not switch engine: ${e?.message ?? e}`, { title: 'Engine not changed' });
            await refresh(language);
        } finally {
            busy = false;
        }
    }
</script>

{#if runtime}
    <select
        class="engine-select"
        aria-label="Run {language} on"
        title={runtime.enabled ? `Runs locally with ${runtime.name}` : 'Runs in Docker'}
        value={runtime.enabled ? 'local' : 'docker'}
        disabled={busy}
        on:change={(e) => choose(e.currentTarget.value)}
    >
        <option value="local">{language === 'java' ? 'Local JDK' : 'Local'}</option>
        <option value="docker">Docker</option>
    </select>
{:else if fallback}
    <span class="engine-label">{fallback}</span>
{/if}

<style>
    /* Same rules as #language-select so the two read as a pair. */
    .engine-select {
        background: var(--color-bg);
        color: var(--color-text);
        border: 1px solid var(--color-border);
        border-radius: 6px;
        padding: 6px 8px;
        font-family: inherit;
    }
    .engine-label {
        font-size: 0.85rem;
        color: var(--color-text-secondary);
    }
</style>
