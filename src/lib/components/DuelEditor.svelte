<script lang="ts">
    import { onMount, tick } from 'svelte';
    import ExampleBlocks from './ExampleBlocks.svelte';
    import Tooltip from './Tooltip.svelte';
    import { Marked } from 'marked';
    import Whiteboard from './Whiteboard.svelte';
    import EditorSettings from './EditorSettings.svelte';
    import { effectiveTheme, themePlugins } from '$lib/themes';
    import CodeEditor from './CodeEditor.svelte';
    import ExecutionPanel from './ExecutionPanel.svelte';
    import settings from '$lib/stores/userSettingsStorage';
    import { languageNames } from '$lib/duelRuntimes';
    import type { ProgrammingLanguage } from '$lib/utils/util';

    export let room: string;
    export let player: string;
    export let slug: string;
    export let title: string;
    export let points = 0;
    /** Solved by this player (or claimed, in a duel); distinct from `locked`, which also covers a finished contest. */
    export let solved = false;
    export let locked: boolean;
    export let judging = false;

    const languageKey = 'duel-language:' + room + ':' + player;
    const prefix = 'duel-draft:' + room + ':' + player + ':' + slug;
    // Render formatting without embedding host-provided HTML or external resources.
    const markdown = new Marked({ renderer: {
        html: () => '',
        image: () => '',
        link({ tokens }) { return this.parser.parseInline(tokens); }
    } });
    let problem: {
        id: string;
        statement: string;
        mode?: string;
        examples: { input: string; output: string }[];
        starterCode: Record<string, string>;
    };
    let language: ProgrammingLanguage;
    let code = '';
    let message = 'Loading problem…';
    let token = '';
    export let statementWidth = 40;
    let workspace: HTMLDivElement;

    function resize(width: number) {
        statementWidth = Math.max(15, Math.min(75, width));
    }

    let problemVisible = true;
    let drawing = false;
    let editor: CodeEditor;
    let mac = false;

    async function toggleBoard() {
        drawing = !drawing;
        await tick();
        if (drawing) workspace?.querySelector<SVGSVGElement>('.drawing-canvas')?.focus();
        else editor?.focus();
    }

    function handleShortcut(event: KeyboardEvent) {
        if (!language || event.isComposing || event.altKey || event.shiftKey || event.key !== '\\') return;
        if (event.metaKey !== mac || event.ctrlKey === mac || document.querySelector('dialog[open], [role="dialog"]')) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void toggleBoard();
    }

    function choose(lang: string, remember = true) {
        language = lang as ProgrammingLanguage;
        if (remember) sessionStorage.setItem(languageKey, lang);
        code = sessionStorage.getItem(prefix + ':' + lang) ?? problem.starterCode[lang] ?? '';
    }

    $: if (language) sessionStorage.setItem(prefix + ':' + language, code);

    onMount(() => {
        mac = /Mac|iPhone|iPad/.test(navigator.platform);
        const controller = new AbortController();
        window.addEventListener('keydown', handleShortcut, { capture: true, signal: controller.signal });
        token = sessionStorage.getItem('duel:' + room) || '';
        fetch('/api/duel', {
            signal: controller.signal,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'statement', id: room, token, slug })
        }).then(async response => {
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Problem unavailable');
            problem = data;
            const preferred = sessionStorage.getItem(languageKey) || sessionStorage.getItem(prefix) || $settings.preferredLanguage;
            const [first] = Object.keys(problem.starterCode);
            if (first) choose(Object.hasOwn(problem.starterCode, preferred) ? preferred : first, false);
            else problemVisible = true;
        }).catch(err => message = err.message);
        return () => controller.abort();
    });
</script>

{#if problem}
    <div class="workspace" bind:this={workspace} style:--width={statementWidth + "%"} class:expanded={!problemVisible}>
        {#if problemVisible}
            <article>
                <h2>{title}{#if points}<span class="points" class:solved={solved} title="Points for solving this problem">{solved ? '✓ ' : ''}{points} pts</span>{/if}</h2>
                <div class="markdown-body">{@html markdown.parse(problem.statement, { async: false })}</div>
                {#each problem.examples as example, i}
                    <h3>Example {i + 1}</h3>
                    <ExampleBlocks {example} stdio={problem.mode === 'stdio'} visible />
                {/each}
            </article>
            <button class="divider" aria-label="Resize statement" title="Drag to resize, double-click to reset"
                on:pointerdown={e => e.currentTarget.setPointerCapture(e.pointerId)}
                on:pointermove={e => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const rect = workspace.getBoundingClientRect();
                    resize(100 * (e.clientX - rect.left - 6) / rect.width);
                }}
                on:dblclick={() => resize(40)}
                on:keydown={e => {
                    if (e.key === 'ArrowLeft') resize(statementWidth - 2);
                    if (e.key === 'ArrowRight') resize(statementWidth + 2);
                }}></button>
        {/if}
        {#if !language}
            <article role="status">
                No languages are available for this problem. The host can pull a Docker image
                or enable an eligible local runtime. Reload this page to check again.
            </article>
        {:else}
        <div class="solution">
            <div class="toolbar">
                <label>Language
                    <select value={language} disabled={judging} on:change={e => choose(e.currentTarget.value)}>
                        {#each Object.keys(problem.starterCode) as lang}<option value={lang}>{languageNames[lang] ?? lang}</option>{/each}
                    </select>
                </label>
                <Tooltip text={mac ? '⌘\\' : 'Ctrl+\\'} pos="bottom">
                    <button class="board-toggle" aria-pressed={drawing} on:click={toggleBoard}
                        aria-keyshortcuts={mac ? 'Meta+\\' : 'Control+\\'}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
                            <rect x="3" y="4" width="18" height="16" rx="2"></rect>
                            <path d="m8 15 6-6 2 2-6 6H8v-2Z"></path>
                        </svg>
                        {drawing ? 'Back to code' : 'Whiteboard'}
                    </button>
                </Tooltip>
                <EditorSettings tooltipPosition="left" />
            </div>
            <div class="work-area">
                <div class="coding" inert={drawing}>
                    <div class="editor">
                        {#key language}
                            <CodeEditor bind:this={editor} bind:value={code} {language} theme={effectiveTheme($settings.theme, $settings.themeBase, $themePlugins)}
                                fontSize={$settings.editorFontSize} vimMode={$settings.vimMode}
                                indentation={$settings.editorIndentation} allowDebug={false} />
                        {/key}
                    </div>
                    <ExecutionPanel {problem} {language} {code} {locked}
                        duel={{ id: room, token, draftKey: prefix, drawing }}
                        bind:isLoading={judging} bind:problemVisible />
                </div>
                {#if drawing}
                    <Whiteboard embedded sessionKey={prefix + ':whiteboard'} />
                {/if}
            </div>
        </div>
        {/if}
    </div>
{:else}
    <p role="status">{message}</p>
{/if}

<style>
    .workspace { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--width) 12px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
    .divider { border: none; background: transparent; cursor: col-resize; touch-action: none; padding: 0; display: grid; place-items: center; }
    .divider::before { content: ''; width: 4px; height: 44px; border-radius: 4px; background: var(--color-border); }
    .divider:hover::before, .divider:active::before { background: var(--color-primary); }
    .workspace.expanded { grid-template-columns: 100%; }
    article, .solution { border-radius: 12px; border: 1px solid var(--color-border); background: var(--color-surface); overflow: hidden; }
    article { padding: 20px; overflow: auto; overflow-wrap: anywhere; }
    h3 { font-weight: 600; margin: 16px 0 6px; }
    h2 { margin-bottom: 12px; font-size: 21px; font-weight: 650; }
    .points { margin-left: 10px; padding: 2px 8px; border-radius: 999px; font-size: 13px; font-weight: 600; vertical-align: middle; white-space: nowrap; color: var(--color-primary); background: color-mix(in srgb, var(--color-primary) 12%, transparent); }
    .points.solved { color: var(--color-text-secondary); background: var(--color-border); }
    .solution { display: flex; flex-direction: column; min-height: 0; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px; }
    select { padding: 6px 10px; border-radius: 7px; background: var(--color-bg); color: inherit; border: 1px solid var(--color-border); }
    .toolbar label { margin-right: auto; }
    .board-toggle { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
    .board-toggle:hover, .board-toggle[aria-pressed=true] { background: var(--color-bg); color: var(--color-primary); }
    .work-area { position: relative; flex: 1; min-height: 0; overflow: hidden; }
    .coding { display: flex; flex-direction: column; height: 100%; }
    .coding[inert] { visibility: hidden; }
    .toolbar { flex-wrap: wrap; }
    .editor { flex: 1; min-height: 0; }
    @media(max-width: 750px) {
        .workspace { grid-template-columns: 100%; grid-template-rows: 30% minmax(0, 1fr); gap: 8px; }
        .workspace.expanded { grid-template-rows: minmax(0, 1fr); }
        .divider { display: none; }
    }
</style>
