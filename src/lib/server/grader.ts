import Dockerode from 'dockerode';
import { bundledRuntimesReady, runtimePlugin } from './plugins';

/**
 * The "grader": problem Markers / Checkers / reference solutions are Java, so
 * judging any language needs Java, either from the Java runtime plugin or a
 * Docker container. Users solving in C++ meet it as "the grader".
 */
export const GRADER_PLUGIN = { id: 'runtime-java', source: 'cojudge/runtime-java' } as const;

/** `disabled`: the Java runtime plugin is installed but switched to Docker, and Docker is unreachable. */
export type GraderStatus = 'local' | 'docker' | 'disabled' | 'missing';

const docker = new Dockerode();

async function dockerReachable(timeoutMs = 2000): Promise<boolean> {
    try {
        await Promise.race([
            docker.ping(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs))
        ]);
        return true;
    } catch {
        return false;
    }
}

export async function graderStatus(): Promise<GraderStatus> {
    // First start of a desktop install: the built-in grader may still be unpacking.
    await bundledRuntimesReady();
    const java = runtimePlugin('java');
    if (java?.enabled) return 'local';
    if (await dockerReachable()) return 'docker';
    return java ? 'disabled' : 'missing';
}

export const GRADER_MISSING_MESSAGE =
    `Checking answers needs the grader (Java): install or enable ${GRADER_PLUGIN.id} ` +
    'on the Plugins page, or start Docker. The Playground works without it.';
