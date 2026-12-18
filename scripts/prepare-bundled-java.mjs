// Build the built-in Java grader shipped inside desktop installers.
//
//   COJUDGE_BUNDLE_JAVA=1 node scripts/prepare-bundled-java.mjs [outDir]
//   COJUDGE_BUNDLE_JAVA=darwin-arm64,darwin-x64 node scripts/prepare-bundled-java.mjs
//
// For each platform it downloads the Temurin JDK pinned by the runtime-java
// manifest (sha256-checked), trims it with that JDK's own jlink to java.base +
// jdk.compiler (~56 MB on disk, ~32 MB packed: enough for javac + java, which
// is all Markers, checkers and Java submissions need) and writes an offline
// bundle `runtime-java-<version>-<platform>.cojudge`, the same format as
// `cojudge plugin pack`. On first start the app installs it like a .cojudge
// file picked on the Plugins page (see ensureBundledRuntimes).
//
// Temurin 25 ships without jmods, so jlink can only link for the platform it
// runs on: build each platform on a matching machine (darwin-x64 works on
// Apple Silicon under Rosetta).
//
// Unset / "0": removes outDir, so updater builds carry no runtime.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { MANIFEST, OFFLINE_DIR, platformKey, validateManifest, writeZip } from '../bin/lib/plugins.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const outDir = path.resolve(process.argv[2] ?? path.join(root, 'src-tauri', 'resources', 'backend', 'bundled-runtimes'));
const MODULES = ['java.base', 'jdk.compiler'];
const SOURCE = 'cojudge/runtime-java';

const setting = (process.env.COJUDGE_BUNDLE_JAVA ?? '').trim();
rmSync(outDir, { recursive: true, force: true });
if (!setting || setting === '0' || setting === 'false') {
	console.log('COJUDGE_BUNDLE_JAVA is off: no built-in Java grader in this build');
	process.exit(0);
}
const keys = setting === '1' || setting === 'true' ? [platformKey()] : setting.split(',').map((s) => s.trim()).filter(Boolean);

const manifestPath = path.join(root, 'docs', 'examples', 'runtime-java', MANIFEST);
const upstream = JSON.parse(readFileSync(manifestPath, 'utf8'));
validateManifest(upstream);

const cache = path.join(os.tmpdir(), 'cojudge-jdk-cache');
mkdirSync(cache, { recursive: true });
mkdirSync(outDir, { recursive: true });

function run(cmd, args, opts = {}) {
	const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
	if (r.error) throw r.error;
	if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited with ${r.status}`);
}

async function sha256(file) {
	const h = createHash('sha256');
	for await (const chunk of createReadStream(file)) h.update(chunk);
	return h.digest('hex');
}

async function download(url, sha, file) {
	if (existsSync(file) && (await sha256(file)) === sha) return;
	console.log(`Downloading ${url}`);
	const res = await fetch(url, { redirect: 'follow' });
	if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}): ${url}`);
	writeFileSync(file, Buffer.from(await res.arrayBuffer()));
	const got = await sha256(file);
	if (got !== sha) throw new Error(`Checksum mismatch for ${url}: expected ${sha}, got ${got}`);
}

const exe = (key, name) => (key.startsWith('win32-') ? `${name}.exe` : name);

for (const key of keys) {
	const dl = upstream.downloads[key];
	if (!dl) throw new Error(`runtime-java has no JDK for ${key}; available: ${Object.keys(upstream.downloads).join(', ')}`);
	const work = path.join(os.tmpdir(), `cojudge-bundled-java-${key}`);
	rmSync(work, { recursive: true, force: true });
	mkdirSync(work, { recursive: true });

	const jdkArchive = path.join(cache, path.basename(new URL(dl.url).pathname));
	await download(dl.url, dl.sha256, jdkArchive);
	const jdk = path.join(work, 'jdk');
	mkdirSync(jdk);
	run('tar', ['-xf', jdkArchive, '-C', jdk]);

	// Folder inside the archive; bin/ under it holds javac and java.
	// (macOS JDKs nest bin/ under Contents/Home; jlink images never do.)
	const folder = `${dl.bin.split('/')[0]}-cojudge`;
	const image = path.join(work, 'image', folder);
	mkdirSync(path.dirname(image), { recursive: true });
	run(path.join(jdk, dl.bin, exe(key, 'jlink')), [
		'--add-modules', MODULES.join(','),
		'--strip-debug', '--no-header-files', '--no-man-pages', '--compress=zip-9',
		'--output', image
	]);

	// Smoke test: the trimmed image must compile and run a class.
	const smoke = path.join(work, 'smoke');
	mkdirSync(smoke);
	writeFileSync(path.join(smoke, 'Main.java'), 'import java.util.*;\npublic class Main { public static void main(String[] a) { System.out.println(new ArrayList<>(List.of("ok")).get(0)); } }\n');
	run(path.join(image, 'bin', exe(key, 'javac')), ['Main.java'], { cwd: smoke });
	const out = spawnSync(path.join(image, 'bin', exe(key, 'java')), ['Main'], { cwd: smoke, encoding: 'utf8' });
	if (out.status !== 0 || out.stdout.trim() !== 'ok') throw new Error(`Trimmed JDK smoke test failed: ${out.stderr || out.stdout}`);

	const archiveName = `runtime-java-${upstream.version}-${key}-jlink.tar.gz`;
	const archive = path.join(work, archiveName);
	run('tar', ['-czf', archive, '-C', path.dirname(image), folder]);

	const manifest = {
		...upstream,
		description: `${upstream.description} Built in: a trimmed JDK (javac + java) that came with Cojudge.`,
		downloads: {
			[key]: {
				// Never fetched: install takes the archive from the bundle's offline/ folder.
				url: `https://github.com/${SOURCE}/releases/download/v${upstream.version}/${archiveName}`,
				sha256: await sha256(archive),
				bin: `${folder}/bin`
			}
		}
	};
	validateManifest(manifest);
	const manifestFile = path.join(work, MANIFEST);
	writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
	const infoFile = path.join(work, 'bundle.json');
	writeFileSync(infoFile, `${JSON.stringify({ id: manifest.id, version: manifest.version, platform: key, source: SOURCE }, null, 2)}\n`);

	const bundle = path.join(outDir, `${manifest.id}-${manifest.version}-${key}.cojudge`);
	await writeZip(bundle, [
		{ name: MANIFEST, file: manifestFile },
		{ name: `${OFFLINE_DIR}/bundle.json`, file: infoFile },
		{ name: `${OFFLINE_DIR}/${key}/${archiveName}`, file: archive }
	]);
	rmSync(work, { recursive: true, force: true });
	console.log(`Wrote ${bundle} (${(statSync(bundle).size / 1024 / 1024).toFixed(1)} MB)`);
}
