import { expect, it, vi } from 'vitest';
import { availableStarters } from './duelLanguages';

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

const starters = { python: 'py', cpp: 'cpp', rust: 'rs', unknown: '?' };

it('combines enabled local runtimes with pulled images when allowed', async () => {
    expect(await availableStarters(starters, true)).toEqual({ python: 'py', cpp: 'cpp' });
});

it('only offers pulled images to sandboxed guests', async () => {
    expect(await availableStarters(starters, false)).toEqual({ cpp: 'cpp' });
});

it('returns no options if none of the problem languages are available', async () => {
    expect(await availableStarters({ python: 'py', rust: 'rs' }, false)).toEqual({});
});
