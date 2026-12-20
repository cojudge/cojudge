<script lang="ts">
    import { onMount } from 'svelte';
    import { Marked } from 'marked';
    import EditorSettings from './EditorSettings.svelte';
    import { effectiveTheme, themePlugins } from '$lib/themes';
    import CodeEditor from './CodeEditor.svelte';
    import ExecutionPanel from './ExecutionPanel.svelte';
    import settings from '$lib/stores/userSettingsStorage';
    import type { ProgrammingLanguage } from '$lib/utils/util';

    export let room: string;
    export let player: string;
    export let slug: string;
    export let title: string;
    export let locked: boolean;
    export let judging = false;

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

    function choose(lang: string) {
        language = lang as ProgrammingLanguage;
        sessionStorage.setItem(prefix, lang);
        code = sessionStorage.getItem(prefix + ':' + lang) ?? problem.starterCode[lang] ?? '';
    }

    $: if (language) sessionStorage.setItem(prefix + ':' + language, code);

    onMount(() => {
        const controller = new AbortController();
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
            const preferred = sessionStorage.getItem(prefix) || $settings.preferredLanguage;
            choose(Object.hasOwn(problem.starterCode, preferred) ? preferred : Object.keys(problem.starterCode)[0]);
        }).catch(err => message = err.message);
        return () => controller.abort();
    });
</script>

{#if problem && language}
    <div class="workspace" bind:this={workspace} style:--width={statementWidth + "%"} class:expanded={!problemVisible}>
        {#if problemVisible}
            <article>
                <h2>{title}</h2>
                <div class="markdown-body">{@html markdown.parse(problem.statement, { async: false })}</div>
                {#each problem.examples as example, i}
                    <h3>Example {i + 1}</h3>
                    <pre>Input: {example.input}{"\n"}Output: {example.output}</pre>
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
        <div class="solution">
            <div class="toolbar">
                <label>Language
                    <select value={language} disabled={judging} on:change={e => choose(e.currentTarget.value)}>
                        {#each Object.keys(problem.starterCode) as lang}<option value={lang}>{lang}</option>{/each}
                    </select>
                </label>
                <EditorSettings />
            </div>
            <div class="editor">
                {#key language}
                    <CodeEditor bind:value={code} {language} theme={effectiveTheme($settings.theme, $settings.themeBase, $themePlugins)}
                        fontSize={$settings.editorFontSize} vimMode={$settings.vimMode}
                        indentation={$settings.editorIndentation} allowDebug={false} />
                {/key}
            </div>
            <ExecutionPanel {problem} {language} {code} {locked}
                duel={{ id: room, token, draftKey: prefix }}
                bind:isLoading={judging} bind:problemVisible />
        </div>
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
    pre { white-space: pre-wrap; font-size: 14px; }
    h3 { font-weight: 600; margin: 16px 0 6px; }
    h2 { margin-bottom: 12px; font-size: 21px; font-weight: 650; }
    .solution { display: flex; flex-direction: column; min-height: 0; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px; }
    select { padding: 6px 10px; border-radius: 7px; background: var(--color-bg); color: inherit; border: 1px solid var(--color-border); }
    .editor { flex: 1; min-height: 0; }
    @media(max-width: 750px) {
        .workspace { grid-template-columns: 100%; grid-template-rows: 30% minmax(0, 1fr); gap: 8px; }
        .workspace.expanded { grid-template-rows: minmax(0, 1fr); }
        .divider { display: none; }
    }
</style>
