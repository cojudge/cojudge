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
    try {
        const saved = JSON.parse(localStorage.getItem('cojudge:lobby:' + mode) || '{}');
        return saved && typeof saved === 'object' ? saved : {};
    } catch { return {}; }
}

export function remember(mode: string, changes: Partial<Setup>) {
    try {
        localStorage.setItem('cojudge:lobby:' + mode, JSON.stringify({ ...readSetup(mode), ...changes }));
    } catch { /* Storage may be disabled or full. */ }
}

const consentKey = 'cojudge:guest-local-consent';

export function rememberGuestConsent() {
    try { localStorage.setItem(consentKey, 'yes'); } catch { return; }
}

export function hasGuestConsent() {
    try {
        if (localStorage.getItem(consentKey) === 'yes') return true;
        if (readSetup('duel').guestsUnsandboxed === true || readSetup('contest').guestsUnsandboxed === true) {
            rememberGuestConsent();
            return true;
        }
    } catch { return false; }
    return false;
}

export function saveLobby(data: { id: string; mode: string; setup?: Setup; skipped?: boolean }) {
    if (data.setup) remember(data.mode, data.setup);
    if (data.skipped) sessionStorage.setItem('duel-skipped:' + data.id, '1');
}
