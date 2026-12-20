<script lang="ts">
    import { onMount } from 'svelte';
    import CodeEditor from './CodeEditor.svelte';
    import settings from '$lib/stores/userSettingsStorage';

    export let room: string;
    export let player: string;
    export let slug: string;
    export let title: string;
    export let locked: boolean;
    const prefix = 'duel-draft:' + room + ':' + player + ':' + slug;
    let statement = '';
    let starters: Record<string, string> = {};
    let language = '';
    let code = '';
    let message = 'Loading problem…';
    export let judging = false;
    let examples: { input: string; output: string }[] = [];
    let token: string | null;
    const controller = new AbortController();

    function choose(lang: string) {
        language = lang;
        sessionStorage.setItem(prefix, lang);
        code = sessionStorage.getItem(prefix + ':' + lang) ?? starters[lang] ?? '';
    }

    $: if (language) sessionStorage.setItem(prefix + ':' + language, code);

    async function request(url: string, body?: object) {
        const response = await fetch(url, {
            signal: controller.signal,
            ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || 'Judge unavailable');
        return data;
    }

    onMount(() => {
        token = sessionStorage.getItem('duel:' + room);
        request('/api/duel', { action: 'statement', id: room, token, slug }).then(data => {
            statement = data.statement;
            examples = data.examples || [];
            starters = data.starterCode || {};
            const preferred = sessionStorage.getItem(prefix) || 'python';
            choose(Object.hasOwn(starters, preferred) ? preferred : Object.keys(starters)[0] || 'python');
            message = '';
        }).catch(err => message = err.message);
        return () => controller.abort();
    });

    async function submit() {
        if (judging || locked) return;
        judging = true;
        message = 'Judging…';
        let startTcNo = 0;
        const entry = { language, code, problemId: slug, duel: { id: room, token } };
        try {
            while (true) {
                const { jobId } = await request('/api/submit', { ...entry, startTcNo });
                let result;
                do {
                    await new Promise(resolve => setTimeout(resolve, 350));
                    result = await request('/api/submit?jobId=' + encodeURIComponent(jobId));
                } while (!result.ready);
                if (result.allAccepted) { message = 'Accepted'; break; }
                if (!result.accepted || !result.passedTc) {
                    message = result.timeout ? 'Time limit exceeded' : 'Wrong answer';
                    break;
                }
                startTcNo += result.passedTc;
                message = 'Passed ' + startTcNo + ' tests…';
            }
        } catch (err) {
            message = err instanceof Error ? err.message : 'Submission failed';
            if (message.includes('docker.sock')) message = 'Docker is unavailable on the host. Ask the host to start Docker.';
        } finally {
            judging = false;
        }
    }
</script>

<div class="workspace">
    <article>
        <h2>{title}</h2>
        <div>{statement}</div>
        {#each examples as example, i}
            <h3>Example {i + 1}</h3>
            <div>Input: {example.input}</div>
            <div>Output: {example.output}</div>
        {/each}
    </article>
    <div class="solution">
        <div class="toolbar">
            <select aria-label="Language" value={language} disabled={judging} on:change={e => choose(e.currentTarget.value)}>
                {#each Object.keys(starters) as lang}<option value={lang}>{lang}</option>{/each}
            </select>
            <span>Private draft · this window</span>
            <button disabled={!language || locked || judging} on:click={submit}>Submit</button>
        </div>
        <div class="editor">
            {#if language}
                {#key language}
                    <CodeEditor bind:value={code} {language} theme={$settings.theme} />
                {/key}
            {/if}
        </div>
        <div role="status">{message}</div>
    </div>
</div>

<style>
    .workspace { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 16px; margin-top: 16px; }
    article, .solution { border-radius: 12px; border: 1px solid var(--color-border); background: var(--color-surface); overflow: hidden; }
    article { padding: 20px; max-height: 75vh; overflow: auto; }
    article div, [role=status] { white-space: pre-wrap; overflow-wrap: anywhere; }
    h3 { font-weight: 600; margin-top: 16px; }
    h2 { margin-bottom: 12px; font-size: 21px; font-weight: 650; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 12px; }
    button, select { padding: 8px 12px; border-radius: 7px; }
    select { background: var(--color-bg); color: inherit; border: 1px solid var(--color-border); }
    button { background: var(--color-primary); color: var(--color-primary-text); font-weight: 600; cursor: pointer; }
    button:disabled { opacity: .5; }
    span { font-size: 13px; color: var(--color-text-secondary); }
    .editor { height: max(340px, 57vh); }
    [role=status] { padding: 10px 14px; max-height: 140px; overflow: auto; }
    @media(max-width: 750px) { .workspace { grid-template-columns: 100%; } span { display: none; } }
</style>
