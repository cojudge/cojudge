import { AsyncLocalStorage } from 'node:async_hooks';
import { error } from '@sveltejs/kit';
import type { Engine } from '../duelRuntimes';

export const duelEngine = new AsyncLocalStorage<{ language: string; engine: Engine }>();

export function selectedEngine(engines: Map<string, Engine>, language: string) {
    const engine = engines.get(language);
    if (!engine) error(403, 'This language is not enabled for this contest.');
    return { language, engine };
}
