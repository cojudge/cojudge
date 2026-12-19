<script lang="ts">
    import { tick } from 'svelte';
    import { browser } from '$app/environment';
    import backgroundImage, {
        BACKGROUND_ACCEPT,
        BACKGROUND_OPACITY_MAX,
        BACKGROUND_OPACITY_MIN,
        clearBackgroundImage,
        setBackgroundImage,
        setBackgroundOpacity,
        setBackgroundShowOn,
        type BackgroundArea
    } from '$lib/stores/backgroundImage';

    const AREAS: { id: BackgroundArea; label: string }[] = [
        { id: 'home', label: 'Home & other pages' },
        { id: 'problem', label: 'Problem pages' }
    ];

    export let open = false;
    export let onClose: () => void = () => {};

    let modalCard: HTMLElement | null = null;
    let fileInput: HTMLInputElement | null = null;
    let busy = false;
    let error = '';
    let wasOpen = false;

    $: opacityPercent = Math.round($backgroundImage.opacity * 100);

    $: if (browser && open && !wasOpen) {
        wasOpen = true;
        error = '';
        document.body.style.overflow = 'hidden';
        void tick().then(() => modalCard?.querySelector<HTMLElement>('button.choose-btn')?.focus());
    } else if (browser && !open && wasOpen) {
        wasOpen = false;
        document.body.style.overflow = '';
    }

    function close() {
        if (busy) return;
        onClose();
    }

    async function handleFile(event: Event) {
        const input = event.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        busy = true;
        error = '';
        try {
            await setBackgroundImage(file);
        } catch (err) {
            error = err instanceof Error ? err.message : String(err);
        } finally {
            busy = false;
        }
    }

    async function remove() {
        error = '';
        await clearBackgroundImage();
    }

    function trapModalFocus(event: KeyboardEvent, modal: HTMLElement) {
        const focusable = Array.from(
            modal.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([type="file"])')
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function handleModalKeydown(event: KeyboardEvent) {
        if (!open || !modalCard) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
            return;
        }
        if (event.key === 'Tab') trapModalFocus(event, modalCard);
    }
</script>

<svelte:window onkeydown={handleModalKeydown} />

{#if open}
    <div class="home-modal-shell">
        <button class="home-modal-backdrop" aria-label="Close background image settings" tabindex="-1" onclick={close}></button>
        <div bind:this={modalCard} class="home-modal-card" role="dialog" aria-modal="true" aria-labelledby="background-image-title" aria-busy={busy}>
            <span class="modal-eyebrow">Appearance</span>
            <h2 id="background-image-title">Background image</h2>
            <p class="intro">Show a picture of your own behind Cojudge. It stays on this device.</p>

            <div class="preview" class:empty={!$backgroundImage.image}>
                {#if $backgroundImage.image}
                    <img src={$backgroundImage.image} alt="Current background" style:opacity={Math.max($backgroundImage.opacity, 0.35)} />
                {:else}
                    <span>No background image</span>
                {/if}
            </div>

            <div class="row">
                <input bind:this={fileInput} class="file-input" type="file" accept={BACKGROUND_ACCEPT} onchange={handleFile} tabindex="-1" aria-hidden="true" />
                <button class="btn choose-btn" type="button" onclick={() => fileInput?.click()} disabled={busy}>
                    {busy ? 'Loading…' : $backgroundImage.image ? 'Change image…' : 'Choose image…'}
                </button>
                {#if $backgroundImage.image}
                    <button class="btn" type="button" onclick={remove} disabled={busy}>Remove</button>
                {/if}
            </div>
            {#if error}
                <p class="error" role="alert">{error}</p>
            {/if}

            <label class="opacity-field" for="background-opacity">
                <span>Opacity <strong>{opacityPercent}%</strong></span>
                <input
                    id="background-opacity"
                    type="range"
                    min={BACKGROUND_OPACITY_MIN}
                    max={BACKGROUND_OPACITY_MAX}
                    step="0.01"
                    value={$backgroundImage.opacity}
                    disabled={!$backgroundImage.image}
                    oninput={(e) => setBackgroundOpacity(Number((e.currentTarget as HTMLInputElement).value))}
                />
            </label>
            <fieldset class="show-on" disabled={!$backgroundImage.image}>
                <legend>Show on</legend>
                {#each AREAS as area (area.id)}
                    <label class="show-on-option">
                        <input
                            type="checkbox"
                            checked={$backgroundImage.showOn[area.id]}
                            onchange={(e) => setBackgroundShowOn(area.id, (e.currentTarget as HTMLInputElement).checked)}
                        />
                        {area.label}
                    </label>
                {/each}
            </fieldset>
            <p class="hint">PNG, JPEG, WebP or GIF up to 10 MB. It shows behind the app; panels and the editor stay solid. The playground has no free space, so it never shows there.</p>

            <div class="home-modal-actions">
                <button class="btn modal-primary-btn" type="button" onclick={close} disabled={busy}>Done</button>
            </div>
        </div>
    </div>
{/if}

<style>
    .btn {
        appearance: none;
        border: 1px solid var(--color-border);
        padding: 0.35rem 0.75rem;
        border-radius: 0.375rem;
        background: var(--color-btn);
        cursor: pointer;
        font-size: 0.9rem;
        color: inherit;
    }
    .btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }
    .home-modal-shell {
        position: fixed;
        inset: 0;
        z-index: 1000;
        display: grid;
        place-items: center;
        padding: 1.25rem;
        overflow-y: auto;
    }
    .home-modal-backdrop {
        position: absolute;
        inset: 0;
        border: 0;
        background: rgba(0, 0, 0, 0.52);
        cursor: default;
    }
    .home-modal-card {
        position: relative;
        width: min(440px, 100%);
        max-height: calc(100dvh - var(--titlebar-height, 0px) - 2.5rem);
        overflow-y: auto;
        padding: 1.5rem;
        border: 1px solid var(--color-border);
        border-radius: 0.875rem;
        background: var(--color-bg);
        box-shadow: 0 24px 70px rgba(0, 0, 0, 0.3);
    }
    .home-modal-card h2 {
        margin: 0 0 0.65rem;
        font-size: 1.25rem;
    }
    .home-modal-card p {
        margin: 0;
        color: var(--color-text-secondary);
        line-height: 1.55;
    }
    .modal-eyebrow {
        display: block;
        margin-top: 0.35rem;
        color: var(--color-highlight);
        font-size: 0.7rem;
        font-weight: 750;
        letter-spacing: 0.12em;
        text-transform: uppercase;
    }
    .intro {
        font-size: 0.9rem;
        margin-bottom: 1rem !important;
    }
    .preview {
        display: grid;
        place-items: center;
        height: 9rem;
        border: 1px solid var(--color-border);
        border-radius: 10px;
        background: var(--color-surface);
        overflow: hidden;
    }
    .preview.empty span {
        color: var(--color-text-secondary);
        font-size: 0.85rem;
    }
    .preview img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
    .row {
        display: flex;
        gap: 0.5rem;
        margin-top: 0.85rem;
    }
    .file-input {
        display: none;
    }
    .error {
        margin-top: 0.6rem !important;
        color: #dc2626 !important;
        font-size: 0.8rem;
    }
    .opacity-field {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        margin-top: 1.1rem;
        font-weight: 600;
        font-size: 0.9rem;
    }
    .opacity-field span {
        display: flex;
        justify-content: space-between;
    }
    .opacity-field input {
        width: 100%;
        accent-color: var(--color-highlight);
    }
    .show-on {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem 1.25rem;
        margin: 1rem 0 0;
        padding: 0;
        border: 0;
        font-size: 0.9rem;
    }
    .show-on:disabled {
        opacity: 0.6;
    }
    .show-on legend {
        width: 100%;
        margin-bottom: 0.4rem;
        padding: 0;
        font-weight: 600;
    }
    .show-on-option {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        cursor: pointer;
    }
    .show-on-option input {
        accent-color: var(--color-highlight);
    }
    .hint {
        margin-top: 0.5rem !important;
        font-size: 0.78rem;
    }
    .home-modal-actions {
        display: flex;
        justify-content: flex-end;
        margin-top: 1.4rem;
    }
    .modal-primary-btn {
        border-color: var(--color-highlight);
        background: var(--color-highlight);
        color: #fff;
        font-weight: 650;
    }
</style>
