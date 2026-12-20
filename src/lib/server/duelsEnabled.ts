import { env } from '$env/dynamic/private';
import { isExamModeEnabled } from './examMode';

export function duelsEnabled() {
    return env.COJUDGE_DUELS === '1' && env.IS_DEMO_SITE !== 'true' && !isExamModeEnabled();
}
