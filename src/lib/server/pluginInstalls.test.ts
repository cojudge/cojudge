import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./plugins', () => ({
	install: vi.fn(),
	upgrade: vi.fn(),
	getInstalled: vi.fn()
}));

const fakePlugin = {
	id: 'google-prep',
	name: 'Google Prep',
	version: '1.2.3',
	description: 'prep',
	source: 'x/google-prep',
	enabled: true,
	dir: '/plugins/google-prep',
	installedAt: 123
};

describe('pluginInstalls (background install jobs)', () => {
	beforeEach(() => {
		vi.resetModules();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.clearAllMocks();
	});

	it('runs an install to success, reporting progress and the result', async () => {
		const plugins: any = await import('./plugins');
		const jobs: any = await import('./pluginInstalls');
		plugins.install.mockImplementation(async (_src: string, opts: any) => {
			opts.onProgress({ phase: 'download', received: 5, total: 10, fraction: 0.5 });
			opts.onProgress({ phase: 'done', fraction: 1 });
			return fakePlugin;
		});

		expect(jobs.getCurrentPluginInstall()).toBeNull();
		const job = jobs.startPluginInstall({ action: 'install', source: 'x/google-prep' });
		expect(job).toMatchObject({ action: 'install', source: 'x/google-prep', status: 'running' });

		// Only one install at a time.
		expect(() => jobs.startPluginInstall({ action: 'install', source: 'x/other' })).toThrow(
			jobs.PluginInstallInProgressError
		);

		const settled = await jobs.whenPluginInstallSettled(job.id);
		expect(settled).toMatchObject({
			id: job.id,
			status: 'succeeded',
			progress: { phase: 'done', fraction: 1 },
			plugin: { id: 'google-prep', name: 'Google Prep', version: '1.2.3' }
		});
		expect(settled.plugin.dir).toBeUndefined();
		// The finished job stays visible to a poller that missed the transition.
		expect(jobs.getCurrentPluginInstall()).toMatchObject({ id: job.id, status: 'succeeded' });
		expect(jobs.isPluginInstallRunning()).toBe(false);
	});

	it('cancelling aborts the installer and settles as cancelled', async () => {
		const plugins: any = await import('./plugins');
		const jobs: any = await import('./pluginInstalls');
		plugins.install.mockImplementation(
			(_src: string, opts: any) =>
				new Promise((_resolve, reject) => {
					opts.onProgress({ phase: 'download', received: 1, total: 100, fraction: 0.01 });
					opts.signal.addEventListener('abort', () => {
						const e = new Error('aborted');
						e.name = 'AbortError';
						reject(e);
					});
				})
		);

		const job = jobs.startPluginInstall({ action: 'install', source: 'x/google-prep' });
		expect(jobs.cancelPluginInstall('some-other-job')).toBe(false);
		expect(jobs.cancelPluginInstall(job.id)).toBe(true);

		const settled = await jobs.whenPluginInstallSettled(job.id);
		expect(settled).toMatchObject({ status: 'cancelled', error: 'Install cancelled' });
		expect(jobs.cancelPluginInstall()).toBe(false);
	});

	it('records installer failures with their message', async () => {
		const plugins: any = await import('./plugins');
		const jobs: any = await import('./pluginInstalls');
		plugins.install.mockRejectedValue(new Error('Repository x/nope not found (HTTP 404)'));

		const job = jobs.startPluginInstall({ action: 'install', source: 'x/nope' });
		const settled = await jobs.whenPluginInstallSettled(job.id);
		expect(settled).toMatchObject({ status: 'failed', error: 'Repository x/nope not found (HTTP 404)' });
	});

	it('upgrades by plugin id using its recorded source', async () => {
		const plugins: any = await import('./plugins');
		const jobs: any = await import('./pluginInstalls');
		plugins.getInstalled.mockReturnValue({ ...fakePlugin, name: 'Google Prep' });
		plugins.upgrade.mockResolvedValue({ ...fakePlugin, version: '2.0.0' });

		const job = jobs.startPluginInstall({ action: 'upgrade', id: 'google-prep' });
		expect(job).toMatchObject({ action: 'upgrade', targetId: 'google-prep', label: 'Google Prep', source: 'x/google-prep' });
		expect(plugins.upgrade).toHaveBeenCalledWith('google-prep', expect.objectContaining({ signal: expect.any(AbortSignal) }));

		const settled = await jobs.whenPluginInstallSettled(job.id);
		expect(settled).toMatchObject({ status: 'succeeded', plugin: { version: '2.0.0' } });
	});

	it('refuses to upgrade a plugin that is not installed', async () => {
		const plugins: any = await import('./plugins');
		const jobs: any = await import('./pluginInstalls');
		plugins.getInstalled.mockReturnValue(null);
		expect(() => jobs.startPluginInstall({ action: 'upgrade', id: 'nope' })).toThrow(/not installed/);
		expect(jobs.getCurrentPluginInstall()).toBeNull();
	});
});
