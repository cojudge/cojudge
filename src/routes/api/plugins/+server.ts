import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	fetchCatalog,
	getPluginsDir,
	listInstalled,
	setEnabled,
	uninstall,
	validId
} from '$lib/server/plugins';
import {
	PluginInstallInProgressError,
	cancelPluginInstall,
	getCurrentPluginInstall,
	isPluginInstallRunning,
	startPluginInstall
} from '$lib/server/pluginInstalls';
import { isExamModeEnabled } from '$lib/server/examMode';
import { loadAllCourses, loadCoreCourses, setCoreCourseEnabled } from '$lib/server/courseCatalog';

/** Course ids (bundled blind75/nc150, user courses) — wider than plugin ids. */
const COURSE_ID_RE = /^[a-z0-9][a-z0-9_-]*$/i;

/**
 * Problem-pack plugins.
 *   GET  /api/plugins              installed plugins (+ catalog with ?catalog=1),
 *                                  plus `install`: the current/last background
 *                                  install job (progress + status), or null.
 *                                  Also `builtinCourses` (core problem sets and
 *                                  their on/off state) and `visibleCourseCount`.
 *   POST /api/plugins {action, id?, source?}
 *        action: install | upgrade  -> starts a background install job, 202 {job}
 *                cancelInstall      -> aborts the running job, {cancelled, job}
 *                uninstall | enable | disable (rejected while an install runs)
 *                enableCourse | disableCourse
 *                                 -> show/hide a built-in problem set's tab
 * Same operations as `cojudge plugin ...` (shared code in bin/lib/plugins.js).
 */
export const GET: RequestHandler = async ({ url }) => {
	const installed = listInstalled().map(({ dir: _dir, ...p }) => p);
	const install = getCurrentPluginInstall();
	const [builtinCourses, visible] = await Promise.all([loadCoreCourses(), loadAllCourses()]);
	const extra = { builtinCourses, visibleCourseCount: visible.length };
	if (url.searchParams.get('catalog') !== '1') {
		return json({ installed, pluginsDir: getPluginsDir(), install, ...extra });
	}
	try {
		return json({ installed, pluginsDir: getPluginsDir(), catalog: await fetchCatalog(), install, ...extra });
	} catch (error) {
		// Offline is normal for Cojudge: still return what is installed.
		const message = error instanceof Error ? error.message : 'Could not load the plugin catalog';
		return json({ installed, pluginsDir: getPluginsDir(), catalog: [], catalogError: message, install, ...extra });
	}
};

export const POST: RequestHandler = async ({ request }) => {
	if (isExamModeEnabled()) {
		return json({ error: 'Plugins cannot be changed in exam mode' }, { status: 403 });
	}
	let body: { action?: string; id?: string; source?: string };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Expected a JSON body' }, { status: 400 });
	}
	const { action, id, source } = body;
	try {
		switch (action) {
			case 'install': {
				// The web UI installs only GitHub sources; local paths are CLI-only.
				if (typeof source !== 'string' || !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(@[A-Za-z0-9._/-]+)?$|^https:\/\/github\.com\//.test(source)) {
					return json({ error: 'Expected source as owner/repo or a https://github.com URL' }, { status: 400 });
				}
				return json({ job: startPluginInstall({ action: 'install', source }) }, { status: 202 });
			}
			case 'upgrade': {
				if (typeof id !== 'string' || !validId(id)) {
					return json({ error: 'Expected a plugin id' }, { status: 400 });
				}
				return json({ job: startPluginInstall({ action: 'upgrade', id }) }, { status: 202 });
			}
			case 'cancelInstall':
				return json({ cancelled: cancelPluginInstall(id), job: getCurrentPluginInstall() });
			case 'uninstall':
			case 'enable':
			case 'disable': {
				if (typeof id !== 'string' || !validId(id)) {
					return json({ error: 'Expected a plugin id' }, { status: 400 });
				}
				if (isPluginInstallRunning()) {
					return json(
						{
							error: 'A plugin install is in progress. Cancel it before making other changes.',
							job: getCurrentPluginInstall()
						},
						{ status: 409 }
					);
				}
				if (action === 'uninstall') return json(uninstall(id));
				return json({ plugin: setEnabled(id, action === 'enable') });
			}
			case 'enableCourse':
			case 'disableCourse': {
				if (typeof id !== 'string' || !COURSE_ID_RE.test(id)) {
					return json({ error: 'Expected a course id' }, { status: 400 });
				}
				if (isPluginInstallRunning()) {
					return json(
						{
							error: 'A plugin install is in progress. Cancel it before making other changes.',
							job: getCurrentPluginInstall()
						},
						{ status: 409 }
					);
				}
				try {
					return json({ course: await setCoreCourseEnabled(id, action === 'enableCourse') });
				} catch (error) {
					// Unknown set, or hiding the last visible one: the caller's fault.
					const message = error instanceof Error ? error.message : 'Could not change the problem set';
					return json({ error: message }, { status: 400 });
				}
			}
			default:
				return json({ error: `Unknown action '${action}'` }, { status: 400 });
		}
	} catch (error) {
		if (error instanceof PluginInstallInProgressError) {
			return json({ error: error.message, job: error.job }, { status: 409 });
		}
		const message = error instanceof Error ? error.message : 'Plugin operation failed';
		return json({ error: message }, { status: 500 });
	}
};
