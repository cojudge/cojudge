import { expect, it, vi } from 'vitest';
import { selectedEngine } from './duelEngine';
import { availableStarters, detectRuntimes, selectEngine } from './duelLanguages';

vi.mock('./plugins', () => ({
    runtimePlugin: (language: string) => ({ enabled: language === 'python' })
}));
vi.mock('./imagePuller', () => ({
    imageForLanguage: (language: string) => language === 'unknown' ? null : language
}));
vi.mock('dockerode', () => ({
    default: class {
        getImage(image: string) {
            return { inspect: async () => {
                if (image !== 'cpp') throw new Error('Image unavailable');
            } };
        }
    }
}));

const engines = new Map<string, 'plugin' | 'docker'>([['python', 'plugin'], ['cpp', 'docker']]);
const starters = { python: 'py', cpp: 'cpp', rust: 'rs', unknown: '?' };

it('combines enabled local runtimes with pulled images when allowed', async () => {
    expect(await availableStarters(starters, true, engines)).toEqual({ python: 'py', cpp: 'cpp' });
});

it('only offers pulled images to sandboxed guests', async () => {
    expect(await availableStarters(starters, false, engines)).toEqual({ cpp: 'cpp' });
});

it('returns no options if none of the problem languages are available', async () => {
    expect(await availableStarters({ python: 'py', rust: 'rs' }, false, engines)).toEqual({});
});

it('reports installed plugins but rejects locked, missing and unknown engines', async () => {
    const rows = await detectRuntimes(false, new Map());
    expect(rows.find(r => r.language === 'python')).toMatchObject({ plugin: true, selected: null });
    expect(rows.filter(r => r.selected).map(r => r.language)).toEqual(['cpp']);
    expect(() => selectEngine(rows, 'python', 'plugin', false)).toThrow();
    expect(() => selectEngine(rows, 'python', 'docker', true)).toThrow();
    expect(() => selectEngine(rows, 'cpp', 'shell', true)).toThrow();
    expect(() => selectEngine(rows, 'unknown', null, true)).toThrow();
});

it('respects unchecked languages and never substitutes a missing engine', async () => {
    const rows = await detectRuntimes(true, new Map([['python', 'docker'], ['cpp', null]]));
    expect(rows.some(r => r.selected)).toBe(false);
    expect(rows.find(r => r.language === 'python')?.unavailable).toBe(true);
    selectEngine(rows, 'python', 'plugin', true);
    expect(rows.find(r => r.language === 'python')).toMatchObject({ selected: 'plugin', unavailable: false });
    expect(await availableStarters(starters, true, new Map([['python', 'docker']]))).toEqual({});
});

it('rejects submissions for unchecked languages and pins the selected engine', () => {
    expect(() => selectedEngine(engines, 'java')).toThrow();
    expect(selectedEngine(engines, 'cpp')).toEqual({ language: 'cpp', engine: 'docker' });
});
