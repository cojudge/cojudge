import type { PickRequest } from './duelPicks';
import type { Engine } from './duelRuntimes';
import type { defaultPoints, levels } from './duelPicks';

export type Setup = {
    hostName: string;
    duration: number;
    countdown: number;
    hostCompetes: boolean;
    locked: boolean;
    guestsUnsandboxed: boolean;
    problems: { slug: string; points: number }[];
    picks: PickRequest[];
    engines: Record<string, Engine | null>;
    pickMode: string;
    filters: { set: string; category: string; difficulty: typeof levels[number] | ''; count: number; points: typeof defaultPoints };
    address: string;
    lanHost: string;
};

export function readSetup(mode: string): Partial<Setup> {
    const key = 'cojudge:lobby:' + mode;
    for (const storage of ['sessionStorage', 'localStorage'] as const) {
        try {
            const raw = window[storage].getItem(key);
            if (!raw) continue;
            const saved = JSON.parse(raw);
            if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved;
        } catch { continue; }
    }
    return {};
}

export function remember(mode: string, changes: Partial<Setup>, carryThroughHome = false) {
    const key = 'cojudge:lobby:' + mode;
    const value = JSON.stringify({ ...readSetup(mode), ...changes });
    try {
        localStorage.setItem(key, value);
        if (!carryThroughHome) {
            sessionStorage.removeItem(key);
            return;
        }
    } catch { /* Fall back to the current window when persistent storage is full. */ }
    try { sessionStorage.setItem(key, value); } catch { return; }
}

export function saveLobby(data: { id: string; mode: string; setup?: Partial<Setup>; skipped?: boolean }, cancelled = false) {
    if (data.setup) remember(data.mode, data.setup, cancelled);
    if (data.skipped) sessionStorage.setItem('duel-skipped:' + data.id, '1');
}
