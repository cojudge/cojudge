<script lang="ts">
    import { onMount } from 'svelte';
    import { Marked } from 'marked';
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
    let debugBreakpoints: number[] = [];
    let activeDebugLine: number | null = null;
    let debugJobId: string | null = null;
    let problemVisible = true;

    function choose(lang: string) {
        language = lang as ProgrammingLanguage;
        debugBreakpoints = [];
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
    <div class="workspace" class:expanded={!problemVisible}>
        {#if problemVisible}
            <article>
                <h2>{title}</h2>
                <div class="markdown-body">{@html markdown.parse(problem.statement, { async: false })}</div>
                {#each problem.examples as example, i}
                    <h3>Example {i + 1}</h3>
                    <pre>Input: {example.input}{"\n"}Output: {example.output}</pre>
                {/each}
            </article>
        {/if}
        <div class="solution">
            <div class="toolbar">
                <label>Language
                    <select value={language} disabled={judging || !!debugJobId} on:change={e => choose(e.currentTarget.value)}>
                        {#each Object.keys(problem.starterCode) as lang}<option value={lang}>{lang}</option>{/each}
                    </select>
                </label>
                <span>Private draft · this window</span>
            </div>
            <div class="editor">
                {#key language}
                    <CodeEditor bind:value={code} {language} theme={$settings.theme}
                        fontSize={$settings.editorFontSize} vimMode={$settings.vimMode}
                        indentation={$settings.editorIndentation} bind:breakpoints={debugBreakpoints}
                        {activeDebugLine} {debugJobId} />
                {/key}
            </div>
            <ExecutionPanel {problem} {language} {code} {locked}
                duel={{ id: room, token, draftKey: prefix }}
                bind:isLoading={judging} bind:problemVisible {debugBreakpoints}
                bind:activeDebugLine bind:debugJobId />
        </div>
    </div>
{:else}
    <p role="status">{message}</p>
{/if}

<style>
    .workspace { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 16px; margin-top: 16px; height: max(560px, calc(100dvh - 122px)); }
    .workspace.expanded { grid-template-columns: 100%; }
    article, .solution { border-radius: 12px; border: 1px solid var(--color-border); background: var(--color-surface); overflow: hidden; }
    article { padding: 20px; overflow: auto; overflow-wrap: anywhere; }
    pre { white-space: pre-wrap; font-size: 14px; }
    h3 { font-weight: 600; margin: 16px 0 6px; }
    h2 { margin-bottom: 12px; font-size: 21px; font-weight: 650; }
    .solution { display: flex; flex-direction: column; min-height: 0; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px; }
    select { padding: 6px 10px; border-radius: 7px; background: var(--color-bg); color: inherit; border: 1px solid var(--color-border); }
    span { font-size: 13px; color: var(--color-text-secondary); }
    .editor { flex: 1; min-height: 0; }
    @media(max-width: 750px) {
        .workspace { grid-template-columns: 100%; height: auto; }
        article { max-height: 40vh; }
        .solution { height: max(580px, 85dvh); }
        span { display: none; }
    }
</style>
