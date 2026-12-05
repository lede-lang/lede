// The browser build of the libraries (internal spec, lede-lang/meta): one ES module per package in its `dist/browser/`, so a page
// can import core, the renderer or the streaming viewer without a bundler of its own. `pnpm build` runs it after `tsc -b`.
// The renderer and the viewer are split, so the flow-diagram layout engine (elkjs, 1.6 MB) is a chunk of its own that a page
// without a flow diagram never fetches; the viewer also ships the engine's Web Worker as `elk-worker.js`. esbuild names a chunk
// by its hash, so each `dist/browser/manifest.json` says which file is which, with its size.
//   node scripts/bundle-browser.ts          builds all three and prints the sizes
import { build, type Metafile } from 'esbuild';
import { copyFileSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { root } from './pack.ts';

export interface BundleFile {
  file: string;
  bytes: number;
}
/** `dist/browser/manifest.json`. */
export interface BundleManifest {
  /** The module a page imports. */
  entry: BundleFile;
  /** The chunk that holds the main-thread layout engine (`elkjs/lib/elk.bundled.js`), loaded at the first flow diagram. */
  elk?: BundleFile;
  /** The chunk that talks to the Worker (`elkjs/lib/elk-api.js`). */
  elkApi?: BundleFile;
  /** The Worker script, a copy of `elkjs/lib/elk-worker.min.js`. */
  worker?: BundleFile;
  /** Every other chunk the entry may load. */
  chunks: BundleFile[];
}

export const BUNDLES = [
  { pkg: 'core', name: 'lede-core', splitting: false, worker: false },
  { pkg: 'render-html', name: 'lede-html', splitting: true, worker: false },
  { pkg: 'stream', name: 'lede-stream', splitting: true, worker: true },
] as const;
export type BundleName = (typeof BUNDLES)[number]['name'];

const holds = (meta: Metafile, out: string, module: string): boolean =>
  Object.keys(meta.outputs[out].inputs).some((i) => i.endsWith(module));

/** Builds one bundle into `outdir` (default: the package's `dist/browser/`) and returns its manifest. */
export async function bundle(name: BundleName, outdir?: string): Promise<BundleManifest> {
  const b = BUNDLES.find((x) => x.name === name)!;
  const pkg = join(root, 'packages', b.pkg);
  const dir = outdir ?? join(pkg, 'dist/browser');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: { [b.name]: join(pkg, 'src/index.ts') },
    outdir: dir,
    bundle: true,
    splitting: b.splitting,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'linked',
    define: { 'process.env.NODE_ENV': '"production"' },
    metafile: true,
    logLevel: 'warning',
  });
  const file = (path: string): BundleFile => ({ file: basename(path), bytes: statSync(path).size });
  const manifest: BundleManifest = { entry: file(join(dir, `${b.name}.js`)), chunks: [] };
  for (const out of Object.keys(metafile.outputs)) {
    if (!out.endsWith('.js') || basename(out) === `${b.name}.js`) continue;
    const f = file(join(root, out));
    if (holds(metafile, out, 'elkjs/lib/elk.bundled.js')) manifest.elk = f;
    else if (holds(metafile, out, 'elkjs/lib/elk-api.js')) manifest.elkApi = f;
    else manifest.chunks.push(f);
  }
  if (b.worker) {
    const worker = createRequire(join(pkg, 'package.json')).resolve('elkjs/lib/elk-worker.min.js');
    copyFileSync(worker, join(dir, 'elk-worker.js'));
    manifest.worker = file(join(dir, 'elk-worker.js'));
    // The `.` entry (`dist/index.js`, tsc's output) resolves its default `workerUrl` beside itself, and a bundler resolves that URL at build time.
    if (outdir === undefined) copyFileSync(worker, join(pkg, 'dist/elk-worker.js'));
  }
  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (import.meta.main) {
  const built = await Promise.all(BUNDLES.map((b) => bundle(b.name)));
  for (const [i, m] of built.entries()) {
    const parts = [m.entry, m.elk, m.elkApi, m.worker, ...m.chunks].filter((f): f is BundleFile => !!f);
    // To stderr: scripts/pack.ts runs the build with stdout reserved for its list of tarballs.
    console.error(`${BUNDLES[i].pkg}/dist/browser: ${parts.map((f) => `${f.file} ${f.bytes}`).join(', ')}`);
  }
}
