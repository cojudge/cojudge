import { afterEach, expect, it, vi } from 'vitest';
import { readSetup, remember, saveLobby } from './duelSetup';
import { createDuel } from './server/duel';

afterEach(() => { vi.unstubAllGlobals(); });

function storage() {
    const entries = new Map<string, string>();
    return {
        getItem: (key: string) => entries.get(key),
        setItem: (key: string, value: string) => entries.set(key, value),
        removeItem: (key: string) => entries.delete(key)
    };
}

it.each(['solo', 'contest', 'duel'])('carries cancelled %s problems and engines through Home', mode => {
    const local = storage();
    const session = storage();
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', session);
    vi.stubGlobal('window', { localStorage: local, sessionStorage: session });
    const room = createDuel('Alex');
    room.setMode(room.host.token, mode);
    room.configure(room.host.token, 'add', 'two-sum');
    room.runtimeChoices.set('java', null);
    room.runtimeChoices.set('python', 'plugin');
    room.exit(room.host.token, 'cancel');
    saveLobby({ id: room.id, mode, setup: room.setup(true) }, true);
    const key = 'cojudge:lobby:' + mode;
    local.setItem(key, '{}');
    const restored = readSetup(mode);
    expect(restored.problems).toEqual([{ slug: 'two-sum', points: 100 }]);
    expect(restored.engines).toEqual({ java: null, python: 'plugin' });
    const write = vi.spyOn(local, 'setItem').mockImplementationOnce(() => { throw new Error('Quota exceeded'); });
    remember(mode, { duration: 1500 });
    expect(readSetup(mode)).toEqual({ ...restored, duration: 1500 });
    write.mockRestore();
    remember(mode, { countdown: 0 });
    expect(session.getItem(key)).toBeUndefined();
    expect(readSetup(mode)).toEqual({ ...restored, duration: 1500, countdown: 0 });
});
