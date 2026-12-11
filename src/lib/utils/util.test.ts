import { describe, expect, it } from 'vitest';
import { externalSiteName } from './util';

describe('externalSiteName', () => {
    it('names known judges', () => {
        expect(externalSiteName('https://leetcode.com/problems/3sum/')).toBe('LeetCode');
        expect(externalSiteName('https://cses.fi/problemset/task/1646')).toBe('CSES');
        expect(externalSiteName('http://www.usaco.org/index.php?page=viewproblem2&cpid=665')).toBe('USACO');
    });
    it('falls back to the host, or a generic name', () => {
        expect(externalSiteName('https://example.com/p/1')).toBe('example.com');
        expect(externalSiteName('')).toBe('the original site');
        expect(externalSiteName(undefined)).toBe('the original site');
    });
});
