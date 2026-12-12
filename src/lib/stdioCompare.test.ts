import { describe, expect, it } from 'vitest';
import { compareOutput, stripTruncationNote, truncateForDisplay } from './stdioCompare';

describe('compareOutput', () => {
    it('tokens mode ignores whitespace layout', () => {
        expect(compareOutput('6\n9\n1\n', '6 9\r\n1')).toBe(true);
        expect(compareOutput('6\n9\n1\n', '6\n9\n')).toBe(false);
        expect(compareOutput('1', '01')).toBe(false);
    });
    it('exact mode keeps line structure but trims trailing space', () => {
        expect(compareOutput('a b\nc\n', 'a b  \nc\n\n', 'exact')).toBe(true);
        expect(compareOutput('a b\nc', 'a\nb c', 'exact')).toBe(false);
    });
    it('float mode allows abs/rel error', () => {
        expect(compareOutput('0.333333', '0.3333331', 'float:1e-6')).toBe(true);
        expect(compareOutput('1000000', '1000000.5', 'float:1e-6')).toBe(true);
        expect(compareOutput('0.5', '0.6', 'float:1e-6')).toBe(false);
        expect(compareOutput('YES', 'NO', 'float:1e-6')).toBe(false);
    });
});

describe('truncateForDisplay', () => {
    it('caps long strings', () => {
        expect(truncateForDisplay('abc', 5)).toBe('abc');
        expect(truncateForDisplay('abcdefgh', 5)).toMatch(/^abcde\n… \(3 more/);
    });
});

describe('stripTruncationNote', () => {
    it('removes the note added by truncateForDisplay', () => {
        expect(stripTruncationNote(truncateForDisplay('abcdefgh', 5))).toBe('abcde');
        expect(stripTruncationNote('1 2 3\n… (37 more characters truncated)')).toBe('1 2 3');
    });
    it('leaves untruncated strings unchanged', () => {
        expect(stripTruncationNote('abc')).toBe('abc');
        expect(stripTruncationNote('')).toBe('');
        // A similar-looking note in the middle of the text is real data.
        const s = 'x\n… (3 more characters truncated)\ny';
        expect(stripTruncationNote(s)).toBe(s);
    });
});
