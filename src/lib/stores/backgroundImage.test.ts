import { describe, expect, it } from 'vitest';
import {
    BACKGROUND_MAX_BYTES,
    BACKGROUND_OPACITY_DEFAULT,
    BACKGROUND_OPACITY_MAX,
    BACKGROUND_OPACITY_MIN,
    normalizeBackgroundOpacity,
    validateBackgroundFile
} from './backgroundImage';

describe('background image settings', () => {
    it('clamps opacity and falls back to the default for junk', () => {
        expect(normalizeBackgroundOpacity(0.3)).toBe(0.3);
        expect(normalizeBackgroundOpacity(0)).toBe(BACKGROUND_OPACITY_MIN);
        expect(normalizeBackgroundOpacity(5)).toBe(BACKGROUND_OPACITY_MAX);
        expect(normalizeBackgroundOpacity('0.3')).toBe(BACKGROUND_OPACITY_DEFAULT);
        expect(normalizeBackgroundOpacity(Number.NaN)).toBe(BACKGROUND_OPACITY_DEFAULT);
        expect(normalizeBackgroundOpacity(undefined)).toBe(BACKGROUND_OPACITY_DEFAULT);
    });

    it('accepts common image types under the size limit only', () => {
        expect(validateBackgroundFile({ type: 'image/png', size: 1024 })).toBeNull();
        expect(validateBackgroundFile({ type: 'image/webp', size: BACKGROUND_MAX_BYTES })).toBeNull();
        expect(validateBackgroundFile({ type: 'image/svg+xml', size: 1024 })).toMatch(/PNG/);
        expect(validateBackgroundFile({ type: 'application/pdf', size: 1024 })).toMatch(/PNG/);
        expect(validateBackgroundFile({ type: 'image/jpeg', size: BACKGROUND_MAX_BYTES + 1 })).toMatch(/10 MB/);
    });
});
