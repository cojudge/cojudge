import { env } from '$env/dynamic/private';
import { isExamModeEnabled } from './examMode';

export function duelsEnabled() {
    // Tauri dev runs Vite directly, without the packaged desktop sidecar.
    const desktopDev = import.meta.env.DEV && import.meta.env.MODE === 'desktop';
    return (desktopDev || env.COJUDGE_DUELS === '1') && env.IS_DEMO_SITE !== 'true' && !isExamModeEnabled();
}
