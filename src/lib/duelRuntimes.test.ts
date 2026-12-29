import { describe, expect, it } from 'vitest';
import { languageNames } from './duelRuntimes';
import { LOCAL_RUNTIME_PLUGINS } from './localRuntimes';

describe('duel language names', () => {
    it('names every language with a local runtime plugin', () => {
        for (const language of Object.keys(LOCAL_RUNTIME_PLUGINS))
            expect(languageNames[language], language).toBeTruthy();
    });

    it('names SQL', () => {
        expect(languageNames.sql).toBe('SQL');
    });
});
