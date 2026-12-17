import { json } from '@sveltejs/kit';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { RequestHandler } from './$types';
import { ARCHIVE_RE } from '$lib/server/plugins';
import { PluginInstallInProgressError, startPluginInstall, whenPluginInstallSettled } from '$lib/server/pluginInstalls';
import { isExamModeEnabled } from '$lib/server/examMode';

/**
 * Install a plugin from files picked in the browser (offline bundles from
 * `cojudge plugin pack`, or a GitHub "Source code (zip)" download).
 *
 * Files are sent in chunks below adapter-node's default 512 KB body limit,
 * so bundles of a few hundred MB work without raising it for every route.
 * Several files can go into one upload: the first is installed, the rest
 * sit next to it so a runtime finds its required bundle (the Java grader)
 * without the network.
 *   POST ?name=<file>                               -> {upload}  (new upload, first file)
 *   POST ?upload=<id>&name=<file>                   -> {ok}      (adds another file)
 *   POST ?upload=<id>&name=<file>&offset=<n> (bytes) -> {received}
 *   POST ?upload=<id>&done=1                        -> 202 {job} (installs the first file)
 *   DELETE ?upload=<id>                             -> drops it
 * Uploaded files are removed once the install settles.
 */
const MAX_UPLOAD = 2 * 1024 * 1024 * 1024;
const UPLOAD_DIR = path.join(os.tmpdir(), 'cojudge-plugin-uploads');
const uploads = new Map<string, { dir: string; main: string; sizes: Map<string, number>; total: number }>();

function cleanup(id: string) {
	const u = uploads.get(id);
	uploads.delete(id);
	if (u) fs.rmSync(u.dir, { recursive: true, force: true });
}

function fileName(url: URL): string | null {
	const name = path.basename(url.searchParams.get('name') ?? '');
	return ARCHIVE_RE.test(name) ? name : null;
}

export const POST: RequestHandler = async ({ request, url }) => {
	if (isExamModeEnabled()) {
		return json({ error: 'Plugins cannot be changed in exam mode' }, { status: 403 });
	}
	const id = url.searchParams.get('upload');
	const name = fileName(url);
	if (!id) {
		if (!name) return json({ error: 'Choose a .cojudge plugin file (or a .zip / .tar.gz)' }, { status: 400 });
		const upload = crypto.randomUUID();
		// One folder per upload, keeping the original names: the installer
		// reports them, and required bundles are looked up next to the main one.
		const dir = path.join(UPLOAD_DIR, upload);
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, name), '');
		uploads.set(upload, { dir, main: name, sizes: new Map([[name, 0]]), total: 0 });
		return json({ upload });
	}
	const u = uploads.get(id);
	if (!u) return json({ error: 'Unknown upload; start again' }, { status: 404 });

	if (url.searchParams.get('done') === '1') {
		try {
			const job = startPluginInstall({
				action: 'install',
				source: path.join(u.dir, u.main),
				label: u.main,
				recordSource: `file:${u.main}`
			});
			void whenPluginInstallSettled(job.id).finally(() => cleanup(id));
			return json({ job }, { status: 202 });
		} catch (error) {
			cleanup(id);
			if (error instanceof PluginInstallInProgressError) {
				return json({ error: error.message, job: error.job }, { status: 409 });
			}
			return json({ error: error instanceof Error ? error.message : 'Install failed' }, { status: 500 });
		}
	}

	if (!name) return json({ error: 'Choose a .cojudge plugin file (or a .zip / .tar.gz)' }, { status: 400 });
	if (!url.searchParams.has('offset')) {
		if (!u.sizes.has(name)) {
			fs.writeFileSync(path.join(u.dir, name), '');
			u.sizes.set(name, 0);
		}
		return json({ ok: true });
	}
	const size = u.sizes.get(name);
	if (size === undefined) return json({ error: `Unknown file ${name}` }, { status: 404 });
	const offset = Number(url.searchParams.get('offset'));
	if (offset !== size) {
		return json({ error: `Expected offset ${size}`, received: size }, { status: 409 });
	}
	const chunk = Buffer.from(await request.arrayBuffer());
	if (chunk.length === 0) return json({ error: 'Empty chunk' }, { status: 400 });
	if (u.total + chunk.length > MAX_UPLOAD) {
		cleanup(id);
		return json({ error: 'Plugin files too large' }, { status: 413 });
	}
	fs.appendFileSync(path.join(u.dir, name), chunk);
	u.sizes.set(name, size + chunk.length);
	u.total += chunk.length;
	return json({ received: size + chunk.length });
};

export const DELETE: RequestHandler = async ({ url }) => {
	const id = url.searchParams.get('upload');
	if (id) cleanup(id);
	return json({ ok: true });
};
