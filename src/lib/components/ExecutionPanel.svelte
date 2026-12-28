<script lang="ts">
    import { onMount, onDestroy, createEventDispatcher, tick } from "svelte";
    import { browser } from "$app/environment";
    import { page } from "$app/stores";
    import { writable } from "svelte/store";
    import { execPaneHeightStore as practiceHeight, leftPaneWidthStore as practiceWidth } from "$lib/stores/layoutStore";
    import practiceCases from "$lib/stores/testCaseStore";
    import Tooltip from "./Tooltip.svelte";
    import Visualization from "./Visualization.svelte";
    import SaveStatus from "./SaveStatus.svelte";
    import GameModeTimer from "./GameModeTimer.svelte";
    import DockerSettingsModal from "./DockerSettingsModal.svelte";
    import HoverCopy from "./HoverCopy.svelte";
    import SqlTable from "./SqlTable.svelte";
    import SqlTablesDialog from "./SqlTablesDialog.svelte";
    import LocalRuntimeLink from "./LocalRuntimeLink.svelte";
    import { showAlert } from "$lib/dialogs";
    import userStore from "$lib/stores/userStore";
    import { isDesktopRuntime } from "$lib/firebaseSettings";
    import { isDebugSupported, type ProgrammingLanguage } from "$lib/utils/util";
    import { stripTruncationNote, truncateForDisplay } from "$lib/stdioCompare";
    export let problem: any;
    export let duel: { id: string; token: string; draftKey: string; drawing: boolean } | undefined = undefined;
    export let locked = false;
    export let problemVisible = true;
    // A duel has its own samples and layout, separate from saved practice data.
    const execPaneHeightStore = duel ? writable(46) : practiceHeight;
    const leftPaneWidthStore = duel ? writable(40) : practiceWidth;
    const testCaseStore = duel ? writable<Record<string, any[]>>({
        [problem.id]: JSON.parse(sessionStorage.getItem(duel.draftKey + ':cases') || 'null')
    }) : practiceCases;
    $: problemVisible = isLeftPaneVisible;
    export let code: string;
    export let language: ProgrammingLanguage = "java";
    export let gameMode = false;
    export let gameStartTime = 0;
    export let gameFinished = false;
    export let gameCountdownSeconds: number | null = null;
    export let debugBreakpoints: number[] = [];
    export let activeDebugLine: number | null = null;
    export let debugJobId: string | null = null;
    let gameRunCount = 0;
    let gameSubmitCount = 0;
    const dispatch = createEventDispatcher();
    type StatusType =
        | "no-status"
        | "sample-tests-passed"
        | "sample-tests-failed"
        | "accepted"
        | "failed"
        | "tle"
        | "running"
        | "sample-tests-failed-tle"
        | "compilation-error"
        | "preparing"
        | "pending"
        | "judging";
    let activeMainTab:
        | "testcase"
        | "output"
        | "console"
        | "submission"
        | "debugger"
        | "debug-console" = "testcase";
    let activeTestCaseIndex = 0;
    export let isLoading = false;
    let isMac = false;
    let isResizing = false;
    let panelElement: HTMLElement;
    let hasRunOnce = false;
    let status: StatusType = "no-status";
    let runningMessage: string = "";
    // Docker image status for the selected language
    let imageStatus: "unknown" | "present" | "absent" = "unknown";
    let isDockerRunning = true;
    /** Running on a local runtime plugin: the debugger still needs Docker. */
    let localEngine = false;
    let installedRuntime: { id: string; enabled: boolean } | null = null;
    /** Where answers get checked when this language runs on a local runtime. */
    let grader: "local" | "docker" | "disabled" | "missing" | null = null;
    let graderPlugin: { id: string; source: string } | null = null;
    let graderInstalling = false;
    let isCheckingDocker = false;
    let showDockerSettings = false;
    let isDesktopMode = browser && isDesktopRuntime();
    let isPullingImage = false;
    let pullProgress = 0;
    let pullStatusMessage = "";
    let imageName: string = "";
    type SubmissionFailure = {
        type: "failed" | "tle";
        index: number; // 0-based global index in official tests
        testCase: any | null; // inputs for the failing/TLE case
        yourAnswer?: string | null;
        expectedAnswer?: string | null;
        error?: string | null;
    } | null;
    let submissionFailure: SubmissionFailure = null;
    // Remember last non-zero height to restore after hide
    let lastNonMinHeight = 35; // percent
    let minExecPanelHeight = 15;

    // Track last non-zero height whenever user resizes/shows the panel
    $: if ($execPaneHeightStore > minExecPanelHeight) {
        lastNonMinHeight = $execPaneHeightStore;
    }

    function togglePanelVisibility() {
        if ($execPaneHeightStore > minExecPanelHeight) {
            // Hide and remember current height
            lastNonMinHeight = $execPaneHeightStore || lastNonMinHeight || 35;
            $execPaneHeightStore = minExecPanelHeight;
        } else {
            // Show, restore last height with a sane minimum
            const restore = Math.max(12, Math.min(90, lastNonMinHeight || 35));
            $execPaneHeightStore = restore;
        }
    }

    // Problem pane (left) visibility memory and toggle - button lives in div.actions row
    let lastNonZeroLeftWidth = 50; // default width percentage
    $: if ($leftPaneWidthStore && $leftPaneWidthStore > 0) {
        lastNonZeroLeftWidth = $leftPaneWidthStore;
    }
    function toggleProblemPaneVisibility() {
        const current = $leftPaneWidthStore === null ? 50 : $leftPaneWidthStore;
        if (current > 5) {
            lastNonZeroLeftWidth = current || lastNonZeroLeftWidth || 50;
            $leftPaneWidthStore = 0;
        } else {
            const restore = Math.max(10, Math.min(70, lastNonZeroLeftWidth || 50));
            $leftPaneWidthStore = restore;
        }
    }
    $: isLeftPaneVisible = ($leftPaneWidthStore === null ? 50 : $leftPaneWidthStore) > 5;
    $: isBottomPaneVisible = $execPaneHeightStore > minExecPanelHeight;

    function statusToString(status: StatusType) {
        switch (status) {
            case "no-status":
                return "";
            case "sample-tests-failed":
                return "Sample Tests Failed";
            case "sample-tests-passed":
                return "Sample Tests Passed";
            case "accepted":
                return "Accepted";
            case "failed":
                return "Failed";
            case "running":
                return "Running";
            case "pending":
                return "Pending";
            case "preparing":
                return "Preparing / Compiling";
            case "judging":
                return "Judging";
            case "sample-tests-failed-tle":
                return "Sample Tests Failed (TLE)";
            case "compilation-error":
                return "Compilation Error";
            case "tle":
                return "Failed (TLE)";
            default:
                return "";
        }
    }

    function isCompilationError(message: string | null | undefined): boolean {
        return !!message && /compil/i.test(message);
    }

    function handleMouseDown(event: MouseEvent) {
        isResizing = true;
        document.body.style.userSelect = "none";
        document.body.style.cursor = "row-resize";
        window.addEventListener("mousemove", handleMouseMove);
        window.addEventListener("mouseup", handleMouseUp);
    }

    function handleMouseMove(event: MouseEvent) {
        if (!isResizing || !panelElement?.parentElement) return;
        const parentRect = panelElement.parentElement.getBoundingClientRect();
        const newHeight = parentRect.bottom - event.clientY;
        const newPercentage = (newHeight / parentRect.height) * 100;
        const constrainedPercentage = Math.max(12, Math.min(90, newPercentage));
        $execPaneHeightStore = constrainedPercentage;
    }

    function handleMouseUp() {
        isResizing = false;
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
    }

    function handleResizerKeydown(e: KeyboardEvent) {
        if (!panelElement?.parentElement) return;
        const step = 2; // percentage points
        let next = $execPaneHeightStore;
        if (e.key === "ArrowUp" || e.key === "PageUp") {
            next = Math.min(90, next + (e.key === "PageUp" ? step * 3 : step));
            e.preventDefault();
        } else if (e.key === "ArrowDown" || e.key === "PageDown") {
            next = Math.max(
                12,
                next - (e.key === "PageDown" ? step * 3 : step),
            );
            e.preventDefault();
        } else if (e.key === "Home") {
            next = 12;
            e.preventDefault();
        } else if (e.key === "End") {
            next = 90;
            e.preventDefault();
        }
        $execPaneHeightStore = next;
    }

    // Register a global keyboard shortcut: Ctrl + ' to run tests
    onMount(() => {
        isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
        const keyHandler = (e: KeyboardEvent) => {
            if (duel?.drawing || (duel && e.target instanceof Element && e.target.closest("dialog"))) return;
            if (
                (e.ctrlKey || e.metaKey) &&
                e.shiftKey &&
                (e.key === "'" || e.key === '"')
            ) {
                e.preventDefault();
                if (!isLoading) {
                    handleSubmit();
                }
            }
            if ((e.ctrlKey || e.metaKey) && e.key === "'") {
                e.preventDefault();
                if (!isLoading) {
                    handleRun();
                }
            }
            // Toggle show/hide panel: Ctrl+J (or Cmd+J)
            if ((e.ctrlKey || e.metaKey) && (e.key === "j" || e.key === "J")) {
                e.preventDefault();
                togglePanelVisibility();
            }
        };
        window.addEventListener("keydown", keyHandler);
        return () => window.removeEventListener("keydown", keyHandler);
    });

    // Image status helpers
    onMount(() => {
        const onEngineChanged = () => refreshImageStatus();
        window.addEventListener('cojudge:engine-changed', onEngineChanged);
        return () => window.removeEventListener('cojudge:engine-changed', onEngineChanged);
    });

    async function enableGrader() {
        if (!graderPlugin) return;
        try {
            const res = await fetch("/api/plugins", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "enable", id: graderPlugin.id }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
            window.dispatchEvent(new CustomEvent("cojudge:engine-changed", { detail: { language: "java" } }));
        } catch (e: any) {
            void showAlert(`Could not turn on the grader: ${e?.message ?? e}`, { title: "Grader unchanged" });
        }
    }

    async function installGrader() {
        if (!graderPlugin || graderInstalling) return;
        graderInstalling = true;
        try {
            const res = await fetch("/api/plugins", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "install", source: graderPlugin.source }),
            });
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
            // Poll until the grader is usable, then the Run/Submit buttons return.
            let polls = 0;
            const poll = setInterval(async () => {
                // Give up after ~10 minutes (e.g. the install failed): offer the button again.
                if (++polls > 150) {
                    clearInterval(poll);
                    graderInstalling = false;
                    return;
                }
                try {
                    const st = await (await fetch(`/api/image/status?language=${encodeURIComponent(language)}`)).json();
                    if (st.grader === "missing") return;
                    grader = st.grader ?? null;
                } catch {
                    return;
                }
                clearInterval(poll);
                graderInstalling = false;
            }, 4000);
        } catch (e: any) {
            graderInstalling = false;
            void showAlert(`Could not start the grader install: ${e?.message ?? e}`, { title: "Grader not installed" });
        }
    }

    async function refreshImageStatus() {
        // The duel host manages its runtimes. Guest links cannot manage images.
        if (duel) {
            imageStatus = "present";
            return;
        }
        if (isCheckingDocker) return;
        isCheckingDocker = true;
        const startTime = Date.now();
        try {
            const res = await fetch(
                `/api/image/status?language=${encodeURIComponent(language)}`,
            );
            if (!res.ok) throw new Error("status request failed");
            const body = await res.json();
            isDockerRunning = body.docker !== false;
            localEngine = body.local === true;
            installedRuntime = body.runtime ?? null;
            grader = body.grader ?? null;
            graderPlugin = body.graderPlugin ?? null;
            imageStatus = body.present ? "present" : "absent";
            imageName = body.image || "";

            if (body.pulling) {
                isPullingImage = true;
                pullProgress = body.progress || 0;
                pullStatusMessage = body.status || "";
                startPollingProgress();
            } else if (isPullingImage) {
                isPullingImage = false;
                pullProgress = 0;
                pullStatusMessage = "";
            }
        } catch {
            imageStatus = "unknown";
            isDockerRunning = true; // Fallback to avoid hiding button on network error
        } finally {
            const elapsed = Date.now() - startTime;
            if (elapsed < 500) {
                await new Promise((r) => setTimeout(r, 500 - elapsed));
            }
            isCheckingDocker = false;
        }
    }

    let pollInterval: any = null;
    function startPollingProgress() {
        if (pollInterval) return;
        pollInterval = setInterval(async () => {
            try {
                const res = await fetch(
                    `/api/image/status?language=${encodeURIComponent(language)}`,
                );
                const body = await res.json();
                if (body.pulling) {
                    pullProgress = body.progress || 0;
                    pullStatusMessage = body.status || "";
                } else {
                    stopPollingProgress();
                    imageStatus = body.present ? "present" : "absent";
                    isPullingImage = false;
                }
            } catch {
                stopPollingProgress();
                isPullingImage = false;
            }
        }, 1000);
    }

    function stopPollingProgress() {
        if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
        }
    }

    function pullRuntimeImage(): Promise<void> {
        if (isPullingImage) {
            // Already pulling, wait for it
            return new Promise((resolve) => {
                const check = setInterval(() => {
                    if (!isPullingImage) {
                        clearInterval(check);
                        resolve();
                    }
                }, 500);
            });
        }
        isPullingImage = true;
        pullProgress = 0;
        return new Promise(async (resolve, reject) => {
            try {
                await fetch("/api/image/pull", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ language }),
                });
                startPollingProgress();

                // Wait for completion
                const check = setInterval(() => {
                    if (!isPullingImage) {
                        clearInterval(check);
                        resolve();
                    }
                }, 500);
            } catch (e) {
                isPullingImage = false;
                reject(e);
            }
        });
    }

    async function cancelPullImage() {
        try {
            await fetch("/api/image/pull", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ language }),
            });
            stopPollingProgress();
            isPullingImage = false;
            pullProgress = 0;
            await refreshImageStatus();
        } catch (e) {
            console.error("Failed to cancel pull", e);
        }
    }

    // Refresh image status on mount and when language changes
    let lastLanguageChecked: string | null = null;
    onMount(refreshImageStatus);
    $: if (language && language !== lastLanguageChecked) {
        lastLanguageChecked = language;
        imageStatus = "unknown";
        refreshImageStatus();
    }

    // Initialize results state from the problem data or saved store
    let testCaseResults: any[] = [];
    let executionTimeMs: number | null = null;
    let memoryKB: number | null = null;

    // Try to load saved testcases for this problem from the store (if any), else use problem.testCases
    $: (() => {
        // Capture a snapshot of the store
        let storeSnapshot: Record<string, any[]> = {};
        const unsub = testCaseStore.subscribe((v) => (storeSnapshot = v));
        unsub();

        const saved = storeSnapshot?.[problem.id];
        const base = saved || problem.testCases;
        testCaseResults = base.map((tc: any) => ({
            ...tc,
            output: null,
            logs: "",
            error: null,
        }));
    })();

    let tablesDialog: SqlTablesDialog;

    // Set by a run; never part of a saved or copied test case.
    const RESULT_KEYS = new Set([
        "output", "error", "logs", "correctAnswer", "isCorrect", "outputTable", "correctTable", "inputTables",
    ]);

    // Persist changes to testCaseResults to the store (only the input fields; exclude output/error)
    $: if (testCaseResults) {
        // Build a snapshot suitable for storing
        const toStore = testCaseResults.map((tc: any) => {
            if (duel) {
                return Object.fromEntries(problem.params.map(({ name }: { name: string }) => [name, tc[name]]));
            }
            const copy: any = {};
            Object.entries(tc).forEach(([k, v]) => {
                if (!RESULT_KEYS.has(k))
                    copy[k] = v;
            });
            return copy;
        });
        // Update store for this problem id
        if (duel) sessionStorage.setItem(duel.draftKey + ':cases', JSON.stringify(toStore));
        testCaseStore.update((s) => ({ ...s, [problem.id]: toStore }));
    }

    function addTestCase() {
        const template = activeTestCase ||
            testCaseResults[testCaseResults.length - 1] || { input: null };
        const newCase: any = {};
        Object.entries(template).forEach(([k, v]) => {
            if (!RESULT_KEYS.has(k))
                newCase[k] = v;
        });
        // push default output/error
        const pushed = { ...newCase, output: null, logs: "", error: null };
        testCaseResults = [...testCaseResults, pushed];
        activeTestCaseIndex = testCaseResults.length - 1;
    }

    function resetTestCases() {
        const base = Array.isArray(problem?.testCases) ? problem.testCases : [];
        testCaseResults = base.map((tc: any) => ({
            ...tc,
            output: null,
            logs: "",
            error: null,
        }));
        activeTestCaseIndex = 0;
        hasRunOnce = false;
        status = "no-status";
    }

    function useFailedTestCase() {
        if (!submissionFailure?.testCase) return;
        const newCase: any = {};
        const template = submissionFailure.testCase;
        Object.entries(template).forEach(([k, v]) => {
            if (!RESULT_KEYS.has(k))
                // Never copy a display-truncation note into a real input
                // (older servers truncated stdio stdin for display).
                newCase[k] = typeof v === "string" ? stripTruncationNote(v) : v;
        });
        const pushed = { ...newCase, output: null, logs: "", error: null };
        testCaseResults = [...testCaseResults, pushed];
        activeTestCaseIndex = testCaseResults.length - 1;
        activeMainTab = "testcase";
    }

    function removeTestCase(index: number) {
        // Remove the case
        const next = testCaseResults.filter((_: any, i: number) => i !== index);
        testCaseResults = next;
        // Adjust active index
        if (activeTestCaseIndex >= next.length) {
            activeTestCaseIndex = Math.max(0, next.length - 1);
        }
    }

    function updateCaseValue(key: string, e: Event) {
        const target = e.target as HTMLTextAreaElement;
        let raw = target.value;
        let parsed: any = raw;
        // Try to parse JSON-friendly values (numbers, arrays, objects).
        // stdio problems keep raw stdin text verbatim.
        if (!isStdio) {
            try {
                parsed = JSON.parse(raw);
            } catch (err) {
                // keep as string if JSON.parse fails
                parsed = raw;
            }
        }

        testCaseResults = testCaseResults.map((tc: any, idx: number) => {
            if (idx !== activeTestCaseIndex) return tc;
            return { ...tc, [key]: parsed, inputTables: null };
        });
    }

    // Show raw strings as-is to avoid adding quotes while typing, JSON-stringify for objects/arrays/numbers/booleans
    function stringifyForTextarea(value: any): string {
        if (value === null || value === undefined) return "";
        if (typeof value === "string") return value;
        try {
            return JSON.stringify(value);
        } catch {
            return String(value);
        }
    }

    // Read-only views (Output tab / submission inputs) cap long values for
    // display. The underlying test-case data stays intact, so editing,
    // persisting, re-running, and "Use Test Case" never see the note.
    function stringifyForDisplay(value: any): string {
        return truncateForDisplay(stringifyForTextarea(value));
    }

    // Resolve numNodes for a parameter based on its numNodesRef in problem.params
    function getNumNodesForParam(paramName: string): number | null {
        try {
            const meta = Array.isArray(problem?.params)
                ? problem.params.find((x: any) => x?.name === paramName)
                : null;
            const refName = meta?.numNodesRef;
            if (!refName) return null;
            const rv = activeTestCase?.[refName];
            if (rv === null || rv === undefined) return null;
            if (typeof rv === "number") return rv;
            if (typeof rv === "string") {
                try {
                    const parsed = JSON.parse(rv);
                    if (typeof parsed === "number") return parsed;
                } catch {}
                const num = Number(rv);
                return Number.isFinite(num) ? num : null;
            }
            return null;
        } catch {
            return null;
        }
    }

    $: isStdio = problem?.mode === "stdio" || problem?.mode === "sql";

    // A reactive statement to get the currently selected test case
    $: activeTestCase = testCaseResults[activeTestCaseIndex];

    function delay(ms: number) {
        return new Promise((res) => setTimeout(res, ms));
    }

    async function handleRun() {
        if (language === 'sql' && imageStatus !== 'present') return;
        if (locked) return;
        if (debugJobId || debugState) stopDebugging();
        isLoading = true;
        if (gameMode) gameRunCount++;
        runningMessage = "";
        executionTimeMs = null;
        memoryKB = null;
        submissionFailure = null; // clear previous submission failure display when running samples
        activeMainTab = "output"; // Switch to output tab on run
        testCaseResults = testCaseResults.map((tc: any) => ({
            ...tc,
            output: "Running...",
            logs: "",
            error: null,
            correctAnswer: null,
            outputTable: null,
            correctTable: null,
        }));
        hasRunOnce = true;
        status = "running";
        try {
            // If the runtime image is missing, inform user and pull it first
            if (imageStatus === "absent" || imageStatus === "unknown") {
                // Make a best-effort recheck before pulling
                await refreshImageStatus();
                if (imageStatus === "absent" || imageStatus === "unknown") {
                    await pullRuntimeImage();
                }
            }
            // Build payload testCases from current testCaseResults, stripping output/error
            const payloadTestCases = testCaseResults.map((tc: any) => {
                const copy: any = {};
                Object.entries(tc).forEach(([k, v]) => {
                    if (!RESULT_KEYS.has(k))
                        copy[k] = v;
                });
                return copy;
            });

            // Kick off run job
            const startRes = await fetch("/api/run", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    problemId: problem.id,
                    duel: duel && { id: duel.id, token: duel.token },
                    language,
                    code: code,
                    testCases: payloadTestCases,
                }),
            });
            const startBody = await startRes.json();
            if (!startRes.ok || !startBody?.jobId) {
                const errMsg = startBody?.message || startBody?.error || "Failed to start run job";
                testCaseResults = testCaseResults.map((tc: any) => ({
                    ...tc,
                    output: null,
                    logs: "",
                    isCorrect: false,
                    error: errMsg,
                }));
                status = isCompilationError(errMsg) ? "compilation-error" : "sample-tests-failed";
                return;
            }

            const jobId = startBody.jobId as string;
            // Poll until ready
            while (true) {
                const pollRes = await fetch(
                    `/api/run?jobId=${encodeURIComponent(jobId)}`,
                );
                const body = await pollRes.json();
                if (!pollRes.ok) {
                    const errMsg = body?.error || "Run job failed";
                    testCaseResults = testCaseResults.map((tc: any) => ({
                        ...tc,
                        output: null,
                        logs: "",
                        isCorrect: false,
                        error: errMsg,
                    }));
                    runningMessage = "";
                    status = isCompilationError(errMsg) ? "compilation-error" : "sample-tests-failed";
                    break;
                }
                if (!body?.ready) {
                    if (body?.status) {
                        runningMessage = statusToString(body?.status);
                    }
                    await delay(600);
                    continue;
                }
                runningMessage = "";
                if (body?.timeout) {
                    testCaseResults = testCaseResults.map((tc: any) => ({
                        ...tc,
                        output: null,
                        logs: "",
                        isCorrect: false,
                        error: "Time Limit Exceeded",
                    }));
                    status = "sample-tests-failed-tle";
                    break;
                }
                if (Array.isArray(body?.results)) {
                    const results = body.results;
                    testCaseResults = results;
                    for (const tc of testCaseResults) {
                        if (!tc.isCorrect) {
                            status = "sample-tests-failed";
                        }
                    }
                    if (status != "sample-tests-failed") {
                        status = "sample-tests-passed";
                    }
                    break;
                }
                // Fallback: unexpected shape
                testCaseResults = testCaseResults.map((tc: any) => ({
                    ...tc,
                    output: null,
                    logs: "",
                    isCorrect: false,
                    error: "Unexpected response from run job",
                }));
                status = "sample-tests-failed";
                break;
            }
        } catch (err) {
            console.error(err);
            runningMessage = "";
            status = "sample-tests-failed";
            testCaseResults = testCaseResults.map((tc: any) => ({
                ...tc,
                output: null,
                logs: "",
                isCorrect: false,
                error: "Failed",
            }));
        } finally {
            isLoading = false;
        }
    }

    async function handleSubmit() {
        if (language === 'sql' && imageStatus !== 'present') return;
        if (locked) return;
        if (debugJobId || debugState) stopDebugging();
        isLoading = true;
        const submitTime = Date.now();
        const entry = { language, code };
        if (gameMode) gameSubmitCount++;
        runningMessage = "";
        status = "running";
        submissionFailure = null; // reset previous submission view
        let tcNo = 0;
        let totalTc = 0;
        while (true) {
            if (totalTc > 0) {
                runningMessage = `Passed ${tcNo} / ${totalTc}`;
            }
            try {
                // If the runtime image is missing, inform user and pull it first
                if (
                    tcNo === 0 &&
                    (imageStatus === "absent" || imageStatus === "unknown")
                ) {
                    // only at start of submission
                    await refreshImageStatus();
                    if (imageStatus === "absent" || imageStatus === "unknown") {
                        await pullRuntimeImage();
                    }
                }
                const startRes = await fetch("/api/submit", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        problemId: problem.id,
                        duel: duel && { id: duel.id, token: duel.token },
                        ...entry,
                        startTcNo: tcNo,
                    }),
                });
                const startBody = await startRes.json();
                if (!startRes.ok || !startBody?.jobId) {
                    const errMsg =
                        startBody?.message || startBody?.error || "Failed to start submit job";
                    status = "failed";
                    runningMessage = isCompilationError(errMsg) ? "Compilation Error" : "";
                    submissionFailure = {
                        type: "failed",
                        index: tcNo,
                        testCase: null,
                        yourAnswer: null,
                        expectedAnswer: null,
                        error: errMsg,
                    };
                    activeMainTab = "submission";
                    break;
                }
                const jobId = startBody.jobId as string;
                // Poll until completed
                while (true) {
                    const pollRes = await fetch(
                        `/api/submit?jobId=${encodeURIComponent(jobId)}`,
                    );
                    const body = await pollRes.json();
                    if (!pollRes.ok) {
                        runningMessage = "";
                        status = body.timeout ? "tle" : "failed";
                        // A mid-batch crash reports the absolute index of the
                        // test that died; fall back to the batch start.
                        const failedIdx = body?.errorTestIndex ?? tcNo;
                        runningMessage = body.timeout
                            ? `TLE on Test ${tcNo + 1}`
                            : isCompilationError(body?.error)
                              ? "Compilation Error"
                              : `Failed on Test ${failedIdx + 1}`;
                        // Prepare failure details
                        if (body?.timeout && body?.timeoutTestCase) {
                            submissionFailure = {
                                type: "tle",
                                index: tcNo,
                                testCase: body.timeoutTestCase || null,
                                yourAnswer: null,
                                expectedAnswer: null,
                                error: "Time Limit Exceeded",
                            };
                        } else {
                            submissionFailure = {
                                type: "failed",
                                index: failedIdx,
                                testCase: body?.errorTestCase || null,
                                yourAnswer: null,
                                expectedAnswer: null,
                                error: body?.error || "Submission failed",
                            };
                        }
                        activeMainTab = "submission";
                        break;
                    }
                    if (!body?.ready) {
                        if (body?.passedTc) {
                            runningMessage = `Passed ${body?.passedTc}`;
                        }
                        await delay(600);
                        continue;
                    }
                    if (body?.timeout) {
                        runningMessage = "";
                        status = "tle";
                        runningMessage = `TLE on Test ${tcNo + 1}`;
                        submissionFailure = {
                            type: "tle",
                            index: tcNo,
                            testCase: body.timeoutTestCase || null,
                            yourAnswer: null,
                            expectedAnswer: null,
                            error: "Time Limit Exceeded",
                        };
                        activeMainTab = "submission";
                        break;
                    }
                    if (body.totalTc) {
                        totalTc = body.totalTc;
                    }
                    if (body.executionTimeMs != null) {
                        executionTimeMs = (executionTimeMs || 0) + body.executionTimeMs;
                    }
                    if (body.memoryKB != null) {
                        memoryKB = Math.max(memoryKB || 0, body.memoryKB);
                    }
                    if (body.allAccepted) {
                        status = "accepted";
                        runningMessage = "";
                        if (!duel) userStore.update((prev) => ({
                            ...prev,
                            [problem.id]: true,
                        }));
                        if (gameMode && !gameFinished) {
                            const timeSpent = Math.floor((submitTime - gameStartTime) / 1000);
                            dispatch('gameSubmitSuccess', { runCount: gameRunCount, submitCount: gameSubmitCount, timeSpent });
                        }
                        break;
                    }
                    if (!body.accepted) {
                        status = "failed";
                        const results: any[] = body.results || [];
                        let localFailIndex = 0;
                        for (let i = 0; i < results.length; i++) {
                            if (!results[i]?.isCorrect) {
                                localFailIndex = i;
                                break;
                            }
                        }
                        const failing = results[localFailIndex] || {};
                        const globalIndex = tcNo + localFailIndex;
                        runningMessage = `Failed on Test ${globalIndex + 1}`;
                        submissionFailure = {
                            type: "failed",
                            index: globalIndex,
                            testCase: failing || null,
                            yourAnswer: failing?.output ?? null,
                            expectedAnswer: failing?.correctAnswer ?? null,
                            error: failing?.error ?? null,
                        };
                        activeMainTab = "submission";
                        break;
                    }
                    // Accepted this chunk; advance tcNo and process next chunk
                    tcNo = tcNo + (body.passedTc || 1);
                    break;
                }
                // If status became failed or accepted inside polling, exit outer while
                if (
                    status === "failed" ||
                    status === "accepted" ||
                    status === "tle"
                ) {
                    break;
                }
            } catch (err) {
                console.error(err);
                runningMessage = "";
                status = "failed";
                runningMessage = `Failed on Test ${tcNo + 1}`;
                submissionFailure = {
                    type: "failed",
                    index: tcNo,
                    testCase: null,
                    yourAnswer: null,
                    expectedAnswer: null,
                    error: "Submission request error",
                };
                activeMainTab = "submission";
                break;
            }
        }
        isLoading = false;
    }

    function getCrashHint(error: string | null): string | null {
        if (!error) return null;
        if (error.includes('SIGSEGV')) return 'Your code crashed (Segmentation Fault). This usually means you accessed invalid memory — check for out-of-bounds array access or null pointer dereference.';
        if (error.includes('SIGFPE')) return 'Your code crashed (Floating Point Exception). This usually means a division by zero or arithmetic overflow.';
        if (error.includes('SIGABRT')) return 'Your code crashed (Abort). This usually means an assertion failed or an unhandled exception.';
        return null;
    }

    // ----- Debugger -----
    let debugState: any = null;
    let isDebugRunning = false;
    let debugPollInterval: any = null;
    let lastSyncedBreakpoints: string = "[]";
    let evalInput = "";
    let evalBusy = false;
    let evalHistory: { expr: string; result?: string; error?: string }[] = [];
    let evalCmdHistory: string[] = [];
    let evalHistoryIndex: number | null = null;
    let evalInputEl: HTMLInputElement;
    let replHistoryEl: HTMLElement;
    let completions: string[] = [];
    let completionIndex = 0;

    function scrollReplToBottom() {
        tick().then(() => {
            if (replHistoryEl) {
                replHistoryEl.scrollTop = replHistoryEl.scrollHeight;
            }
        });
    }

    $: if (evalHistory) {
        scrollReplToBottom();
    }

    function computeCompletions() {
        const text = evalInput;
        const pos = evalInputEl?.selectionStart ?? text.length;
        const before = text.slice(0, pos);
        const after = text.slice(pos);
        const wordMatch = before.match(/([A-Za-z_$][A-Za-z0-9_$]*)$/);
        const word = wordMatch ? wordMatch[1] : "";
        if (!wordMatch) {
            completions = [];
            return;
        }
        const matched = Object.keys(debugState?.vars || {}).filter((s) =>
            s.toLowerCase().startsWith(word.toLowerCase()),
        );
        // Fully typed word: close the list so Enter evaluates instead of re-accepting
        if (after === "" && matched.some((s) => s === word)) {
            completions = [];
            return;
        }
        completions = matched.slice(0, 10);
        if (completionIndex >= completions.length) {
            completionIndex = Math.max(0, completions.length - 1);
        }
        if (completionIndex < 0) completionIndex = 0;
    }

    function acceptCompletion() {
        const suggestion = completions[completionIndex];
        if (!suggestion || !evalInputEl) return;
        const text = evalInput;
        const pos = evalInputEl.selectionStart ?? text.length;
        const before = text.slice(0, pos);
        const after = text.slice(pos);
        const wordMatch = before.match(/([A-Za-z_$][A-Za-z0-9_$]*)$/);
        const wordStart = wordMatch ? pos - wordMatch[1].length : pos;
        evalInput = before.slice(0, wordStart) + suggestion + after;
        completions = [];
        requestAnimationFrame(() => {
            const caret = wordStart + suggestion.length;
            evalInputEl?.setSelectionRange(caret, caret);
        });
    }

    function historyPrev() {
        if (evalCmdHistory.length === 0) return;
        const idx = (evalHistoryIndex ?? evalCmdHistory.length) - 1;
        if (idx < 0) return;
        evalHistoryIndex = idx;
        evalInput = evalCmdHistory[idx];
        requestAnimationFrame(() => {
            if (evalInputEl) {
                const end = evalInputEl.value.length;
                evalInputEl.setSelectionRange(end, end);
            }
        });
    }

    function historyNext() {
        if (evalHistoryIndex === null) return;
        const idx = evalHistoryIndex + 1;
        if (idx >= evalCmdHistory.length) {
            evalHistoryIndex = null;
            evalInput = "";
        } else {
            evalHistoryIndex = idx;
            evalInput = evalCmdHistory[idx];
        }
        requestAnimationFrame(() => {
            if (evalInputEl) {
                const end = evalInputEl.value.length;
                evalInputEl.setSelectionRange(end, end);
            }
        });
    }

    function handleEvalKeydown(e: KeyboardEvent) {
        if (e.ctrlKey && (e.key === "c" || e.key === "C")) {
            e.preventDefault();
            evalInput = "";
            evalHistoryIndex = null;
            completions = [];
            return;
        }
        if (completions.length > 0) {
            if (e.key === "ArrowDown") {
                e.preventDefault();
                completionIndex = (completionIndex + 1) % completions.length;
                return;
            }
            if (e.key === "ArrowUp") {
                e.preventDefault();
                completionIndex =
                    (completionIndex - 1 + completions.length) %
                    completions.length;
                return;
            }
            if (e.key === "Tab" || e.key === "Enter") {
                e.preventDefault();
                acceptCompletion();
                return;
            }
            if (e.key === "Escape") {
                completions = [];
                return;
            }
        }
        if (e.key === "Enter") {
            debugEvalExpression();
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            historyPrev();
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            historyNext();
        }
    }

    async function debugEvalExpression() {
        const expr = evalInput.trim();
        if (!expr || !debugJobId) return;
        if (evalBusy) return;
        evalBusy = true;
        evalInput = "";
        if (evalCmdHistory[evalCmdHistory.length - 1] !== expr) {
            evalCmdHistory.push(expr);
        }
        evalHistoryIndex = null;
        completions = [];
        try {
            const res = await fetch("/api/debug", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jobId: debugJobId, action: "eval", variable: expr }),
            });
            const body = await res.json();
            if (res.ok) {
                evalHistory = [...evalHistory, { expr, result: body.value }];
            } else {
                evalHistory = [...evalHistory, { expr, error: body?.error || "Evaluation failed" }];
            }
        } catch (err: any) {
            evalHistory = [...evalHistory, { expr, error: err?.message || "Evaluation failed" }];
        } finally {
            evalBusy = false;
        }
    }

    // The currently executing test case (1-based -> 0-based index) for pill highlight.
    // Only set while debugging is actively running/paused — not when completed/error/stopped.
    $: debugTestCaseIndex =
        debugState &&
        (debugState.status === "running" || debugState.status === "paused") &&
        typeof debugState.testCase === "number"
            ? debugState.testCase - 1
            : null;

    // Reflect the paused line back to the editor
    $: activeDebugLine =
        debugState && debugState.status === "paused" ? debugState.line : null;

    // Strip harness markers (:::RESULT:::, ---) from the captured debug output
    $: debugCleanOutput =
        debugState && debugState.output
            ? debugState.output
                  .split("\n")
                  .filter((l: string) => l.trim() !== "---" && !l.startsWith(":::"))
                  .join("\n")
            : "";

    // Keep breakpoints in sync with a live debug session
    $: if (
        debugJobId &&
        debugBreakpoints &&
        JSON.stringify(debugBreakpoints) !== lastSyncedBreakpoints
    ) {
        lastSyncedBreakpoints = JSON.stringify(debugBreakpoints);
        fetch("/api/debug", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                jobId: debugJobId,
                action: "setBreakpoints",
                breakpoints: debugBreakpoints,
            }),
        }).catch(() => {});
    }

    function buildPayloadTestCases() {
        return testCaseResults.map((tc: any) => {
            const copy: any = {};
            Object.entries(tc).forEach(([k, v]) => {
                if (!RESULT_KEYS.has(k))
                    copy[k] = v;
            });
            return copy;
        });
    }

    async function handleDebugRun() {
        if (locked) return;
        if ($execPaneHeightStore <= minExecPanelHeight) {
            $execPaneHeightStore = Math.max(12, Math.min(90, lastNonMinHeight || 35));
        }
        isDebugRunning = true;
        isLoading = true;
        runningMessage = "Debug starting...";
        // Reset the footer status so the in-progress message never inherits
        // the red/green styling of a previous run/submit result.
        status = "running";
        submissionFailure = null;
        debugState = { status: "running" };
        activeMainTab = "debugger";
        evalHistory = [];
        evalCmdHistory = [];
        evalHistoryIndex = null;
        completions = [];
        lastSyncedBreakpoints = JSON.stringify(debugBreakpoints);

        try {
            if (imageStatus === "absent" || imageStatus === "unknown") {
                await refreshImageStatus();
                if (imageStatus === "absent" || imageStatus === "unknown") {
                    await pullRuntimeImage();
                }
            }

            const res = await fetch("/api/run", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    problemId: problem.id,
                    duel: duel && { id: duel.id, token: duel.token },
                    language,
                    code,
                    // stdio debug runs the whole program once on the selected
                    // test case's stdin (playground-style, no harness).
                    testCases: isStdio
                        ? buildPayloadTestCases().slice(activeTestCaseIndex, activeTestCaseIndex + 1)
                        : buildPayloadTestCases(),
                    debugLines: debugBreakpoints,
                }),
            });
            const body = await res.json();
            if (!res.ok || !body.jobId) {
                const reason = body?.message || body?.error || "Failed to start debug session";
                debugState = {
                    status: "error",
                    error: duel && /docker\.sock|docker_engine/i.test(reason)
                        ? "Debugging requires Docker on the duel host. Start Docker and try again."
                        : reason,
                };
                runningMessage = "Debug failed";
                return;
            }

            debugJobId = body.jobId;
            if (body.state) debugState = body.state;
            runningMessage = "";
            startDebugPolling();
        } catch (err: any) {
            debugState = { status: "error", error: err.message || "Debug failed" };
            runningMessage = "Debug failed";
        } finally {
            isLoading = false;
            isDebugRunning = false;
        }
    }

    async function debugAction(action: string) {
        if (!debugJobId) return;
        isDebugRunning = true;
        try {
            const res = await fetch("/api/debug", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jobId: debugJobId, action }),
            });
            const body = await res.json();
            if (!res.ok) {
                debugState = { ...(debugState || {}), error: body?.error || "Debug action failed" };
                isDebugRunning = false;
                return;
            }
            debugState = body;
            if (body.results) {
                stopDebugPolling();
                debugJobId = null;
                applyDebugResults(body.results);
                debugState = null;
            } else if (
                body.status === "completed" ||
                body.status === "error" ||
                body.status === "stopped"
            ) {
                stopDebugPolling();
                debugJobId = null;
                debugState = null;
                if (body.status === "completed") {
                    applyStdioDebugOutput(body.output);
                    activeMainTab = "output";
                } else if (body.status === "stopped") {
                    activeMainTab = "testcase";
                }
            }
        } catch (err: any) {
            debugState = { ...(debugState || {}), error: err.message || "Debug action failed" };
        } finally {
            isDebugRunning = false;
        }
    }

    function startDebugPolling() {
        stopDebugPolling();
        let pollCount = 0;
        debugPollInterval = setInterval(async () => {
            const jobId = debugJobId;
            if (!jobId) return;
            pollCount++;
            try {
                const res = await fetch(`/api/debug?jobId=${encodeURIComponent(jobId)}`);
                const body = await res.json();
                if (res.ok) {
                    // Ignore stale responses from a session that was stopped meanwhile
                    if (debugJobId !== jobId) return;
                    debugState = body;
                    if (body.results) {
                        console.log('[debug] session completed with results');
                        stopDebugPolling();
                        debugJobId = null;
                        applyDebugResults(body.results);
                        debugState = null;
                    } else if (body.status === "completed" || body.status === "error") {
                        console.warn(`[debug] session reached terminal state: ${body.status}`, body.error || '');
                        stopDebugPolling();
                        debugJobId = null;
                        debugState = null;
                        if (body.status === "completed") {
                            applyStdioDebugOutput(body.output);
                            activeMainTab = "output";
                        }
                    }
                } else if (res.status === 404) {
                    // Session vanished server-side (restart/reload): it will
                    // never pause — surface this instead of waiting forever.
                    if (debugJobId !== jobId) return;
                    console.warn('[debug] session gone:', body.error || res.statusText);
                    stopDebugPolling();
                    debugJobId = null;
                    debugState = { status: "error", error: "Debug session expired. Please start debugging again." };
                } else if (pollCount <= 3) {
                    console.warn('[debug] poll error:', body.error || res.statusText);
                }
            } catch (err: any) {
                if (pollCount <= 3) console.warn('[debug] poll failed:', err.message || err);
            }
        }, 500);
    }

    function stopDebugPolling() {
        if (debugPollInterval) {
            clearInterval(debugPollInterval);
            debugPollInterval = null;
        }
    }

    // stdio debug sessions are playground-style: no judged results come back,
    // so carry the program's stdout into the selected test case's output.
    function applyStdioDebugOutput(output: unknown) {
        if (!isStdio || typeof output !== "string") return;
        const cleaned = output
            .split("\n")
            .filter((l: string) => l.trim() !== "---" && !l.startsWith(":::"))
            .join("\n");
        testCaseResults = testCaseResults.map((tc: any, idx: number) =>
            idx === activeTestCaseIndex ? { ...tc, output: cleaned } : tc
        );
        hasRunOnce = true;
    }

    function applyDebugResults(results: any[]) {
        testCaseResults = results;
        hasRunOnce = true;
        status = "sample-tests-passed";
        for (const tc of results) {
            if (!tc.isCorrect) {
                status = "sample-tests-failed";
            }
        }
        activeMainTab = "output";
    }

    function stopDebugging() {
        if (debugJobId) {
            fetch("/api/debug", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jobId: debugJobId, action: "stop" }),
            }).catch(() => {});
            debugJobId = null;
        }
        debugState = null;
        stopDebugPolling();
        activeMainTab = "testcase";
    }

    function isDebugActionAvailable(action: string): boolean {
        if (!debugJobId || !debugState) return false;
        if (isDebugRunning) return false;
        if (action === "stop") {
            return (
                debugState.status === "paused" ||
                debugState.status === "running"
            );
        }
        return debugState.status === "paused";
    }

    // Generic debugging shortcuts (VS Code conventions):
    // F10 = Step Over, F5 = Continue, Shift+F5 = Stop
    onMount(() => {
        const debugKeyHandler = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key === "F10") {
                if (!isDebugActionAvailable("step")) return;
                e.preventDefault();
                debugAction("step");
            } else if (e.key === "F5") {
                if (e.shiftKey) {
                    if (!isDebugActionAvailable("stop")) return;
                    e.preventDefault();
                    debugAction("stop");
                } else {
                    if (!isDebugActionAvailable("continue")) return;
                    e.preventDefault();
                    debugAction("continue");
                }
            }
        };
        window.addEventListener("keydown", debugKeyHandler);
        return () => window.removeEventListener("keydown", debugKeyHandler);
    });

    $: if (locked && debugJobId) stopDebugging();
    onDestroy(() => {
        if (duel) stopDebugging();
        else stopDebugPolling();
    });

</script>

<div
    class="panel"
    bind:this={panelElement}
    class:collapsed={$execPaneHeightStore <= minExecPanelHeight}
    style={$execPaneHeightStore <= minExecPanelHeight ? "" : `height: ${$execPaneHeightStore}%;`}
>
    <button
        class="resizer"
        type="button"
        aria-label="Resize execution panel"
        on:mousedown={handleMouseDown}
        on:keydown={handleResizerKeydown}
    ></button>
    <div class="tabs" class:hide={$execPaneHeightStore <= 15}>
        <button
            class="tab"
            class:active={activeMainTab === "testcase"}
            on:click={() => (activeMainTab = "testcase")}
        >
            Test Case
        </button>
        <button
            class="tab"
            class:active={activeMainTab === "output"}
            on:click={() => (activeMainTab = "output")}
        >
            Output
        </button>
        <button
            class="tab"
            class:active={activeMainTab === "console"}
            on:click={() => (activeMainTab = "console")}
        >
            Console
        </button>
        {#if submissionFailure}
            <button
                class="tab"
                class:active={activeMainTab === "submission"}
                on:click={() => (activeMainTab = "submission")}
            >
                Submission
            </button>
        {/if}
        {#if debugState}
            <button
                class="tab"
                class:active={activeMainTab === "debugger"}
                on:click={() => (activeMainTab = "debugger")}
            >
                Debugger
            </button>
        {/if}
        {#if debugState}
            <button
                class="tab"
                class:active={activeMainTab === "debug-console"}
                on:click={() => (activeMainTab = "debug-console")}
            >
                Debug Console
            </button>
        {/if}
    </div>

    <div
        class="content"
        class:hide={$execPaneHeightStore <= minExecPanelHeight}
    >
        {#if activeMainTab === "testcase"}
            <div class="testcase-view">
                <div class="case-selector">
                    {#each testCaseResults as _, i}
                        <div class="case-btn-wrap">
                            <button
                                class="btn case-btn"
                                class:active={activeTestCaseIndex === i}
                                on:click={() => (activeTestCaseIndex = i)}
                            >
                                Case {i + 1}
                            </button>
                            <button
                                class="case-remove"
                                aria-label="Remove test case"
                                on:click={(e) => {
                                    e.stopPropagation();
                                    removeTestCase(i);
                                }}>✕</button
                            >
                        </div>
                    {/each}
                    <button
                        class="btn"
                        on:click={addTestCase}
                        aria-label="Add test case">+</button
                    >
                    <button
                        class="link-btn reset-link"
                        type="button"
                        on:click={resetTestCases}
                        aria-label="Reset to original sample test cases"
                        >Reset Test Cases</button
                    >
                </div>
                {#if activeTestCase}
                    <div class="case-inputs">
                        {#each Object.entries(activeTestCase) as [key, value]}
                            {#if problem.params.find((x: any) => x.name === key)}
                                <label for={key}>{key} =</label>
                                <HoverCopy
                                    text={stringifyForTextarea(value)}
                                    label="Copy {key}"
                                    onView={key === "tables" && problem.tableColumns
                                        ? () => tablesDialog.show(value, `Case ${activeTestCaseIndex + 1} input`)
                                        : null}
                                >
                                    <textarea
                                        id={key}
                                        rows={isStdio ? 6 : 1}
                                        {...{ autocorrect: "off" }}
                                        autocapitalize="off"
                                        autocomplete="off"
                                        spellcheck="false"
                                        on:input={(e) => updateCaseValue(key, e)}
                                        >{stringifyForTextarea(value)}</textarea
                                    >
                                </HoverCopy>
                                {#if problem.params.find((x: any) => x.name === key)?.visualizeType}
                                    <div class="viz-wrap">
                                        <Visualization
                                            visualType={problem.params.find(
                                                (x: any) => x.name === key,
                                            )?.visualizeType}
                                            data={typeof value === "string"
                                                ? value
                                                : JSON.stringify(value)}
                                            numNodes={getNumNodesForParam(key)}
                                        />
                                    </div>
                                {/if}
                            {/if}
                        {/each}
                    </div>
                {/if}
            </div>
        {:else if activeMainTab === "output" && hasRunOnce}
            <div class="output-view">
                <div class="case-selector">
                    {#each testCaseResults as tc, i}
                        <div class="case-btn-wrap">
                            <button
                                class="output btn case-btn"
                                class:correct={!isLoading && tc.isCorrect}
                                class:incorrect={!isLoading && !tc.isCorrect}
                                class:active={activeTestCaseIndex === i}
                                on:click={() => (activeTestCaseIndex = i)}
                            >
                                Case {i + 1}
                            </button>
                            <button
                                class="case-remove"
                                aria-label="Remove test case"
                                on:click={(e) => {
                                    e.stopPropagation();
                                    removeTestCase(i);
                                }}>✕</button
                            >
                        </div>
                    {/each}
                </div>

                {#if activeTestCase}
                    <div class="result-item">
                        <div class="case-inputs">
                            {#each Object.entries(activeTestCase) as [key, value]}
                                {#if key === "tables" && activeTestCase.inputTables}
                                    <span class="result-title">Input</span>
                                    <HoverCopy text={stringifyForDisplay(value)}>
                                        {#each activeTestCase.inputTables as table (table.name)}
                                            <SqlTable {table} name={table.name} />
                                        {/each}
                                    </HoverCopy>
                                {:else if problem.params.find((x: any) => x.name === key)}
                                    <label for={key}>{key} =</label>
                                    <HoverCopy text={stringifyForDisplay( value, )}>
                                        <pre class="result-output">{stringifyForDisplay(
                                            value,
                                        )}</pre>
                                    </HoverCopy>
                                    {#if problem.params.find((x: any) => x.name === key)?.visualizeType}
                                        <div class="viz-wrap">
                                            <Visualization
                                                visualType={problem.params.find(
                                                    (x: any) => x.name === key,
                                                )?.visualizeType}
                                                data={typeof value === "string"
                                                    ? value
                                                    : JSON.stringify(value)}
                                                numNodes={getNumNodesForParam(
                                                    key,
                                                )}
                                            />
                                        </div>
                                    {/if}
                                {/if}
                            {/each}
                        </div>
                        <span class="result-title">Your Answer</span>
                        {#if activeTestCase.error}
                            <span class="result-status error">Error</span>
                            <HoverCopy text={activeTestCase.error}>
                                <pre class="result-output error">{activeTestCase.error}</pre>
                            </HoverCopy>
                        {:else}
                            <span class="result-status"></span>
                            <HoverCopy text={activeTestCase.output}>
                                {#if activeTestCase.outputTable}
                                    <SqlTable table={activeTestCase.outputTable} />
                                {:else}
                                    <pre class="result-output">{activeTestCase.output}</pre>
                                {/if}
                            </HoverCopy>
                        {/if}
                        {#if activeTestCase.correctAnswer}
                            <span class="result-title">Correct Answer</span>
                            <HoverCopy text={activeTestCase.correctAnswer}>
                                {#if activeTestCase.correctTable}
                                    <SqlTable table={activeTestCase.correctTable} />
                                {:else}
                                    <pre class="result-output">{activeTestCase.correctAnswer}</pre>
                                {/if}
                            </HoverCopy>
                        {/if}
                    </div>
                {/if}
            </div>
        {:else if activeMainTab === "console" && hasRunOnce}
            <div class="output-view">
                <div class="case-selector">
                    {#each testCaseResults as tc, i}
                        <div class="case-btn-wrap">
                            <button
                                class="output btn case-btn"
                                class:active={activeTestCaseIndex === i}
                                on:click={() => (activeTestCaseIndex = i)}
                            >
                                Case {i + 1}
                            </button>
                            <button
                                class="case-remove"
                                aria-label="Remove test case"
                                on:click={(e) => {
                                    e.stopPropagation();
                                    removeTestCase(i);
                                }}>✕</button
                            >
                        </div>
                    {/each}
                </div>

                {#if activeTestCase}
                    <div class="result-item">
                        <span class="result-title">Console</span>
                        <HoverCopy text={activeTestCase.logs || ""}>
                            <pre class="result-output">{activeTestCase.logs ||
                                ""}</pre>
                        </HoverCopy>
                    </div>
                {/if}
            </div>
        {:else if activeMainTab === "submission" && submissionFailure}
            <div class="submission-view">
                <div class="summary">
                    <span class="result-title incorrect"
                        >{submissionFailure.type === "tle" ? "TLE" : "Failed"} on
                        Test {submissionFailure.index + 1}</span
                    >
                </div>
                <div class="inputs">
                    <div class="result-title">Inputs</div>
                    <div class="kv-list">
                        {#if submissionFailure.testCase?.inputTables}
                            <HoverCopy text={stringifyForDisplay(submissionFailure.testCase.tables)}>
                                {#each submissionFailure.testCase.inputTables as table (table.name)}
                                    <SqlTable {table} name={table.name} />
                                {/each}
                            </HoverCopy>
                        {:else if submissionFailure.testCase}
                            {#each problem.params as p}
                                {#if submissionFailure.testCase[p.name] !== undefined}
                                    <div class="kv-row">
                                        <div>{p.name}:</div>
                                        <HoverCopy text={isStdio ? stringifyForDisplay(submissionFailure.testCase[p.name]) : (JSON.stringify(submissionFailure.testCase[p.name]) ?? "")}>
                                            <pre class="result-output">{isStdio
                                                ? stringifyForDisplay(submissionFailure.testCase[p.name])
                                                : truncateForDisplay(
                                                      JSON.stringify(
                                                          submissionFailure.testCase[
                                                              p.name
                                                          ],
                                                      ) ?? "",
                                                  )}</pre>
                                        </HoverCopy>
                                    </div>
                                {/if}
                            {/each}
                        {:else}
                            <div class="kv-row">
                                <span>No input details available.</span>
                            </div>
                        {/if}
                    </div>
                </div>
                <div class="outputs">
                    {#if submissionFailure.type === "tle"}
                        <div class="result-item">
                            <span class="result-title">Result</span>
                            <pre
                                class="result-output error">Time Limit Exceeded</pre>
                        </div>
                    {:else}
                        <div class="result-item">
                            <span class="result-title">Your Answer</span>
                            {#if submissionFailure.error}
                                <span class="result-status error">Error</span>
                                {#if getCrashHint(submissionFailure.error)}
                                    <pre class="result-output hint">{getCrashHint(submissionFailure.error)}</pre>
                                {/if}
                                <HoverCopy text={submissionFailure.error}>
                                    <pre class="result-output error">{submissionFailure.error}</pre>
                                </HoverCopy>
                            {:else}
                                <span class="result-status"></span>
                                <HoverCopy text={submissionFailure.yourAnswer}>
                                    {#if submissionFailure.testCase?.outputTable}
                                        <SqlTable table={submissionFailure.testCase?.outputTable} />
                                    {:else}
                                        <pre class="result-output">{submissionFailure.yourAnswer}</pre>
                                    {/if}
                                </HoverCopy>
                            {/if}
                        </div>
                        <div class="result-item">
                            <span class="result-title">Correct Answer</span>
                            <HoverCopy text={submissionFailure.expectedAnswer}>
                                {#if submissionFailure.testCase?.correctTable}
                                    <SqlTable table={submissionFailure.testCase?.correctTable} />
                                {:else}
                                    <pre class="result-output">{submissionFailure.expectedAnswer}</pre>
                                {/if}
                            </HoverCopy>
                        </div>
                    {/if}
                </div>
                <div class="use-case-action">
                    <button class="btn use-case-btn" on:click={useFailedTestCase}>
                        Use Test Case
                    </button>
                </div>
            </div>
        {:else if activeMainTab === "debugger" && debugState}
            <div class="debug-view">
                <div class="debug-case-selector">
                    {#each testCaseResults as _, i}
                        <button
                            class="btn case-btn debug-case-pill"
                            class:debug-current={debugTestCaseIndex === i}
                            title={debugTestCaseIndex === i ? "Currently running" : ""}
                        >
                            Case {i + 1}
                            {#if debugTestCaseIndex === i}
                                <span class="debug-run-dot"></span>
                            {/if}
                        </button>
                    {/each}
                </div>
                <div class="debug-header">
                    <span class="debug-status">
                        {#if debugState.status === "running"}
                            <span class="debug-dot running"></span> Running
                        {:else if debugState.status === "paused"}
                            <span class="debug-dot paused"></span> Paused at line {debugState.line}
                        {:else if debugState.status === "completed"}
                            <span class="debug-dot completed"></span> Completed
                        {:else if debugState.status === "error"}
                            <span class="debug-dot error"></span> Error
                        {:else if debugState.status === "stopped"}
                            <span class="debug-dot error"></span> Stopped
                        {/if}
                        {#if typeof debugState.testCase === "number"}
                            <span class="debug-case-label"
                                >· Case {debugState.testCase}{debugState.totalTestCases
                                    ? `/${debugState.totalTestCases}`
                                    : ""}</span
                            >
                        {/if}
                    </span>
                    {#if debugJobId && (debugState.status === "paused" || debugState.status === "running")}
                        <div class="debug-actions">
                            <Tooltip text="F10" pos="bottom">
                                <button class="btn btn-debug-action" on:click={() => debugAction("step")} disabled={isDebugRunning}>
                                    Step Over
                                </button>
                            </Tooltip>
                            <Tooltip text="F5" pos="bottom">
                                <button class="btn btn-debug-action" on:click={() => debugAction("continue")} disabled={isDebugRunning}>
                                    Continue
                                </button>
                            </Tooltip>
                            <Tooltip text="Shift+F5" pos="bottom">
                                <button class="btn btn-debug-action" on:click={() => debugAction("stop")} disabled={isDebugRunning}>
                                    Stop
                                </button>
                            </Tooltip>
                        </div>
                    {/if}
                </div>
                {#if debugState.status === "paused"}
                    <div class="debug-variables">
                        <div class="debug-section-title">Variables</div>
                        {#if debugState.vars && Object.keys(debugState.vars).length > 0}
                            <table class="debug-vars-table">
                                <tbody>
                                    {#each Object.entries(debugState.vars) as [key, value]}
                                        <tr>
                                            <td class="var-name">{key}</td>
                                            <td class="var-value">{value}</td>
                                        </tr>
                                    {/each}
                                </tbody>
                            </table>
                        {:else}
                            <div class="debug-placeholder">No local variables at this point.</div>
                        {/if}
                    </div>
                {/if}
                <div class="debug-variables">
                    <div class="debug-section-title">Output</div>
                    {#if debugCleanOutput.trim()}
                        <pre class="debug-output">{debugCleanOutput}</pre>
                    {:else}
                        <div class="debug-placeholder">No output yet.</div>
                    {/if}
                </div>
                {#if debugState.error}
                    <div class="result-item">
                        <span class="result-status error">Error</span>
                        <HoverCopy text={debugState.error}>
                            <pre class="result-output error">{debugState.error}</pre>
                        </HoverCopy>
                    </div>
                {/if}
            </div>
        {:else if activeMainTab === "debug-console" && debugState}
            <div class="debug-view repl-view">
                <div class="debug-header">
                    <span class="debug-status">
                        {#if debugState.status === "paused"}
                            <span class="debug-dot paused"></span> Paused at line {debugState.line}
                        {:else}
                            <span class="debug-dot running"></span>
                            {debugState.status === "running"
                                ? "Running"
                                : debugState.status === "completed"
                                  ? "Completed"
                                  : "Not paused"}
                        {/if}
                    </span>
                    <button
                        class="btn btn-debug-action"
                        on:click={() => (evalHistory = [])}
                        disabled={evalHistory.length === 0}
                    >
                        Clear
                    </button>
                    {#if debugJobId && (debugState.status === "paused" || debugState.status === "running")}
                        <div class="debug-actions">
                            <Tooltip text="F10" pos="bottom">
                                <button class="btn btn-debug-action" on:click={() => debugAction("step")} disabled={isDebugRunning}>
                                    Step Over
                                </button>
                            </Tooltip>
                            <Tooltip text="F5" pos="bottom">
                                <button class="btn btn-debug-action" on:click={() => debugAction("continue")} disabled={isDebugRunning}>
                                    Continue
                                </button>
                            </Tooltip>
                            <Tooltip text="Shift+F5" pos="bottom">
                                <button class="btn btn-debug-action" on:click={() => debugAction("stop")} disabled={isDebugRunning}>
                                    Stop
                                </button>
                            </Tooltip>
                        </div>
                    {/if}
                </div>
                <div class="repl-history" bind:this={replHistoryEl}>
                    {#each evalHistory as entry (entry.expr + entry.result + entry.error)}
                        <div class="repl-entry">
                            <div class="repl-input-line">
                                <span class="repl-prompt">&gt;</span>
                                <span class="repl-expr">{entry.expr}</span>
                            </div>
                            {#if entry.error}
                                <div class="repl-result repl-error">{entry.error}</div>
                            {:else}
                                <div class="repl-result">{entry.result}</div>
                            {/if}
                        </div>
                    {/each}
                    {#if evalHistory.length === 0}
                        <div class="debug-placeholder">
                            {#if debugState.status === "paused"}
                                Enter an expression to evaluate, e.g. <code>x + y</code> or
                                <code>arr.length</code>.
                            {:else}
                                Waiting for the debug session to pause...
                            {/if}
                        </div>
                    {/if}
                </div>
                <div class="repl-input-row">
                    <span class="repl-prompt">&gt;</span>
                    {#if completions.length > 0}
                        <div class="repl-completions">
                            {#each completions as c, i}
                                <button
                                    type="button"
                                    class="repl-completion"
                                    class:selected={i === completionIndex}
                                    on:mousedown={(e) => e.preventDefault()}
                                    on:click={() => {
                                        completionIndex = i;
                                        acceptCompletion();
                                    }}
                                >
                                    {c}
                                </button>
                            {/each}
                        </div>
                    {/if}
                    <input
                        class="repl-input"
                        type="text"
                        placeholder={debugState.status === "paused"
                            ? "Enter expression to evaluate"
                            : "Session must be paused to evaluate"}
                        value={evalInput}
                        bind:this={evalInputEl}
                        disabled={debugState.status !== "paused" || evalBusy || !debugJobId}
                        on:input={(e) => {
                            evalInput = (e.currentTarget as HTMLInputElement).value;
                            evalHistoryIndex = null;
                            computeCompletions();
                        }}
                        on:keydown={handleEvalKeydown}
                        on:keyup={(e) => {
                            if (
                                e.key === "ArrowLeft" ||
                                e.key === "ArrowRight" ||
                                e.key === "Home" ||
                                e.key === "End"
                            ) {
                                computeCompletions();
                            }
                        }}
                        on:click={() => computeCompletions()}
                        spellcheck="false"
                        autocomplete="off"
                    />
                </div>
            </div>
        {/if}
    </div>

    <div class="actions">
        <div class="layout-toggles">
            <!-- Toggle left (problem pane) - leftmost -->
            <Tooltip text={isMac ? "Cmd + B" : "Ctrl + B"} pos="right">
                <button
                    class="icon-btn"
                    aria-label={isLeftPaneVisible ? "Hide problem pane" : "Show problem pane"}
                    on:click={toggleProblemPaneVisibility}
                >
                    {#if isLeftPaneVisible}
                        <!-- Toggle left icon (panel on): split like reference -->
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                            aria-hidden="true"
                        >
                            <rect
                                x="3"
                                y="3"
                                width="18"
                                height="18"
                                rx="4"
                                stroke="currentColor"
                                stroke-width="2"
                            />
                            <path d="M9.5 3v18" stroke="currentColor" stroke-width="2" />
                        </svg>
                    {:else}
                        <!-- Toggle left icon (panel off) -->
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                            aria-hidden="true"
                        >
                            <rect
                                x="3"
                                y="3"
                                width="18"
                                height="18"
                                rx="4"
                                stroke="currentColor"
                                stroke-width="2"
                            />
                            <rect x="6.5" y="6.5" width="3" height="11" rx="1.5" fill="currentColor" />
                        </svg>
                    {/if}
                </button>
            </Tooltip>
            <!-- Toggle bottom (test case pane) -->
            <Tooltip text={isMac ? "Cmd + J" : "Ctrl + J"}>
                <button
                    class="icon-btn"
                    aria-label={isBottomPaneVisible ? "Hide panel" : "Show panel"}
                    on:click={togglePanelVisibility}
                >
                    {#if isBottomPaneVisible}
                        <!-- Toggle bottom icon (panel on): split like reference -->
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                            aria-hidden="true"
                        >
                            <rect
                                x="3"
                                y="3"
                                width="18"
                                height="18"
                                rx="4"
                                stroke="currentColor"
                                stroke-width="2"
                            />
                            <path d="M3 15h18" stroke="currentColor" stroke-width="2" />
                        </svg>
                    {:else}
                        <!-- Toggle bottom icon (panel off) -->
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                            aria-hidden="true"
                        >
                            <rect
                                x="3"
                                y="3"
                                width="18"
                                height="18"
                                rx="4"
                                stroke="currentColor"
                                stroke-width="2"
                            />
                            <rect x="6.5" y="15" width="11" height="3" rx="1.5" fill="currentColor" />
                        </svg>
                    {/if}
                </button>
            </Tooltip>
        </div>
        <div class="buttons">
            <div style="display: flex; align-items: center; margin-right: 8px;">
                {#if gameMode && gameStartTime > 0}
                    <GameModeTimer
                        startTime={gameStartTime}
                        stopped={gameFinished}
                        countdownSeconds={gameCountdownSeconds}
                        onExpired={() => dispatch('gameTimeExpired')}
                    />
                {/if}
                {#if !duel}<SaveStatus />{/if}
            </div>
            {#if isCheckingDocker}
                <div class="docker-error-msg">
                    <svg
                        class="spin"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        style="margin-right: 0.5rem;"
                    >
                        <path
                            d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2"
                            stroke="currentColor"
                            stroke-width="3"
                            stroke-linecap="round"
                        />
                    </svg>
                    {language === 'sql' ? 'Checking SQLite…' : 'Checking Docker...'}
                </div>
            {:else if language === 'sql' && imageStatus !== 'present'}
                <div class="docker-error-msg" role="status">
                    SQLite is required to run queries.
                    <LocalRuntimeLink {language} runtime={installedRuntime} />
                </div>
            {:else if grader === "disabled" && graderPlugin}
                <div class="docker-error-msg">
                    The grader is set to Docker.
                    <button class="link-btn" on:click={enableGrader} style="margin-left: 0.5rem;" title="Grade answers with the local Java runtime">Use local grader</button>
                </div>
            {:else if grader === "missing" && graderPlugin}
                <div class="docker-error-msg">
                    {#if graderInstalling}
                        Installing the grader… <a class="link-btn" href="/plugins" style="margin-left: 0.5rem;">See progress</a>
                    {:else}
                        Checking answers needs the grader (~130 MB).
                        <button class="link-btn" on:click={installGrader} style="margin-left: 0.5rem;" title="Installs the Java runtime used to check answers">Install grader</button>
                    {/if}
                </div>
            {:else if !isDockerRunning}
                <div class="docker-error-msg">
                    Docker engine not detected.
                    <button
                        class="link-btn"
                        on:click={refreshImageStatus}
                        style="margin-left: 0.5rem;">Check again</button
                    >
                    {#if isDesktopMode && !$page.data.isDemoSite}
                        <button
                            class="link-btn"
                            on:click={() => (showDockerSettings = true)}
                            style="margin-left: 0.5rem;">Configure</button
                        >
                    {/if}
                    <LocalRuntimeLink {language} runtime={installedRuntime} />
                </div>
            {:else}
                {#if !duel}
                <!-- Runtime image presence indicator + action -->
                <Tooltip
                    text={isPullingImage
                        ? `${Math.round(pullProgress * 100)}% ${pullStatusMessage} (${imageName})`
                        : imageStatus === "present"
                          ? `Local runtime ready${imageName ? ` (${imageName})` : ""}`
                          : `Download runtime ${imageName ? ` (${imageName})` : ""}`}
                >
                    <div class="runtime-status-container">
                        {#if isPullingImage}
                            <button
                                class="icon-btn progress-btn"
                                aria-label="Cancel download"
                                on:click={cancelPullImage}
                            >
                                <svg width="24" height="24" viewBox="0 0 24 24">
                                    <!-- Background circle -->
                                    <circle
                                        cx="12"
                                        cy="12"
                                        r="10"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-opacity="0.1"
                                        stroke-width="2"
                                    />
                                    <!-- Progress circle -->
                                    <circle
                                        cx="12"
                                        cy="12"
                                        r="10"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="2"
                                        stroke-dasharray="62.83"
                                        stroke-dashoffset={62.83 *
                                            (1 - pullProgress)}
                                        transform="rotate(-90 12 12)"
                                        stroke-linecap="round"
                                    />
                                    <!-- Stop square -->
                                    <rect
                                        x="9"
                                        y="9"
                                        width="6"
                                        height="6"
                                        fill="currentColor"
                                        rx="1"
                                    />
                                </svg>
                            </button>
                        {:else}
                            <button
                                class="icon-btn"
                                aria-label="Runtime image status"
                                class:non-button-hover={imageStatus ===
                                    "present"}
                                on:click={() => {
                                    if (
                                        imageStatus === "absent" ||
                                        imageStatus === "unknown"
                                    )
                                        pullRuntimeImage();
                                }}
                            >
                                {#if imageStatus === "present"}
                                    <!-- Check/ready icon -->
                                    <svg
                                        width="18"
                                        height="18"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        xmlns="http://www.w3.org/2000/svg"
                                    >
                                        <path
                                            d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10Z"
                                            fill="currentColor"
                                            fill-opacity="0.12"
                                        />
                                        <path
                                            d="M9 12.5l2 2 4-4"
                                            stroke="currentColor"
                                            stroke-width="2"
                                            stroke-linecap="round"
                                            stroke-linejoin="round"
                                        />
                                    </svg>
                                {:else}
                                    <!-- Download icon -->
                                    <svg
                                        width="18"
                                        height="18"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        xmlns="http://www.w3.org/2000/svg"
                                    >
                                        <path
                                            d="M12 3v10m0 0l-4-4m4 4l4-4"
                                            stroke="currentColor"
                                            stroke-width="2"
                                            stroke-linecap="round"
                                            stroke-linejoin="round"
                                        />
                                        <path
                                            d="M5 17h14v2a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-2Z"
                                            fill="currentColor"
                                            fill-opacity="0.12"
                                        />
                                    </svg>
                                {/if}
                            </button>
                        {/if}
                    </div>
                </Tooltip>
                {/if}
                <span
                    class="status"
                    class:correct={status == "accepted" ||
                        status == "sample-tests-passed"}
                    class:incorrect={status == "failed" ||
                        status == "sample-tests-failed" ||
                        status == "sample-tests-failed-tle" ||
                        status == "compilation-error" ||
                        status == "tle"}
                >
                    {#if runningMessage}
                        {runningMessage}
                    {:else}
                        {statusToString(status)}
                    {/if}
                </span>
                {#if status === "accepted" && (executionTimeMs != null || memoryKB != null)}
                    <span class="metrics">
                        {#if executionTimeMs != null}
                            <Tooltip text="Runtime">
                                <span class="metric">{executionTimeMs.toFixed(2)} ms</span>
                            </Tooltip>
                        {/if}
                        {#if memoryKB != null}
                            <Tooltip text="Memory usage">
                                <span class="metric">{(memoryKB / 1024).toFixed(1)} MB</span>
                            </Tooltip>
                        {/if}
                    </span>
                {/if}
                {#if !duel && isDebugSupported(language)}
                    <Tooltip text={localEngine ? "Debugging needs Docker for now" : debugBreakpoints.length === 0 ? "No breakpoint selected" : "Run in Debug mode"}>
                        <button
                            class="btn btn-debug"
                            on:click={handleDebugRun}
                            disabled={locked || localEngine || isLoading || !!debugJobId || debugBreakpoints.length === 0}
                            aria-label="Debug"
                        >
                            Debug
                        </button>
                    </Tooltip>
                {/if}
                <Tooltip text={isMac ? "Cmd + '" : "Ctrl + '"}>
                    <button
                        class="btn btn-secondary"
                        on:click={handleRun}
                        disabled={locked || isLoading || !!debugJobId}
                    >
                        Run
                    </button>
                </Tooltip>
                <Tooltip text={isMac ? "Cmd + Shift + '" : "Ctrl + Shift + '"}>
                    <button
                        class="btn btn-primary"
                        on:click={handleSubmit}
                        disabled={locked || isLoading || !!debugJobId}>Submit</button
                    >
                </Tooltip>
            {/if}
        </div>
    </div>
</div>

{#if problem.tableColumns}
    <SqlTablesDialog bind:this={tablesDialog} columns={problem.tableColumns} />
{/if}

<DockerSettingsModal
    open={showDockerSettings}
    onClose={() => (showDockerSettings = false)}
    onSaved={() => void refreshImageStatus()}
/>

<style>
    /* Main Panel */
    .panel {
        display: flex;
        flex-direction: column;
        background-color: var(--color-surface);
        border-top: 1px solid var(--color-border);
        min-height: min-content;
    }
    .panel.collapsed {
        height: auto;
        flex-shrink: 0;
    }

    /* Tabs */
    .tabs {
        display: flex;
        flex-shrink: 0;
        padding: 0 var(--spacing-3);
        border-bottom: 1px solid var(--color-border);
    }
    .tab {
        padding: var(--spacing-2) var(--spacing-3);
        border: none;
        background: none;
        cursor: pointer;
        font-size: 0.9rem;
        font-weight: 500;
        color: var(--color-text-secondary);
        border-bottom: 2px solid transparent;
    }
    .tab.active {
        color: var(--color-text-primary);
        border-bottom-color: var(--color-text-primary);
    }

    /* Content Area */
    .content {
        padding: var(--spacing-3);
        /* Keep scrollable content out of the panel's minimum height. */
        contain: size;
        min-height: 0;
        flex-grow: 1;
        overflow-y: auto;
    }
    .case-selector {
        display: flex;
        gap: var(--spacing-2);
        margin-bottom: var(--spacing-3);
    }
    .case-btn-wrap {
        position: relative;
        display: inline-block;
    }
    .case-btn-wrap:hover .case-remove {
        opacity: 1;
    }
    .case-btn {
        padding-right: calc(var(--spacing-4) + 8px);
        white-space: nowrap;
    }
    .case-remove {
        opacity: 0;
        position: absolute;
        top: -6px;
        right: -6px;
        width: 15px;
        height: 15px;
        border-radius: 50%;
        border: none;
        background: var(--color-bg);
        color: var(--color-text-secondary);
        font-size: 0.65rem;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
    }
    .case-remove:hover {
        background: var(--color-surface-hover);
    }
    .btn.active {
        text-decoration: underline;
        text-underline-offset: 5px;
        text-decoration-thickness: 2px;
    }
    .case-inputs label {
        font-family: var(--font-mono);
        font-size: 0.9rem;
        margin-bottom: var(--spacing-1);
        display: block;
    }
    .case-inputs textarea {
        width: 100%;
        padding: var(--spacing-2);
        border-radius: var(--border-radius);
        border: 1px solid var(--color-border-active);
        font-family: var(--font-mono);
        resize: vertical;
        background: var(--color-bg);
        color: var(--color-text);
    }
    .case-inputs textarea::-webkit-resizer {
        color: var(--color-surface);
    }
    .hide {
        display: none;
    }

    /* Output View */
    .output-view {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-2);
    }
    .result-item {
        font-family: var(--font-mono);
    }
    .result-title {
        font-weight: bold;
        margin-right: var(--spacing-2);
    }
    .result-status {
        font-weight: bold;
    }
    .result-status.error {
        color: var(--color-incorrect);
    }
    .result-output {
        margin-top: var(--spacing-1);
        background-color: var(--color-bg);
        padding: var(--spacing-2);
        border-radius: var(--border-radius);
    }
    .result-output.error {
        color: var(--color-incorrect);
    }
    .result-output.hint {
        color: var(--color-warning);
        font-size: 0.9em;
        border-left: 3px solid var(--color-warning);
        padding-left: var(--spacing-2);
    }

    /* Submission View */
    .submission-view {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-2);
    }
    .submission-view .summary {
        font-family: var(--font-mono);
    }
    .kv-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-family: var(--font-mono);
    }
    .kv-row {
        font-weight: 200;
        font-style: italic;
    }
    .use-case-action {
        display: flex;
        justify-content: flex-end;
        margin-top: var(--spacing-2);
    }
    .use-case-btn {
        background-color: var(--color-primary);
        color: var(--color-primary-text);
    }

    /* Actions Footer */

    .buttons {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        align-items: center;
        gap: var(--spacing-2);
        min-width: 0;
        margin-left: auto;
    }
    .layout-toggles {
        display: flex;
        align-items: center;
        gap: var(--spacing-2);
    }
    .actions {
        display: flex;
        flex-shrink: 0;
        margin-top: auto;
        flex-wrap: wrap;
        row-gap: var(--spacing-2);
        justify-content: space-between;
        align-items: center;
        padding: var(--spacing-2) var(--spacing-3);
        border-top: 1px solid var(--color-border);
    }

    .icon-btn {
        display: inline-flex;
        align-items: last baseline;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--color-text-secondary);
        cursor: pointer;
        transition:
            background-color 0.15s ease,
            color 0.15s ease,
            transform 0.1s ease;
    }
    .icon-btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }
    .spin {
        animation: spin 1s linear infinite;
    }
    @keyframes spin {
        from {
            transform: rotate(0deg);
        }
        to {
            transform: rotate(360deg);
        }
    }

    /* Button Styles */
    .btn {
        display: inline-flex;
        align-items: center;
        padding: var(--spacing-2) var(--spacing-4);
        border: none;
        background-color: var(--color-surface-hover);
        color: var(--color-text-primary);
        border-radius: var(--border-radius-sm);
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s ease-in-out;
        margin-left: var(--spacing-2);
        flex-shrink: 0;
        white-space: nowrap;
    }
    .btn:hover {
        transform: translateY(-2px);
    }
    .btn:active {
        transform: translateY(-1px);
    }
    .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
        transform: none;
    }
    .btn-primary {
        background-color: var(--color-primary);
        color: var(--color-primary-text);
    }
    .resizer {
        cursor: row-resize;
        height: 3px;
        opacity: 0;
        width: 100%;
        z-index: 10;
        position: fixed;
    }
    .incorrect {
        color: var(--color-incorrect);
    }
    .correct {
        color: var(--color-correct);
    }
    .status {
        color: var(--color-text-secondary);
    }
    .status.correct {
        color: var(--color-correct);
    }
    .status.incorrect {
        color: var(--color-incorrect);
    }
    .metrics {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
        margin-left: 12px;
        font-size: 0.8rem;
        color: var(--color-text-secondary);
        opacity: 0.8;
    }
    .metric {
        white-space: nowrap;
    }
    .runtime-status-container {
        display: flex;
        align-items: center;
    }
    .docker-error-msg {
        display: flex;
        align-items: center;
        color: var(--color-text-secondary);
        font-size: 0.85rem;
        padding: 0 0.5rem;
    }
    .progress-btn {
        width: 32px;
        height: 32px;
    }
    .progress-btn svg {
        width: 24px;
        height: 24px;
    }

    /* Link-like button */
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
    .reset-link {
        margin-left: auto;
        align-self: center;
    }

    /* --- Debugger --- */
    .btn-debug {
        background-color: transparent;
        border: 1px solid var(--color-border);
        padding: 4px 8px;
        border-radius: 4px;
        color: var(--color-text-secondary);
        transition: all 0.15s;
    }
    .btn-debug:hover {
        border-color: var(--color-highlight);
        color: var(--color-highlight);
    }
    .btn-debug:disabled {
        opacity: 0.4;
        cursor: not-allowed;
        border-color: var(--color-border);
        color: var(--color-text-secondary);
    }
    .btn-debug:disabled:hover {
        border-color: var(--color-border);
        color: var(--color-text-secondary);
    }
    .debug-view {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-3);
    }
    .debug-case-selector {
        display: flex;
        gap: var(--spacing-2);
        flex-wrap: wrap;
    }
    .debug-case-pill {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: default;
        white-space: nowrap;
    }
    .debug-case-pill:hover {
        transform: none;
    }
    .debug-case-pill.debug-current {
        border: 1px solid var(--color-highlight);
        color: var(--color-highlight);
        background-color: rgba(214, 158, 46, 0.12);
        font-weight: 700;
    }
    .debug-run-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #d69e2e;
        animation: pulse 1s infinite;
    }
    .debug-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--spacing-2);
        flex-wrap: wrap;
        position: sticky;
        top: calc(var(--spacing-3) * -1);
        z-index: 5;
        /* Opaque bar matching panel bg in both themes (surface can be translucent in dark) */
        background-color: var(--color-bg);
        background-image: linear-gradient(var(--color-surface), var(--color-surface));
        margin-left: calc(var(--spacing-3) * -1);
        margin-right: calc(var(--spacing-3) * -1);
        padding: var(--spacing-2) var(--spacing-3);
        border-bottom: 1px solid var(--color-border);
    }
    .debug-status {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 600;
        font-size: 0.9rem;
    }
    .debug-case-label {
        color: var(--color-text-secondary);
        font-weight: 500;
    }
    .debug-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        display: inline-block;
    }
    .debug-dot.running {
        background: #d69e2e;
        animation: pulse 1s infinite;
    }
    .debug-dot.paused {
        background: #3182ce;
    }
    .debug-dot.completed {
        background: #38a169;
    }
    .debug-dot.error {
        background: #e53e3e;
    }
    @keyframes pulse {
        0%,
        100% {
            opacity: 1;
        }
        50% {
            opacity: 0.4;
        }
    }
    .debug-actions {
        display: flex;
        gap: 6px;
    }
    .btn-debug-action {
        background-color: transparent;
        border: 1px solid var(--color-border);
        color: var(--color-text-secondary);
        padding: 4px 12px;
        border-radius: 4px;
        font-size: 0.8rem;
        cursor: pointer;
        transition: all 0.15s;
        margin-left: 0;
    }
    .btn-debug-action:hover {
        border-color: var(--color-highlight);
        color: var(--color-highlight);
        transform: none;
    }
    .btn-debug-action:disabled {
        opacity: 0.4;
        cursor: not-allowed;
    }
    .debug-variables {
        background: var(--color-bg);
        border-radius: var(--border-radius);
        padding: var(--spacing-2);
    }
    .debug-section-title {
        font-size: 0.8rem;
        font-weight: 600;
        color: var(--color-text-secondary);
        margin-bottom: var(--spacing-1);
    }
    .debug-vars-table {
        width: 100%;
        font-family: var(--font-mono);
        font-size: 0.82rem;
        border-collapse: collapse;
    }
    .debug-vars-table td {
        padding: 2px 8px;
        border-bottom: 1px solid var(--color-border);
    }
    .var-name {
        color: var(--color-highlight);
        width: 1%;
        white-space: nowrap;
        vertical-align: top;
    }
    .var-value {
        color: var(--color-text);
        word-break: break-all;
    }
    .debug-output {
        margin: 0;
        font-family: var(--font-mono);
        font-size: 0.82rem;
        color: var(--color-text);
        white-space: pre-wrap;
    }
    .debug-placeholder {
        font-size: 0.8rem;
        color: var(--color-text-secondary);
        font-style: italic;
        padding: var(--spacing-1) var(--spacing-2);
    }
    .repl-history {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-2);
        overflow-y: auto;
        flex: 1;
        min-height: 0;
    }
    .repl-view {
        height: 100%;
        min-height: 0;
    }    .repl-entry {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-family: var(--font-mono);
        font-size: 0.82rem;
    }
    .repl-input-line {
        color: var(--color-text-secondary);
    }
    .repl-prompt {
        color: var(--color-highlight);
        font-weight: 700;
        margin-right: 4px;
    }
    .repl-expr {
        color: var(--color-text-primary);
    }
    .repl-result {
        color: var(--color-text);
        white-space: pre-wrap;
        word-break: break-word;
        padding-left: 16px;
    }
    .repl-error {
        color: var(--color-incorrect);
    }
    .repl-input-row {
        display: flex;
        align-items: center;
        gap: 6px;
        border-top: 1px solid var(--color-border);
        padding-top: var(--spacing-2);
        position: relative;
    }
    .repl-completions {
        position: absolute;
        bottom: calc(100% + 6px);
        left: 0;
        right: 0;
        z-index: 20;
        display: flex;
        flex-direction: column;
        max-height: 180px;
        overflow-y: auto;
        background-color: var(--color-bg);
        border: 1px solid var(--color-border);
        border-radius: var(--border-radius-sm);
        box-shadow: 0 -4px 12px rgba(0, 0, 0, 0.2);
    }
    .repl-completion {
        text-align: left;
        padding: 4px 10px;
        font-family: var(--font-mono);
        font-size: 0.8rem;
        background: none;
        border: none;
        color: var(--color-text);
        cursor: pointer;
    }
    .repl-completion.selected {
        background: var(--color-third-bg);
        color: var(--color-highlight);
    }
    .repl-completion:hover {
        background: var(--color-third-bg);
    }
    .repl-input {
        flex: 1;
        font-family: var(--font-mono);
        font-size: 0.82rem;
        padding: 6px 8px;
        border: 1px solid var(--color-border);
        border-radius: var(--border-radius-sm);
        background: var(--color-surface);
        color: var(--color-text);
        outline: none;
    }
    .repl-input:focus {
        border-color: var(--color-highlight);
    }
    .repl-input:disabled {
        opacity: 0.5;
    }
</style>
