/**
 * Whether a page is served by the desktop app's own backend. macOS versions
 * that can't resolve `cojudge.localhost` use `localhost:5376` instead (see
 * src-tauri/src/backend_host.rs); there the native bridge tells it apart from
 * a web server on localhost, and the port from a duel guest window.
 */
export function isDesktopOrigin(location: { hostname: string; port: string }, hasNativeBridge: boolean): boolean {
	return (
		location.hostname === 'cojudge.localhost' ||
		(hasNativeBridge && location.hostname === 'localhost' && location.port === '5376')
	);
}
