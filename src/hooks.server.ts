import { startCleanupCron, stopCleanupCron } from '$lib/server/cleanup';
import { ensureUserContentSeeded } from '$lib/server/contentPaths';
import { BUNDLED_RUNTIMES_DIR, ensureBundledRuntimes } from '$lib/server/plugins';
import path from 'node:path';
import process from 'node:process';

// Seed ~/cojudge/problems + ~/cojudge/courses from the bundled content on
// first start. Missing files only — never overwrites user edits.
void ensureUserContentSeeded();

// Desktop installers ship the Java grader as an offline bundle: install it
// once, as if picked on the Plugins page (no-op when there is none).
void ensureBundledRuntimes(path.join(process.cwd(), BUNDLED_RUNTIMES_DIR), {
    log: (msg) => console.log(`[cojudge] ${msg}`)
});

declare global {
    var __cleanup_cron_started: boolean | undefined;
    var __cojudge_shutdown_registered: boolean | undefined;
    var __cojudgeShutdown: (() => Promise<void>) | undefined;
}

// Prevent multiple cron jobs in development
if (!globalThis.__cleanup_cron_started) {
    startCleanupCron();
    globalThis.__cleanup_cron_started = true;
}

globalThis.__cojudgeShutdown = stopCleanupCron;
if (!globalThis.__cojudge_shutdown_registered) {
    process.once('sveltekit:shutdown', () => void stopCleanupCron());
    globalThis.__cojudge_shutdown_registered = true;
}
