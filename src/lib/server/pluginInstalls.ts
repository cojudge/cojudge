/**
 * Background plugin installs for the web UI, mirroring imagePuller.ts.
 *
 * A large pack can take a while to download, unpack and copy, so install /
 * upgrade does not hold the POST request open: `startPluginInstall` runs
 * the (shared) installer in the background with an AbortController and
 * records structured progress, `getCurrentPluginInstall` is polled by the
 * Plugins page, and `cancelPluginInstall` aborts the work. The job keeps
 * running if the user navigates away and is picked up again on return.
 *
 * Only one install runs at a time: everything (including the final swap
 * into the plugins folder) is safer serialised, and the UI only ever
 * starts one. The most recent finished job is retained so a poller that
 * was mid-flight still learns the outcome (success/failure/cancelled)
 * instead of polling a vanished job; it is replaced by the next install.
 */
import { getInstalled, install, upgrade } from './plugins';

export type PluginInstallPhase = 'resolve' | 'download' | 'verify' | 'extract' | 'stage' | 'installing' | 'prepare' | 'requires' | 'done';

export interface PluginInstallProgress {
	phase: PluginInstallPhase;
	/** Download only: bytes received so far. */
	received?: number;
	/** Download: total bytes when known. Stage: total problem/course entries. */
	total?: number;
	/** 0..1 when the work left in this phase is measurable. */
	fraction?: number;
	/** Stage only: entries copied so far. */
	current?: number;
	/** Stage only: 'problems' | 'courses'. */
	section?: string;
	/** Set while a required plugin (e.g. the Java grader for C++) installs. */
	dependency?: string;
	/** Requires only: the plugin about to be installed. */
	id?: string;
}

export interface PluginInstallPlugin {
	id: string;
	name: string;
	version: string;
	description: string;
	source: string;
	enabled: boolean;
}

export interface PluginInstallJob {
	id: string;
	action: 'install' | 'upgrade';
	/** Install source as requested; recorded source for upgrades. */
	source: string;
	/** Plugin id for upgrades (installs learn their id only at the end). */
	targetId?: string;
	/** Human label: catalog/install source, or the plugin name for upgrades. */
	label: string;
	status: 'running' | 'succeeded' | 'failed' | 'cancelled';
	progress: PluginInstallProgress;
	startedAt: number;
	finishedAt?: number;
	error?: string;
	plugin?: PluginInstallPlugin;
}

interface RunningInstall {
	job: PluginInstallJob;
	controller: AbortController;
	settled: Promise<PluginInstallJob>;
}

let active: RunningInstall | null = null;
let latest: PluginInstallJob | null = null;

export class PluginInstallInProgressError extends Error {
	job: PluginInstallJob;
	constructor(job: PluginInstallJob) {
		super('Another plugin install is already in progress');
		this.name = 'PluginInstallInProgressError';
		this.job = job;
	}
}

function snapshot(job: PluginInstallJob): PluginInstallJob {
	return { ...job, progress: { ...job.progress }, plugin: job.plugin ? { ...job.plugin } : undefined };
}

/** The running install, or the most recently finished one, or null. */
export function getCurrentPluginInstall(): PluginInstallJob | null {
	const job = active?.job ?? latest;
	return job ? snapshot(job) : null;
}

export function isPluginInstallRunning(): boolean {
	return active !== null;
}

/** Resolves with the job once it succeeds, fails or is cancelled. */
export function whenPluginInstallSettled(id: string): Promise<PluginInstallJob | null> {
	if (active?.job.id === id) return active.settled;
	if (latest?.id === id) return Promise.resolve(snapshot(latest));
	return Promise.resolve(null);
}

export function startPluginInstall(input: {
	action: 'install' | 'upgrade';
	source?: string;
	id?: string;
	/** Shown instead of the source (e.g. the uploaded file's name). */
	label?: string;
	/** Recorded in install.json instead of the source (uploads live in a temp dir). */
	recordSource?: string;
}): PluginInstallJob {
	if (active) throw new PluginInstallInProgressError(snapshot(active.job));

	let source: string;
	let targetId: string | undefined;
	let label: string;
	if (input.action === 'upgrade') {
		const id = input.id ?? '';
		const p = getInstalled(id);
		if (!p) throw new Error(`Plugin '${id}' is not installed`);
		if (!p.source) throw new Error(`Plugin '${id}' has no recorded source`);
		source = p.source;
		targetId = id;
		label = p.name;
	} else {
		source = input.source ?? '';
		label = input.label ?? source;
	}

	const controller = new AbortController();
	const job: PluginInstallJob = {
		id: crypto.randomUUID(),
		action: input.action,
		source,
		targetId,
		label,
		status: 'running',
		progress: { phase: 'resolve' },
		startedAt: Date.now()
	};
	latest = null;

	const onProgress = (p: PluginInstallProgress) => {
		if (job.status === 'running') job.progress = { ...p };
	};
	// `as any`: the shared JS installer's inferred option types only know `log`.
	const opts = { signal: controller.signal, onProgress, recordSource: input.recordSource } as any;
	const work = input.action === 'upgrade' ? upgrade(targetId as string, opts) : install(source, opts);

	const running: RunningInstall = { job, controller, settled: Promise.resolve(snapshot(job)) };
	active = running;
	running.settled = (async (): Promise<PluginInstallJob> => {
		try {
			const p = await work;
			job.status = 'succeeded';
			job.progress = { phase: 'done', fraction: 1 };
			if (p) {
				const { dir: _dir, ...rest } = p;
				job.plugin = rest;
			}
		} catch (error) {
			if (controller.signal.aborted || (error as { name?: string })?.name === 'AbortError') {
				job.status = 'cancelled';
				job.error = 'Install cancelled';
			} else {
				job.status = 'failed';
				job.error = error instanceof Error ? error.message : 'Plugin install failed';
			}
		} finally {
			job.finishedAt = Date.now();
			if (active === running) {
				active = null;
				latest = job;
			}
		}
		return snapshot(job);
	})();

	return snapshot(job);
}

/** Abort the running install (optionally only the one with this job id). */
export function cancelPluginInstall(id?: string): boolean {
	if (!active) return false;
	if (id && active.job.id !== id) return false;
	active.controller.abort();
	return true;
}
