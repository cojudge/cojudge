import { runtimeSelection } from '$lib/duelRuntimes';
import '$lib/server/contestHistory'; // saves finished sessions to the host's history
import { addresses, guestRoom, reachable, sharedInvite, shareRoom, stopSharing } from '$lib/server/duelShare';
import { STDIO_STARTER_CODE, STDIO_PARAM, loadSamples, isStdioProblem } from '$lib/server/stdioProblem';
import { error, isHttpError, json } from '@sveltejs/kit';
import type { Setup } from '$lib/duelSetup';
import { languageNames } from '$lib/duelRuntimes';
import { readFile } from 'node:fs/promises';
import type { RequestHandler } from './$types';
import { createDuel, getDuel } from '$lib/server/duel';
import { loadAllCourses, loadAllProblemSummaries } from '$lib/server/courseCatalog';
import { resolveProblemFile } from '$lib/server/contentPaths';
import { availableStarters, detectRuntimes, selectEngine } from '$lib/server/duelLanguages';
import { duelsEnabled } from '$lib/server/duelsEnabled';

export const POST: RequestHandler = async ({ request, url }) => {
    if (!duelsEnabled()) error(403, 'Enable COJUDGE_DUELS=1 on the host server.');
    const { action, expectedRuntimes, slug, id, token, value, name, address, pick, practice, mode, target, setup } = await request.json();
    const remote = guestRoom.getStore();
    if (remote && (remote !== id || !['join', 'state', 'statement', 'quit', 'leave'].includes(action)))
        error(403, 'This invite only permits participating in its duel.');
    if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 32 || /[\x00-\x1f]/.test(name)))
        error(400, 'Choose a name of 1–32 characters.');
    if (action === 'catalog') {
        const [problems, courses] = await Promise.all([loadAllProblemSummaries(), loadAllCourses()]);
        return json({
            problems: problems.map(({ id, title, difficulty, category }) => ({ id, title, difficulty, category })),
            courses: courses.map(({ id, info }) => ({
                id, title: info.title, categories: info['problems-of-category']
            }))
        });
    }
    let title = '';
    if (action === 'create' && value !== undefined && (!Number.isInteger(value) || value < 1 || value > 86400))
        error(400, 'Choose 1 second to 24 hours.');
    if (action === 'add' || (action === 'create' && slug)) {
        if (typeof slug !== 'string' || slug.length > 512 || !/^[\w.-]+(?:\/[\w.-]+)?$/.test(slug))
            error(400, 'Invalid slug.');
        try {
            const metadata = JSON.parse(await readFile(await resolveProblemFile(slug, 'metadata.json'), 'utf8'));
            title = metadata.title || slug;
        } catch { error(404, 'Problem not found on this server.'); }
    }
    const room = action === 'create' ? createDuel(name?.trim()) : getDuel(id);
    if (remote && room.host.token === token) error(403, 'Host access is local only.');
    const key = action === 'create' ? room.host.token : action === 'join' ? room.join(name?.trim()).token : token;
    if (action === 'create' && (mode || practice === true)) room.setMode(key, practice === true ? 'solo' : mode);
    if (room.practice && key !== room.host.token) error(403, 'Private practice session.');
    let skipped = false;
    if (action === 'create' && setup && typeof setup === 'object') {
        const saved: Partial<Setup> = setup;
        const restore = (apply: () => void) => {
            try { apply(); } catch (err) {
                if (!isHttpError(err)) throw err;
                skipped = true;
            }
        };
        if (saved.duration !== undefined) restore(() => room.configure(key, 'set-timelimit', '', saved.duration));
        if (saved.countdown !== undefined) restore(() => room.configure(key, 'set-countdown', '', saved.countdown));
        if (room.mode === 'contest') {
            room.configure(key, 'compete', '', saved.hostCompetes === true ? 1 : 0);
            room.lock(key, saved.locked === true);
        }
        if (!room.practice && saved.guestsUnsandboxed === true) room.allowUnsandboxedGuests(key, true);
        for (const [language, engine] of Object.entries(saved.engines ?? {})) {
            if (Object.hasOwn(languageNames, language) && (engine === null || engine === 'plugin' || engine === 'docker'))
                room.runtimeChoices.set(language, engine);
        }
        if (!slug && !pick && (saved.problems?.length || saved.picks?.length)) {
            const catalog = await loadAllProblemSummaries();
            const titles = new Map(catalog.map(problem => [problem.id, problem.title]));
            for (const fixed of Array.isArray(saved.problems) ? saved.problems.slice(0, 100) : []) {
                if (!titles.has(fixed?.slug)) { skipped = true; continue; }
                restore(() => {
                    room.configure(key, 'add', fixed.slug, 0, titles.get(fixed.slug));
                    room.configure(key, 'set', fixed.slug, fixed.points);
                });
            }
            for (const pool of Array.isArray(saved.picks) ? saved.picks.slice(0, 100) : []) {
                if (!pool || !Array.isArray(pool.ids)) { skipped = true; continue; }
                restore(() => room.addRandom(key, pool, catalog));
            }
        }
    }
    if (action === 'create' && value !== undefined) room.configure(key, 'set-timelimit', '', value);
    if (action === 'create' && slug) room.configure(key, 'add', slug, 0, title);
    if (action === 'statement') {
        room.readableProblem(key, slug);
        const statement = await readFile(await resolveProblemFile(slug, 'statement.md'), 'utf8').catch(() => '');
        const meta = JSON.parse(await readFile(await resolveProblemFile(slug, 'metadata.json'), 'utf8'));
        // Allowlist the fields needed by the editor. Never send hints or solutions.
        const samples = isStdioProblem(meta) ? await loadSamples(slug) : null;
        // Column names let the SQL test case editor show its JSON rows as tables.
        // Send only those: the same file holds the reference query.
        const tableColumns = meta.mode === 'sql'
            ? await readFile(await resolveProblemFile(slug, 'official-tests.json'), 'utf8')
                .then((raw) => Object.fromEntries(Object.entries(JSON.parse(raw).schema as Record<string, object>)
                    .map(([name, columns]) => [name, Object.keys(columns)])))
                .catch(() => undefined)
            : undefined;
        return json({
            id: slug,
            mode: meta.mode,
            params: samples ? [{ name: STDIO_PARAM, type: 'string' }] : meta.params || [],
            testCases: samples
                ? (samples.length ? samples.map(s => ({ [STDIO_PARAM]: s.input })) : [{ [STDIO_PARAM]: '' }])
                : meta.testCases || [],
            statement: statement || meta.description || meta.title,
            examples: meta.examples?.length ? meta.examples : samples || [],
            starterCode: await availableStarters(
                samples ? { ...STDIO_STARTER_CODE, ...meta.starterCode } : meta.starterCode ?? {},
                !remote || room.guestsUnsandboxed, room.engines
            ),
            ...(tableColumns ? { tableColumns } : {})
        });
    }
    const desktopHost = !remote && globalThis.__cojudgeDuelHandler && key === room.host.token;
    if (['runtimes', 'runtime', 'start'].includes(action)) {
        if (key !== room.host.token) error(403, 'Only the host can configure runtimes.');
        const allowLocal = room.practice || room.guestsUnsandboxed;
        const choices = new Map(room.runtimeChoices);
        const rows = await detectRuntimes(allowLocal, choices);
        if (room.started || room.state().finished) error(409, 'Runtime settings are locked.');
        if (allowLocal !== (room.practice || room.guestsUnsandboxed))
            error(409, 'Guest access changed. Refresh the runtime list.');
        if (rows.some(row => choices.get(row.language) !== room.runtimeChoices.get(row.language)))
            error(409, 'Runtime choices changed. Refresh and try again.');
        if (action === 'runtime') {
            selectEngine(rows, target, value, allowLocal);
            room.runtimeChoices.set(target, value);
        }
        if (action !== 'start') return json({ rows, allowLocal, engines: Object.fromEntries(room.runtimeChoices) });
        if (!rows.some(row => row.selected)) error(409, 'Enable at least one available runtime before starting.');
        if (rows.some(row => row.unavailable) ||
            (expectedRuntimes !== undefined && expectedRuntimes !== runtimeSelection(rows)))
            error(409, 'Runtime availability changed. Review the updated choices before starting.');
        room.engines.clear();
        for (const row of rows) if (row.selected) room.engines.set(row.language, row.selected);
    }
    if (action === 'end' || action === 'quit' || action === 'leave' || action === 'cancel') {
        room.exit(key, action);
        if (!room.started && key !== room.host.token) return json({ ...room.state(), left: true });
    } else if (action === 'mode') {
        room.setMode(key, mode);
        if (room.practice) stopSharing(room.id);
    } else if (action === 'kick') {
        const who = target ?? slug;
        if (typeof who !== 'string') error(400, 'Choose a player to remove.');
        room.kick(key, who);
    } else if (action === 'guest-local') {
        room.allowUnsandboxedGuests(key, value === 1);
    } else if (action === 'lock' || action === 'unlock') {
        room.lock(key, action === 'lock');
    } else if (action === 'rename') {
        if (!name || key !== room.host.token || room.started || room.endedAt) error(403, 'Only the lobby host can change this name.');
        room.host.name = name.trim();
    } else if (action === 'add-random' || (action === 'create' && pick)) {
        if (!pick || key !== room.host.token) error(403, 'Only the host can add random picks.');
        room.addRandom(key, pick, await loadAllProblemSummaries());
    } else if (action === 'share' || action === 'unshare') {
        if (!desktopHost || room.practice) error(403, 'Only the desktop host can manage invites.');
        if (action === 'share') await shareRoom(room, address);
        else stopSharing(room.id);
    } else if (!['create', 'join', 'state'].includes(action)) {
        room.configure(key, action, slug, value, title);
    }
    // A web host browsing on localhost needs a network address to share; loopback links only work on this computer.
    let lan: string[] | undefined, lanBlocked: boolean | undefined;
    if (!remote && !desktopHost && key === room.host.token && !room.practice) {
        const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
        const { all, open } = await reachable(port);
        lan = open;
        lanBlocked = all.length > 0 && open.length === 0;
    }
    const snapshot = key === room.host.token && !room.started && (!room.endedAt || action === 'cancel') && action !== 'state'
        ? room.setup(action === 'cancel') : undefined;
    return json({ ...room.state(key), setup: snapshot, skipped, lan, lanBlocked, remoteGuest: remote ? true : undefined, token: ['create', 'join'].includes(action) ? key : undefined, ...(desktopHost ? {
        addresses: addresses(), invite: sharedInvite(room.id)
    } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
};
