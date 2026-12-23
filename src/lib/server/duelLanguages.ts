import Dockerode from 'dockerode';
import { error } from '@sveltejs/kit';
import { imageForLanguage } from './imagePuller';
import { runtimePlugin } from './plugins';
import { LOCAL_RUNTIME_PLUGINS } from '../localRuntimes';
import type { Engine, RuntimeRow } from '../duelRuntimes';

const docker = new Dockerode({ timeout: 2000 });

async function hasImage(image: string) {
    try {
        await docker.getImage(image).inspect();
        return true;
    } catch {
        return false;
    }
}

/** Only inspect existing images. Never pull one during lobby setup. */
export async function detectRuntimes(allowLocal: boolean, choices: Map<string, Engine | null>): Promise<RuntimeRow[]> {
    return Promise.all(Object.keys(LOCAL_RUNTIME_PLUGINS).map(async language => {
        const image = imageForLanguage(language);
        const plugin = !!runtimePlugin(language)?.enabled;
        const docker = !!image && await hasImage(image);
        const preferred = choices.has(language) ? choices.get(language) : allowLocal && plugin ? 'plugin' : 'docker';
        const selected = preferred === 'plugin' && allowLocal && plugin ? 'plugin'
            : preferred === 'docker' && docker ? 'docker' : null;
        return { language, plugin, docker, selected, unavailable: !!choices.get(language) && !selected };
    }));
}

export function selectEngine(rows: RuntimeRow[], language: string, engine: unknown, allowLocal: boolean) {
    const row = rows.find(r => r.language === language);
    if (!row || !(engine === null || (engine === 'docker' && row.docker) ||
        (engine === 'plugin' && allowLocal && row.plugin))) {
        error(409, 'That runtime is unavailable. Refresh the runtime list and try again.');
    }
    row.selected = engine;
    row.unavailable = false;
}

export async function availableStarters(starters: Record<string, string>, allowLocal: boolean, engines: Map<string, Engine>) {
    const entries = Object.entries(starters);
    const available = await Promise.all(entries.map(async ([language]) => {
        const engine = engines.get(language);
        if (engine === 'plugin') return allowLocal && runtimePlugin(language)?.enabled;
        const image = engine === 'docker' && imageForLanguage(language);
        return image && hasImage(image);
    }));
    return Object.fromEntries(entries.filter((_, i) => available[i]));
}
