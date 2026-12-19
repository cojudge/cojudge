import fs from 'node:fs/promises';
import path from 'node:path';
import { readDerivedCached, readTextCached } from './textFileCache';
import { anyPluginForCourse, listDisabledCourses, pluginForCourse, setCourseEnabled } from './plugins';

export type CourseInfo = {
    title: string;
    description: string;
    'category-order': string[];
    'problems-of-category': Record<string, string[]>;
    /** Optional per-course display numbers (problem id -> number shown
     *  in place of the metadata title prefix). */
    'problem-numbers'?: Record<string, number>;
    /** Optional display labels for category keys ("dp-1d" ->
     *  "1-D Dynamic Programming"); unlisted keys are prettified. */
    'category-labels'?: Record<string, string>;
};

export type Course = {
    id: string;
    info: CourseInfo;
};

/** A course that belongs to Cojudge itself (bundled or kept in ~/cojudge),
 *  as opposed to one shipped by a plugin pack. `enabled` is the user's
 *  show/hide choice for its tab (see listDisabledCourses in plugins.js). */
export type CoreCourse = {
    id: string;
    title: string;
    description: string;
    problems: number;
    enabled: boolean;
};

export type ProblemSummary = {
    id: string;
    title: string;
    difficulty: string;
    link?: string;
    category?: string;
    statement?: string;
    /** Course-specific display number (see CourseInfo['problem-numbers']). */
    courseNumber?: number;
};

const COURSE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]*$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseCourseInfo(value: unknown): CourseInfo | null {
    if (!isRecord(value) || typeof value.title !== 'string' || !value.title.trim()) return null;
    if (value.description !== undefined && typeof value.description !== 'string') return null;

    const categoryOrder = value['category-order'];
    if (categoryOrder !== undefined && (!Array.isArray(categoryOrder) || categoryOrder.some((category) => typeof category !== 'string'))) {
        return null;
    }

    const rawMapping = value['problems-of-category'];
    if (!isRecord(rawMapping)) return null;

    const mappingEntries: [string, string[]][] = [];
    for (const [category, problemIds] of Object.entries(rawMapping)) {
        if (!category.trim() || !Array.isArray(problemIds) || problemIds.some((id) => typeof id !== 'string' || !id.trim())) {
            return null;
        }
        mappingEntries.push([category, [...problemIds] as string[]]);
    }

    let problemNumbers: Record<string, number> | undefined = undefined;
    const rawNumbers = value['problem-numbers'];
    if (rawNumbers !== undefined) {
        if (!isRecord(rawNumbers)) return null;
        problemNumbers = {};
        for (const [id, num] of Object.entries(rawNumbers)) {
            if (!id.trim() || typeof num !== 'number' || !Number.isInteger(num) || num < 1) return null;
            problemNumbers[id] = num;
        }
    }

    let categoryLabels: Record<string, string> | undefined = undefined;
    const rawLabels = value['category-labels'];
    if (rawLabels !== undefined) {
        if (!isRecord(rawLabels)) return null;
        categoryLabels = {};
        for (const [category, label] of Object.entries(rawLabels)) {
            if (!category.trim() || typeof label !== 'string' || !label.trim()) return null;
            categoryLabels[category] = label.trim();
        }
    }

    return {
        title: value.title,
        description: value.description ?? '',
        'category-order': categoryOrder ? [...categoryOrder] as string[] : [],
        'problems-of-category': Object.fromEntries(mappingEntries),
        ...(problemNumbers !== undefined ? { 'problem-numbers': problemNumbers } : {}),
        ...(categoryLabels !== undefined ? { 'category-labels': categoryLabels } : {})
    };
}

export async function discoverCourses(coursesDir: string): Promise<Course[]> {
    let entries;
    try {
        entries = await fs.readdir(coursesDir, { withFileTypes: true });
    } catch {
        return [];
    }

    const loaded = await Promise.all(
        entries
            .filter((entry) => entry.isDirectory() && COURSE_ID_PATTERN.test(entry.name))
            .map(async (entry): Promise<Course | null> => {
                const info = await readDerivedCached(
                    path.join(coursesDir, entry.name, 'courseinfo.json'),
                    'courseinfo',
                    (content) => {
                        try {
                            return parseCourseInfo(JSON.parse(content));
                        } catch {
                            return null;
                        }
                    }
                );
                return info ? { id: entry.name, info } : null;
            })
    );

    return loaded
        .filter((course): course is Course => course !== null)
        .toSorted((a, b) => a.id.localeCompare(b.id));
}

export function selectCourse(courses: Course[], requestedId: string | null | undefined): Course | null {
    // A hidden Blind 75 (or a stale cookie/link to any hidden course) simply
    // is not in `courses`, so selection lands on the first visible set.
    const requested = requestedId ? courses.find((course) => course.id === requestedId) : undefined;
    return requested ?? courses.find((course) => course.id === 'blind75') ?? courses[0] ?? null;
}

export function orderProblemsForCourse(courseInfo: CourseInfo, problems: ProblemSummary[]): ProblemSummary[] {
    const mapping = courseInfo['problems-of-category'];
    const categories = [...courseInfo['category-order'], ...Object.keys(mapping)];
    const orderedCategories = [...new Set(categories)].filter((category) => category in mapping);
    const problemsById = new Map(problems.map((problem) => [problem.id, problem]));
    const seen = new Set<string>();
    const ordered: ProblemSummary[] = [];

    for (const category of orderedCategories) {
        for (const id of mapping[category]) {
            const problem = problemsById.get(id);
            if (!problem || seen.has(id)) continue;
            const courseNumber = courseInfo['problem-numbers']?.[id];
            ordered.push(courseNumber !== undefined ? { ...problem, category, courseNumber } : { ...problem, category });
            seen.add(id);
        }
    }

    return ordered;
}

async function readProblemSummary(
    metadataPath: string,
    statementPath?: string
): Promise<ProblemSummary | null> {
    // Parsed summaries are cached by stat: the home page loads every problem
    // on each course-tab navigation, and re-reading ~1000 files each time is
    // slow (especially on Windows, where antivirus scans every file open).
    const summary = await readDerivedCached(
        metadataPath,
        'summary',
        (content): Omit<ProblemSummary, 'statement'> | null => {
            try {
                const metadata: unknown = JSON.parse(content);
                if (!isRecord(metadata) || typeof metadata.id !== 'string' || typeof metadata.title !== 'string' || typeof metadata.difficulty !== 'string') {
                    return null;
                }
                return {
                    id: metadata.id,
                    title: metadata.title,
                    difficulty: metadata.difficulty,
                    link: typeof metadata.link === 'string' ? metadata.link : undefined,
                    category: typeof metadata.category === 'string' ? metadata.category : undefined
                };
            } catch {
                return null;
            }
        }
    );
    if (!summary) return null;
    let statement: string | undefined = undefined;
    if (statementPath) {
        statement = (await readTextCached(statementPath)) ?? undefined;
    }
    // Copy so callers can't mutate the cached value.
    return { ...summary, statement };
}

export async function loadProblemSummaries(
    problemsDir: string,
    opts: { includeStatement?: boolean } = {}
): Promise<ProblemSummary[]> {
    const includeStatement = opts.includeStatement ?? true;
    let entries;
    try {
        entries = await fs.readdir(problemsDir, { withFileTypes: true });
    } catch {
        return [];
    }

    const loaded = await Promise.all(
        entries
            .filter((entry) => entry.isDirectory())
            .map((entry) => readProblemSummary(
                path.join(problemsDir, entry.name, 'metadata.json'),
                includeStatement ? path.join(problemsDir, entry.name, 'statement.md') : undefined
            ))
    );

    return loaded.filter((problem): problem is ProblemSummary => problem !== null);
}

/**
 * Load every problem once, preferring the user copy and falling back to the
 * bundled copy. The home page hits this on every course-tab navigation, so a
 * single pass (instead of loading both dirs and merging) plus skipping
 * `statement.md` keeps `__data.json` small and fast.
 */
export async function loadMergedProblemSummaries(
    userProblemsDir: string,
    bundledProblemsDir: string,
    opts: { includeStatement?: boolean } = {}
): Promise<ProblemSummary[]> {
    const includeStatement = opts.includeStatement ?? false;
    if (userProblemsDir === bundledProblemsDir) {
        return loadProblemSummaries(userProblemsDir, { includeStatement });
    }

    const [userEntries, bundledEntries] = await Promise.all([
        fs.readdir(userProblemsDir, { withFileTypes: true }).catch(() => []),
        fs.readdir(bundledProblemsDir, { withFileTypes: true }).catch(() => [])
    ]);
    const userSlugs = new Set(
        userEntries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    );
    const slugs = new Set<string>();
    for (const entry of [...userEntries, ...bundledEntries]) {
        if (entry.isDirectory()) slugs.add(entry.name);
    }

    const loaded = await Promise.all(
        [...slugs].map((slug): Promise<ProblemSummary | null> => {
            const dir = path.join(userSlugs.has(slug) ? userProblemsDir : bundledProblemsDir, slug);
            return readProblemSummary(
                path.join(dir, 'metadata.json'),
                includeStatement ? path.join(dir, 'statement.md') : undefined
            );
        })
    );

    return loaded.filter((problem): problem is ProblemSummary => problem !== null);
}

/**
 * Every visible problem (core, user-created and enabled plugins), keyed by
 * full problem id. Plugin-owned problems get `<plugin>/<slug>` ids regardless
 * of their metadata id, so packs can't collide.
 */
export async function loadAllProblemSummaries(
    opts: { includeStatement?: boolean } = {}
): Promise<ProblemSummary[]> {
    const { listProblemSlugs, resolveProblemFile } = await import('./contentPaths');
    const includeStatement = opts.includeStatement ?? false;
    const ids = await listProblemSlugs();
    const loaded = await Promise.all(
        ids.map(async (id): Promise<ProblemSummary | null> => {
            // A user directory may only contain a solution or other partial override.
            const summary = await readProblemSummary(
                await resolveProblemFile(id, 'metadata.json'),
                includeStatement ? await resolveProblemFile(id, 'statement.md') : undefined
            );
            if (!summary) return null;
            return id.includes('/') ? { ...summary, id } : summary;
        })
    );
    return loaded.filter((problem): problem is ProblemSummary => problem !== null);
}

/**
 * Every course from ~/cojudge, enabled plugins and the bundled copy (first
 * layer wins per id), with plugin-relative problem references qualified.
 * Core courses the user hid (Blind 75, NeetCode 150, custom courses) are
 * left out; plugin courses are governed by their pack's enabled flag and
 * are never hidden by the core list.
 */
export async function loadAllCourses(): Promise<Course[]> {
    const { getCourseDirLayers, qualifyCourseProblems } = await import('./contentPaths');
    const layers = await Promise.all(getCourseDirLayers().map((dir) => discoverCourses(dir)));
    const byId = new Map<string, Course>();
    for (const layer of layers) {
        for (const course of layer) if (!byId.has(course.id)) byId.set(course.id, course);
    }
    const disabled = new Set(listDisabledCourses());
    return [...byId.values()]
        .filter((course) => pluginForCourse(course.id) !== null || !disabled.has(course.id))
        .map((course) => ({ ...course, info: qualifyCourseProblems(course.id, course.info) }))
        .toSorted((a, b) => a.id.localeCompare(b.id));
}

/**
 * Core courses only (user folder first, then the bundled copy), including
 * the hidden ones, for the Plugins page's "Built-in problem sets" toggles.
 * Courses shipped by an installed pack (enabled or not) are excluded: they
 * follow the pack toggle, not this list.
 */
export async function loadCoreCourses(): Promise<CoreCourse[]> {
    const { getBundledCoursesDir, getCoursesDir } = await import('./contentPaths');
    const layers = await Promise.all([getCoursesDir(), getBundledCoursesDir()].map((dir) => discoverCourses(dir)));
    const byId = new Map<string, Course>();
    for (const layer of layers) {
        for (const course of layer) if (!byId.has(course.id)) byId.set(course.id, course);
    }
    const disabled = new Set(listDisabledCourses());
    return [...byId.values()]
        .filter((course) => !anyPluginForCourse(course.id))
        .map((course) => ({
            id: course.id,
            title: course.info.title,
            description: course.info.description,
            problems: [...new Set(Object.values(course.info['problems-of-category']).flat())].length,
            enabled: !disabled.has(course.id)
        }))
        .toSorted((a, b) => a.id.localeCompare(b.id));
}

/**
 * Show or hide a core course. Hiding the last visible problem set is
 * refused (the home page would have no tab to show at all); turning sets
 * back on is always allowed. Throws with a user-facing message.
 */
export async function setCoreCourseEnabled(id: string, enabled: boolean): Promise<CoreCourse> {
    const core = (await loadCoreCourses()).find((course) => course.id === id);
    if (!core) throw new Error(`Unknown built-in problem set '${id}'`);
    if (!enabled && core.enabled) {
        const visible = await loadAllCourses();
        if (visible.length <= 1) {
            throw new Error('Keep at least one problem set enabled. Enable another problem set first.');
        }
    }
    setCourseEnabled(id, enabled);
    return { ...core, enabled };
}
