/**
 * Total release download count for the demo landing page, summed over every
 * asset of every GitHub release (same figure as the shields.io README badge).
 * Fetched server-side and cached in memory so visitors never hit the GitHub API (60 req/h unauthenticated) and the number renders with SSR.
 */

const RELEASES_URL = 'https://api.github.com/repos/cojudge/cojudge/releases?per_page=100';
const TTL_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 2500;
const MAX_PAGES = 10;
/** Shown until the first successful fetch. */
const FALLBACK = 8000;

type Asset = { name: string; download_count: number };
type Release = { assets?: Asset[] };

export function sumDownloads(releases: Release[]): number {
    let total = 0;
    for (const release of releases) {
        for (const asset of release.assets ?? []) {
            total += asset.download_count;
        }
    }
    return total;
}

/** Round down to a friendly figure: 8,977 → 8,000; 12,480 → 12,000; 870 → 800. */
export function roundDownloads(n: number): number {
    const step = n >= 1000 ? 1000 : 100;
    return Math.floor(n / step) * step;
}

let cached: number | null = null;
let nextFetchAt = 0;
let inflight: Promise<void> | null = null;

async function refresh(fetchFn: typeof fetch): Promise<void> {
    const signal = AbortSignal.timeout(TIMEOUT_MS * MAX_PAGES);
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'cojudge-landing' };
    const token = process.env.GITHUB_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
        const releases: Release[] = [];
        for (let page = 1; page <= MAX_PAGES; page++) {
            const res = await fetchFn(`${RELEASES_URL}&page=${page}`, { headers, signal });
            if (!res.ok) throw new Error(`GitHub ${res.status}`);
            const batch = (await res.json()) as Release[];
            releases.push(...batch);
            if (batch.length < 100) break;
        }
        cached = sumDownloads(releases);
        nextFetchAt = Date.now() + TTL_MS;
    } catch {
        nextFetchAt = Date.now() + RETRY_MS;
    }
}

/**
 * Rounded total downloads. Never blocks on GitHub for longer than
 * TIMEOUT_MS: a slow first fetch keeps running and fills the cache for the
 * next request while this one gets the fallback.
 */
export async function getDownloadCount(fetchFn: typeof fetch = fetch): Promise<number> {
    if (Date.now() >= nextFetchAt && !inflight) {
        inflight = refresh(fetchFn).finally(() => (inflight = null));
    }
    if (cached === null && inflight) {
        await Promise.race([inflight, new Promise((r) => setTimeout(r, TIMEOUT_MS))]);
    }
    return roundDownloads(cached ?? FALLBACK);
}
