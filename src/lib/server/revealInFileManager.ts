import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

/**
 * Show a path in the OS file manager. Files are revealed (selected in their
 * folder); folders are opened.
 */
export function revealInFileManager(target: string, isFolder = false): void {
	const platform = os.platform();
	const done = (err: Error | null) => {
		if (err) console.error('[reveal] failed to open file manager:', err.message);
	};
	if (platform === 'darwin') {
		execFile('open', isFolder ? [target] : ['-R', target], done);
	} else if (platform === 'win32') {
		// explorer.exe exits with code 1 even on success; ignore its status.
		execFile('explorer.exe', isFolder ? [target] : [`/select,${target}`], () => {});
	} else {
		execFile('xdg-open', [isFolder ? target : path.dirname(target)], done);
	}
}
