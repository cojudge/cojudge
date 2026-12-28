import { cppImage } from '$lib/utils/cppUtil';
import { csharpImage } from '$lib/utils/csharpUtil';
import { goImage } from '$lib/utils/goUtil';
import { rustImage } from '$lib/utils/rustUtil';
import { javaImage } from '$lib/utils/javaUtil';
import { phpImage } from '$lib/utils/phpUtil';
import { pythonImage } from '$lib/utils/pythonUtil';
import { tsImage } from '$lib/utils/tsUtil';
import { getPullStatus } from '$lib/server/imagePuller';
import { runtimePlugin } from '$lib/server/plugins';
import { sqliteAvailable } from '$lib/server/sqlProblem';
import { GRADER_PLUGIN, graderStatus } from '$lib/server/grader';
import { json } from '@sveltejs/kit';
import Dockerode from 'dockerode';
import type { RequestHandler } from './$types';

const docker = new Dockerode();

function imageForLanguage(language: string) {
    if (language === 'java') return { image: javaImage, language };
    if (language === 'python') return { image: pythonImage, language };
    if (language === 'cpp') return { image: cppImage, language };
    if (language === 'csharp') return { image: csharpImage, language };
    if (language === 'rust') return { image: rustImage, language };
    if (language === 'go') return { image: goImage, language };
    if (language === 'typescript') return { image: tsImage, language };
    if (language === 'php') return { image: phpImage, language };
    return null;
}

export const GET: RequestHandler = async ({ url }) => {
    const language = url.searchParams.get('language') || '';
    if (language === 'sql') {
        const present = await sqliteAvailable();
        const runtime = runtimePlugin('sql');
        return json({ present, local: true, image: 'SQLite', language, pulling: false,
            runtime: runtime && !runtime.enabled ? { id: runtime.id, enabled: false } : undefined });
    }
    const mapping = imageForLanguage(language);
    if (!mapping) {
        return json({ error: `Unsupported language: ${language}` }, { status: 400 });
    }
    // An installed runtime plugin offers a choice of engine; enabled = local.
    const rt = runtimePlugin(language);
    const runtime = rt ? { runtime: { id: rt.id, name: rt.name, enabled: rt.enabled } } : {};
    if (rt?.enabled) {
        // Non-Java languages are still graded by Java Markers: report where.
        const grader = language === 'java' ? 'local' : await graderStatus();
        return json({ present: true, docker: true, local: true, image: rt.name, language: mapping.language, pulling: false, grader, graderPlugin: GRADER_PLUGIN, ...runtime });
    }
    const pullStatus = getPullStatus(language);
    try {
        await docker.getImage(mapping.image).inspect();
        return json({ present: true, docker: true, image: mapping.image, language: mapping.language, pulling: !!pullStatus, ...pullStatus, ...runtime });
    } catch (err: any) {
        const notFound = err?.statusCode === 404 || /no such image/i.test(String(err?.message ?? ''));
        if (notFound) {
            return json({ present: false, docker: true, image: mapping.image, language: mapping.language, pulling: !!pullStatus, ...pullStatus, ...runtime });
        }
        
        // Check if it's a connection error (docker not running)
        const isDockerError = err.code === 'ECONNREFUSED' || err.code === 'ENOENT' || err.message?.includes('connect');
        if (isDockerError) {
             return json({ docker: false, present: false, error: 'Docker daemon not found', ...runtime }, { status: 200 });
        }

        return json({ error: 'Failed to check image status', docker: true, pulling: !!pullStatus, ...pullStatus }, { status: 500 });
    }
};
