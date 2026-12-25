import { describe, expect, it } from 'vitest';
import { isDesktopOrigin } from './desktopOrigin';

describe('isDesktopOrigin', () => {
	it('accepts both hosts the desktop app uses', () => {
		expect(isDesktopOrigin({ hostname: 'cojudge.localhost', port: '5376' }, true)).toBe(true);
		expect(isDesktopOrigin({ hostname: 'localhost', port: '5376' }, true)).toBe(true);
	});

	it('rejects web servers and duel guest windows', () => {
		expect(isDesktopOrigin({ hostname: 'localhost', port: '5376' }, false)).toBe(false);
		expect(isDesktopOrigin({ hostname: 'localhost', port: '5375' }, true)).toBe(false);
		expect(isDesktopOrigin({ hostname: '127.0.0.1', port: '5376' }, true)).toBe(false);
		expect(isDesktopOrigin({ hostname: '192.168.1.5', port: '50123' }, true)).toBe(false);
	});
});
