import Dockerode from 'dockerode';
import { imageForLanguage } from './imagePuller';
import { runtimePlugin } from './plugins';

const docker = new Dockerode({ timeout: 2000 });

/** Opening a contest problem must never initiate a Docker pull. */
export async function availableStarters(starters: Record<string, string>, allowLocal: boolean) {
    const entries = Object.entries(starters);
    const available = await Promise.all(entries.map(async ([language]) => {
        const image = imageForLanguage(language);
        if (!image) return false;
        if (allowLocal && runtimePlugin(language)?.enabled) return true;
        try {
            await docker.getImage(image).inspect();
            return true;
        } catch {
            // Missing image or unreachable daemon. Local languages remain usable.
            return false;
        }
    }));
    return Object.fromEntries(entries.filter((_, i) => available[i]));
}
