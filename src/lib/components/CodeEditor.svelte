<script lang="ts">
    import type { ThemeChoice } from '$lib/stores/userSettingsStorage';
    import type * as Monaco from 'monaco-editor';
    import { attachVisualCursorFix, configureMonacoVim, createHistoryAwareStatusBar, patchMonacoVimKeyName } from '$lib/utils/vimMode';
    import { isDebugSupported } from '$lib/utils/util';
    import { canInspectToken, isBreakpointCandidate, phpHoverVariable, type SourceToken } from '$lib/utils/debugSource';
    import { onMount } from 'svelte';
    export let value = '';
    export let language = 'javascript';
    export let fontSize: number = 14;
    export let theme: ThemeChoice = 'light';
    export let vimMode: 'off' | 'on' = 'off';
    export let indentation: '2-spaces' | '4-spaces' | 'tab' = '4-spaces';
    export let readOnly: boolean = false;
    export let viewState: string | null = null;
    export let breakpoints: number[] = [];
    export let activeDebugLine: number | null = null;
    export let debugJobId: string | null = null;
    // When set, pasting an image from the clipboard is intercepted and the
    // returned text (e.g. markdown image syntax) is inserted at the cursor.
    // May return a Promise (e.g. when the image is stored asynchronously).
    export let onPasteImage: ((dataUrl: string, file: File) => string | Promise<string>) | undefined = undefined;

    let editor: Monaco.editor.IStandaloneCodeEditor | null = null;
    let editorElement: HTMLDivElement;
    let monacoRef: any;
    let vimModeInstance: any = null;
    let vimStatusBarClass: any = null;
    let disposeVisualCursorFix: (() => void) | null = null;
    let vimStatusElement: HTMLDivElement;
    let bpDecos: string[] = [];
    let activeLineDecos: string[] = [];
    let hoverDisposable: Monaco.IDisposable | null = null;
    let tokenCache: { model: Monaco.editor.ITextModel; version: number; language: string; lines: SourceToken[][] } | null = null;

    function indentationOptions(value: typeof indentation): { tabSize: number; insertSpaces: boolean } {
        if (value === '2-spaces') return { tabSize: 2, insertSpaces: true };
        if (value === 'tab') return { tabSize: 4, insertSpaces: false };
        return { tabSize: 4, insertSpaces: true };
    }

    // Monaco only tokenizes PHP inside <?php blocks, but Cojudge solutions
    // are tagless (LeetCode-style). Register a variant that starts directly
    // in the PHP tokenizer state so tagless code still highlights.
    const MONACO_PHP_CODE_ID = 'phpcode';
    async function ensurePhpCodeLanguage(monaco: any): Promise<void> {
        try {
            if (monaco.languages.getLanguages().some((l: any) => l.id === MONACO_PHP_CODE_ID)) return;
            const php = await import('monaco-editor/esm/vs/basic-languages/php/php.js');
            monaco.languages.register({ id: MONACO_PHP_CODE_ID, aliases: ['PHP (code)'] });
            monaco.languages.setLanguageConfiguration(MONACO_PHP_CODE_ID, php.conf);
            monaco.languages.setMonarchTokensProvider(MONACO_PHP_CODE_ID, {
                ...php.language,
                tokenizer: { ...php.language.tokenizer, root: (php.language.tokenizer as any).phpRoot }
            });
        } catch {
            // fall back to plain php highlighting
        }
    }

    function monacoLangFor(lang: string): string {
        return lang === 'php' ? MONACO_PHP_CODE_ID : lang;
    }

    function applyIndentation(value: typeof indentation) {
        if (!editor || !monacoRef) return;
        const { tabSize, insertSpaces } = indentationOptions(value);
        try {
            editor.updateOptions({ tabSize, insertSpaces, detectIndentation: false, trimAutoWhitespace: true });
        } catch {
            // ignore option update failures; editor still works
        }
        try {
            editor.getModel()?.updateOptions({ tabSize, insertSpaces, trimAutoWhitespace: true });
        } catch {
            // ignore model option update failures
        }
    }

    function sourceTokens(model: Monaco.editor.ITextModel): SourceToken[][] {
        const version = model.getVersionId();
        const modelLanguage = model.getLanguageId();
        if (!tokenCache || tokenCache.model !== model || tokenCache.version !== version || tokenCache.language !== modelLanguage) {
            // Tokenize the whole document so block comments and multiline strings
            // retain their lexical state across lines.
            tokenCache = { model, version, language: modelLanguage, lines: monacoRef.editor.tokenize(model.getValue(), modelLanguage) };
        }
        return tokenCache.lines;
    }

    function canSetBreakpoint(model: Monaco.editor.ITextModel, line: number): boolean {
        if (line < 1 || line > model.getLineCount()) return false;
        return isBreakpointCandidate(model.getLineContent(line), sourceTokens(model)[line - 1] ?? [], model.getLanguageId());
    }

    function registerDebugHoverProvider() {
        if (!monacoRef || !language || !isDebugSupported(language)) return;
        hoverDisposable?.dispose();
        // NOTE: register for the model's language id. PHP edits as `phpcode`
        // (tagless highlighting), so registering for `php` would never fire.
        const providerLanguage = monacoLangFor(language);
        hoverDisposable = monacoRef.languages.registerHoverProvider(providerLanguage, {
            provideHover: async (model: Monaco.editor.ITextModel, position: Monaco.Position) => {
                if (!debugJobId || !activeDebugLine || model !== editor?.getModel()) return null;
                if (!canInspectToken(sourceTokens(model)[position.lineNumber - 1] ?? [], position.column - 1)) return null;
                const word = model.getWordAtPosition(position);
                if (!word) return null;
                // Monaco words exclude `$`: hovering `$nums` yields `nums`,
                // which is not a valid PHP expression on its own.
                const variable = language === 'php'
                    ? phpHoverVariable(model.getLineContent(position.lineNumber), word.startColumn, word.endColumn, word.word)
                    : word.word;
                try {
                    const res = await fetch('/api/debug', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ jobId: debugJobId, action: 'eval', variable }),
                    });
                    if (!res.ok) return null;
                    const data = await res.json();
                    return {
                        range: new monacoRef.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
                        contents: [
                            { value: '```text\n' + data.variable + ' = ' + data.value + '\n```' }
                        ]
                    };
                } catch {
                    return null;
                }
            }
        });
    }

    export function getViewState() {
        if (!editor) return null;
        const state = editor.saveViewState();
        return state ? JSON.stringify(state) : null;
    }

    function insertTextAtCursor(text: string) {
        if (!editor) return;
        const selections = editor.getSelections() ?? [];
        if (selections.length === 0) return;
        editor.executeEdits('paste-image', selections.map((range) => ({ range, text })));
        editor.pushUndoStop();
        editor.focus();
    }

    // Capture-phase paste handler: runs before Monaco's own paste handling so an
    // image on the clipboard can be converted to text (e.g. base64 markdown).
    function handlePasteCapture(event: ClipboardEvent) {
        if (!onPasteImage || !editor || readOnly) return;
        const items = event.clipboardData?.items;
        if (!items) return;
        for (const item of items) {
            if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
            const file = item.getAsFile();
            if (!file) continue;
            event.preventDefault();
            event.stopPropagation();
            const reader = new FileReader();
            reader.onload = () => {
                const dataUrl = reader.result as string;
                if (!editor || !onPasteImage) return;
                Promise.resolve(onPasteImage(dataUrl, file)).then((text) => {
                    if (text) insertTextAtCursor(text);
                });
            };
            reader.readAsDataURL(file);
            break;
        }
    }

    function updateBreakpointDecorations() {
        if (!editor || !monacoRef) return;
        const model = editor.getModel();
        if (!model) return;
        const decos = breakpoints.map(line => ({
            range: new monacoRef.Range(line, 1, line, 1),
            options: {
                glyphMarginClassName: 'cojudge-breakpoint',
                glyphMarginHoverMessage: { value: 'Breakpoint' },
            }
        }));
        bpDecos = model.deltaDecorations(bpDecos, decos);
    }

    $: if (editor && monacoRef && breakpoints) {
        if (isDebugSupported(language)) {
            updateBreakpointDecorations();
        } else {
            if (bpDecos.length > 0 && editor) {
                const model = editor.getModel();
                if (model) bpDecos = model.deltaDecorations(bpDecos, []);
            }
        }
    }

    function updateActiveDebugLineDecoration() {
        if (!editor || !monacoRef) return;
        const model = editor.getModel();
        if (!model) return;
        const decos: any[] = [];
        if (activeDebugLine && activeDebugLine > 0) {
            decos.push({
                range: new monacoRef.Range(activeDebugLine, 1, activeDebugLine, 1),
                options: {
                    isWholeLine: true,
                    className: 'cojudge-debug-active-line-bg',
                    glyphMarginClassName: 'cojudge-debug-active-line-glyph',
                    glyphMarginHoverMessage: { value: 'Paused here' }
                }
            });
        }
        activeLineDecos = model.deltaDecorations(activeLineDecos, decos);
        if (activeDebugLine && activeDebugLine > 0) {
            editor.revealLineInCenterIfOutsideViewport(activeDebugLine);
        }
    }

    $: if (editor && monacoRef && activeDebugLine !== undefined) {
        updateActiveDebugLineDecoration();
    }

    onMount(() => {
        let disposed = false;
        editorElement.addEventListener('paste', handlePasteCapture, true);
        Promise.all([
            import('monaco-editor'),
            import('monaco-vim')
        ]).then(async ([monaco, vim]) => {
            if (disposed) return;
            const { initVimMode, VimMode, StatusBar } = vim as any;
            monacoRef = monaco;
            await ensurePhpCodeLanguage(monaco);
            if (disposed) return;
            configureMonacoVim(VimMode.Vim);
            patchMonacoVimKeyName(VimMode);
            vimStatusBarClass = StatusBar ? createHistoryAwareStatusBar(StatusBar) : null;
            
            monaco.editor.defineTheme('custom-dark', {
                base: 'vs-dark',
                inherit: true,
                rules: [
                    { token: 'comment', foreground: 'b2ff66' },
                    { token: 'keyword', foreground: 'd48f43' },
                    { token: 'number', foreground: '8aac55' },
                    { token: 'string', foreground: 'ce9178' },
                ],
                colors: {
                    'editor.background': '#1a1b1e',
                    'editor.foreground': '#f0f0f0',
                    'editorGutter.background': '#1a1b1e',
                    'editorLineNumber.foreground': '#858585',
                    'editorLineNumber.activeForeground': '#c5c5c5',
                    'editorCursor.foreground': '#42c882',
                    'editor.selectionBackground': '#ffffff20',
                    'editor.lineHighlightBackground': '#ffffff10',
                }
            });

            monaco.editor.defineTheme('custom-warm', {
                base: 'vs-dark',
                inherit: true,
                rules: [
                    { token: 'comment', foreground: 'b2ff66' },
                    { token: 'keyword', foreground: 'd48f43' },
                    { token: 'number', foreground: '8aac55' },
                    { token: 'string', foreground: 'ce9178' },
                ],
                colors: {
                    'editor.background': '#3a302e',
                    'editor.foreground': '#f0f0f0',
                    'editorGutter.background': '#3a302e',
                    'editorLineNumber.foreground': '#858585',
                    'editorLineNumber.activeForeground': '#c5c5c5',
                    'editorCursor.foreground': '#42c882',
                    'editor.selectionBackground': '#ffffff20',
                    'editor.lineHighlightBackground': '#ffffff10',
                }
            });

            monaco.editor.defineTheme('custom-light', {
                base: 'vs',
                inherit: true,
                rules: [
                    { token: 'comment', foreground: '66cc00' },
                    { token: 'keyword', foreground: 'd48f43' },
                    { token: 'number', foreground: '047857' },
                    { token: 'string', foreground: 'b45309' },
                ],
                colors: {
                    'editor.background': '#f8fafc',
                    'editor.foreground': '#1f2937',
                    'editorGutter.background': '#f1f5f9',
                    'editorLineNumber.foreground': '#94a3b8',
                    'editorLineNumber.activeForeground': '#475569',
                    'editorCursor.foreground': '#d48f43',
                    'editor.selectionBackground': '#d48f4330',
                    'editor.lineHighlightBackground': '#f1f5f9',
                }
            });

            const themeId = `custom-${theme}`;

            const initialIndent = indentationOptions(indentation);
            editor = monaco.editor.create(editorElement, {
                value,
                language: monacoLangFor(language),
                theme: themeId,
                automaticLayout: true,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
                fontSize,
                readOnly,
                glyphMargin: true,
                tabSize: initialIndent.tabSize,
                insertSpaces: initialIndent.insertSpaces,
                detectIndentation: false,
                trimAutoWhitespace: true,
                autoIndent: 'full',
                minimap: {
                    enabled: false
                }
            });
            try {
                editor.getModel()?.updateOptions({ tabSize: initialIndent.tabSize, insertSpaces: initialIndent.insertSpaces, trimAutoWhitespace: true });
            } catch {
                // ignore model option update failures
            }

            editor.onMouseDown((e: any) => {
                if (!editor || !e.target.position || !isDebugSupported(language)) return;
                const model = editor.getModel();
                if (!model) return;
                if (e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN
                    || e.target.type === monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS) {
                    const prevSelection = editor.getSelection();
                    const line = e.target.position.lineNumber;
                    const idx = breakpoints.indexOf(line);
                    if (idx >= 0) {
                        breakpoints = breakpoints.filter(l => l !== line);
                    } else if (canSetBreakpoint(model, line)) {
                        breakpoints = [...breakpoints, line].sort((a, b) => a - b);
                    }
                    updateBreakpointDecorations();
                    requestAnimationFrame(() => {
                        if (prevSelection && editor) editor.setSelection(prevSelection);
                    });
                }
            });

            editor.onDidChangeModelContent(() => {
                if (!editor) return;
                value = editor.getValue();
                const model = editor.getModel();
                if (model && breakpoints.length > 0) {
                    breakpoints = breakpoints.filter(line => canSetBreakpoint(model, line));
                }
            });

            // Reactively handle vim mode after editor creation
            const enableVimMode = (initFn: any) => {
                if (!editor) return;
                if (!vimModeInstance) {
                    vimModeInstance = vimStatusBarClass
                        ? initFn(editor, vimStatusElement, vimStatusBarClass)
                        : initFn(editor, vimStatusElement);
                    try {
                        disposeVisualCursorFix?.();
                    } catch {
                        // ignore
                    }
                    disposeVisualCursorFix = attachVisualCursorFix(editor as any, vimModeInstance as any);
                }
            };
            const disableVimMode = () => {
                try {
                    disposeVisualCursorFix?.();
                } catch {
                    // ignore
                }
                disposeVisualCursorFix = null;
                if (vimModeInstance) {
                    vimModeInstance.dispose();
                    vimModeInstance = null;
                }
            };
            const updateVimMode = (enabled: string) => {
                if (!editor) return;
                if (enabled === 'on') {
                    enableVimMode(initVimMode);
                } else {
                    disableVimMode();
                }
            };
            
            // Initial vim mode
            updateVimMode(vimMode);

        });

        return () => {
            disposed = true;
            editorElement.removeEventListener('paste', handlePasteCapture, true);
            try {
                disposeVisualCursorFix?.();
            } catch {
                // ignore
            }
            disposeVisualCursorFix = null;
            if (vimModeInstance) {
                vimModeInstance.dispose();
            }
            hoverDisposable?.dispose();
            editor?.dispose();
        };
    });

    // Update language reactively
    $: if (editor && monacoRef) {
        const model = editor.getModel();
        if (model) {
            monacoRef.editor.setModelLanguage(model, monacoLangFor(language));
        }
    }

    $: if (editor && monacoRef && language) {
        registerDebugHoverProvider();
    }

    $: if (editor && typeof vimMode === 'string') {
        import('monaco-vim').then((mod: any) => {
            const { initVimMode, VimMode, StatusBar } = mod;
            if (!editor) return;
            try {
                if (VimMode?.Vim) configureMonacoVim(VimMode.Vim);
                if (VimMode) patchMonacoVimKeyName(VimMode);
                if (StatusBar && !vimStatusBarClass) {
                    vimStatusBarClass = createHistoryAwareStatusBar(StatusBar);
                }
            } catch {
                // ignore vim setup failures; editor still works without vim
            }
            if (vimMode === 'on') {
                if (!vimModeInstance) {
                    vimModeInstance = vimStatusBarClass
                        ? initVimMode(editor, vimStatusElement, vimStatusBarClass)
                        : initVimMode(editor, vimStatusElement);
                    try {
                        disposeVisualCursorFix?.();
                    } catch {
                        // ignore
                    }
                    disposeVisualCursorFix = attachVisualCursorFix(editor as any, vimModeInstance as any);
                }
            } else {
                try {
                    disposeVisualCursorFix?.();
                } catch {
                    // ignore
                }
                disposeVisualCursorFix = null;
                if (vimModeInstance) {
                    vimModeInstance.dispose();
                    vimModeInstance = null;
                }
            }
        });
    }

    $: if (editor && typeof fontSize === 'number') {
        editor.updateOptions({ fontSize });
    }

    $: if (editor && typeof readOnly === 'boolean') {
        editor.updateOptions({ readOnly });
    }

    $: if (editor && monacoRef && typeof indentation === 'string') {
        applyIndentation(indentation);
    }

    // Update editor content when `value` prop changes externally (e.g., language switch)
    $: if (editor && typeof value === 'string') {
        const current = editor.getValue();
        if (current !== value) {
            editor.setValue(value);
        }
    }

    // Restore viewState when the prop changes (e.g., switching files/tabs)
    $: if (editor && viewState !== undefined) {
        if (viewState) {
            try {
                editor.restoreViewState(JSON.parse(viewState));
            } catch (e) {
                console.error('Failed to restore view state', e);
            }
        } else {
            const model = editor.getModel();
            if (model) {
                editor.trigger('viewState', 'editor.unfoldAll', {});
            }
            editor.setScrollTop(0);
            editor.setPosition({ lineNumber: 1, column: 1 });
        }
    }

    $: if (monacoRef) {
        const themeId = `custom-${theme}`;
        monacoRef.editor.setTheme(themeId);
    }
</script>

<div class="editor-container">
    <div class="code-editor" bind:this={editorElement} data-language={language} data-debug={isDebugSupported(language)}></div>
    <div class="vim-status" class:hidden={vimMode !== 'on'} bind:this={vimStatusElement}></div>
</div>

<style>
    .editor-container {
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
        overflow: hidden;
    }
    .code-editor {
        flex: 1;
        width: 100%;
        min-height: 0;
    }
    .vim-status {
        display: flex;
        align-items: center;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
        font-size: 11px;
        padding: 0 12px;
        height: 22px;
        background-color: var(--color-bg);
        border-top: 1px solid var(--color-border);
        color: var(--color-text-secondary);
        font-weight: 600;
        letter-spacing: 0.05em;
    }
    .hidden {
        display: none;
    }
    :global(.cojudge-breakpoint) {
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
    }
    :global(.cojudge-breakpoint::after) {
        content: '';
        background: #ef4444;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        box-shadow: 0 0 4px rgba(239, 68, 68, 0.6);
        transition: transform 0.1s ease-in-out;
    }
    :global(.cojudge-breakpoint:hover::after) {
        transform: scale(1.25);
        background: #f87171;
    }
    :global(.cojudge-debug-active-line-bg) {
        background: rgba(234, 179, 8, 0.18) !important;
        border-top: 1px solid rgba(234, 179, 8, 0.35);
        border-bottom: 1px solid rgba(234, 179, 8, 0.35);
    }
    :global(.cojudge-debug-active-line-glyph) {
        display: flex;
        align-items: center;
        justify-content: center;
    }
    :global(.cojudge-debug-active-line-glyph::after) {
        content: '';
        width: 11px;
        height: 11px;
        background-color: #f59e0b;
        clip-path: polygon(15% 15%, 85% 50%, 15% 85%);
        box-shadow: 0 0 5px rgba(245, 158, 11, 0.8);
    }
    :global([data-debug="true"] .monaco-editor .margin-view-overlays),
    :global([data-debug="true"] .monaco-editor .margin-view-overlays *) {
        cursor: pointer !important;
    }
    :global([data-debug="true"] .monaco-editor .margin-view-overlays > div:hover:not(.cojudge-breakpoint):not(.cojudge-debug-active-line-glyph))::after {
        content: '';
        position: absolute;
        left: 5px;
        top: 50%;
        transform: translateY(-50%);
        width: 10px;
        height: 10px;
        background-color: #ef4444;
        border-radius: 50%;
        opacity: 0.5;
        pointer-events: none;
    }
    /* monaco-vim native blocks hide the covered character and visual lands one
       cell right, so both NORMAL and VISUAL use the slow-blinking custom block. */
    :global(.monaco-vim-visual-cursor) {
        background: #d48f43 !important;
        animation: monaco-vim-visual-cursor-blink 2s step-start infinite;
    }
    :global(.vs-dark .monaco-vim-visual-cursor) {
        background: #42c882 !important;
    }
    :global(.monaco-editor.monaco-vim-visual-mode .cursor),
    :global(.monaco-editor.monaco-vim-normal-mode .cursor) {
        display: none !important;
    }
    /* Blurred editor: hollow block like the macOS terminal unfocused cursor. */
    :global(.monaco-editor.monaco-vim-blurred .monaco-vim-visual-cursor) {
        background: transparent !important;
        border: 1px solid #d48f43;
        animation: none;
        opacity: 1;
    }
    :global(.vs-dark .monaco-editor.monaco-vim-blurred .monaco-vim-visual-cursor),
    :global(.monaco-editor.vs-dark.monaco-vim-blurred .monaco-vim-visual-cursor),
    :global(.vs-dark .monaco-vim-blurred .monaco-vim-visual-cursor) {
        border-color: #42c882;
    }
</style>
