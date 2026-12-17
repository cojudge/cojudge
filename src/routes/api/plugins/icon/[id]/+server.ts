import fs from 'node:fs';
import path from 'node:path';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ICON_FILE, getInstalled, validId } from '$lib/server/plugins';

/** GET /api/plugins/icon/<id>: the icon.png bundled in an installed plugin (works offline). */
export const GET: RequestHandler = async ({ params }) => {
	if (!validId(params.id)) error(400, 'Bad plugin id');
	const p = getInstalled(params.id);
	if (!p) error(404, 'Not installed');
	const file = path.join(p.dir, ICON_FILE);
	if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) error(404, 'No icon');
	return new Response(fs.readFileSync(file), {
		headers: {
			'Content-Type': 'image/png',
			// The page adds ?v=<installedAt>, so a reinstall gets a fresh URL.
			'Cache-Control': 'private, max-age=86400',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};
