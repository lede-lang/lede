// The packed packages work on their own. The four tarballs from scripts/pack.ts are installed by npm into an empty
// directory outside the workspace, so nothing resolves to a TypeScript source, and are then used the way a user would:
// the `lede` bin, a plain .mjs import, a TypeScript consumer type-checked against the shipped .d.ts files, and the browser
// bundles (`dist/browser/`) loaded in Chromium over http when one is found, with their sizes held to a budget.
// Needs the npm registry (for elkjs and sanitize-html) and takes about 25 seconds, so it runs as `pnpm test:pack`,
// not in `pnpm test`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, resolveChrome } from '../bench/src/shot.ts';
import type { BundleManifest } from '../scripts/bundle-browser.ts';
import { packAll, root, type Packed } from '../scripts/pack.ts';
import { serveStatic } from './static.ts';

let tmp = '';
let app = '';
let packed: Packed[] = [];

const tarText = (file: string, member: string) => execFileSync('tar', ['-xzOf', file, `package/${member}`], { encoding: 'utf8' });
const tarList = (file: string) =>
  execFileSync('tar', ['-tzf', file], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map((f) => f.replace(/^package\//, ''));

function run(cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { cwd: app, encoding: 'utf8' });
  if (r.error) throw r.error;
  return r;
}

before(() => {
  // Under the OS temp dir, never inside the repo: module resolution walks up parent directories and would find the
  // workspace's node_modules, where @lede-lang/* still point at src/.
  tmp = mkdtempSync(join(tmpdir(), 'lede-pack-'));
  packed = packAll(join(tmp, 'tarballs'));
  app = join(tmp, 'app');
  mkdirSync(app);
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'lede-pack-test', private: true, type: 'module' }));
  // One install for all four: separately, the html tarball's dependency on @lede-lang/core would go to the registry.
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--loglevel=error', ...packed.map((p) => p.filename)], {
    cwd: app,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
});

after(() => {
  if (tmp && !process.env.KEEP_PACK) rmSync(tmp, { recursive: true, force: true });
});

test('every package is packed at one version, with the workspace protocol resolved', () => {
  assert.deepEqual(
    packed.map((p) => p.name),
    ['@lede-lang/core', '@lede-lang/html', '@lede-lang/stream', '@lede-lang/cli'],
  );
  const versions = new Set(packed.map((p) => p.version));
  assert.equal(versions.size, 1, 'the four packages are versioned in lockstep (workspace:* becomes an exact pin)');
  for (const p of packed) {
    const text = tarText(p.filename, 'package.json');
    assert.doesNotMatch(text, /workspace:/, p.name);
    const m = JSON.parse(text) as { dependencies?: Record<string, string> };
    for (const [dep, range] of Object.entries(m.dependencies ?? {}))
      if (dep.startsWith('@lede-lang/')) assert.equal(range, p.version, `${p.name} pins ${dep}`);
  }
});

test('packed manifests point at dist/, and the tarballs hold the build, the sources and the licence only', () => {
  for (const p of packed) {
    const m = JSON.parse(tarText(p.filename, 'package.json')) as Record<string, unknown>;
    const files = tarList(p.filename);
    assert.ok(files.includes('LICENSE'), `${p.name} ships LICENSE`);
    assert.ok(files.includes('README.md'), `${p.name} ships a README, which is the npm package page`);
    assert.equal(m.license, 'Apache-2.0');
    for (const f of files)
      assert.match(
        f,
        /^(LICENSE|README\.md|package\.json|src\/[\w-]+\.ts|dist\/[\w-]+\.(js|d\.ts)(\.map)?|dist\/browser\/[\w.-]+\.(js|json|txt))$/,
        `${p.name}: ${f}`,
      );
    if (p.name === '@lede-lang/cli') {
      assert.deepEqual(m.bin, { lede: './dist/cli.js' });
      assert.deepEqual(m.exports, { './confine': { types: './dist/confine.d.ts', default: './dist/confine.js' } });
      assert.match(tarText(p.filename, 'dist/cli.js'), /^#!\/usr\/bin\/env node\n/);
    } else {
      const main = { '.': { types: './dist/index.d.ts', default: './dist/index.js' } };
      assert.deepEqual(m.exports, p.name === '@lede-lang/stream' ? { ...main, './browser': './dist/browser/lede-stream.js' } : main);
      assert.equal(m.types, './dist/index.d.ts');
      assert.ok(files.includes('dist/browser/manifest.json'), `${p.name} ships its browser bundle`);
    }
    assert.deepEqual(m.publishConfig, { access: 'public', provenance: true }, 'pnpm moved the overrides into the manifest');
  }
});

test('the installed lede bin builds and checks a page', () => {
  copyFileSync(join(root, 'examples/kitchen-sink.lede'), join(app, 'page.lede'));
  // A data file next to the page, so the CLI's confined file loader runs from the installed copy too.
  writeFileSync(join(app, 'q.csv'), 'quarter,revenue\nQ1,10\nQ2,14\n');
  writeFileSync(join(app, 'small.lede'), '# Small\n\ndata q < q.csv\nchart bar q title="Revenue"\n');
  writeFileSync(join(app, 'bad.lede'), '# Bad\n\nchart lien q\n');
  const bin = join(app, 'node_modules/.bin/lede');
  assert.equal(
    run(bin, ['--version']).stdout.trim(),
    packed.find((q) => q.name === '@lede-lang/cli')?.version,
    'read from the packed package.json',
  );

  for (const page of ['page', 'small']) {
    const b = run(bin, ['build', `${page}.lede`, '-o', `${page}.html`]);
    assert.equal(b.status, 0, b.stderr);
    const html = readFileSync(join(app, `${page}.html`), 'utf8');
    assert.match(html, /^<!doctype html>/i);
    assert.match(html, /<svg/);
    assert.doesNotMatch(html, /<script/i, 'zero-JS output (D10)');
  }

  const ok = run(bin, ['check', 'page.lede', 'small.lede']);
  assert.equal(ok.status, 0, ok.stderr);

  const bad = run(bin, ['check', '--json', 'bad.lede']);
  assert.equal(bad.status, 1, bad.stderr);
  const report = JSON.parse(bad.stdout) as Record<string, { severity: string; code: string; line: number; col: number }[]>;
  assert.deepEqual(Object.keys(report), ['bad.lede']);
  const [d] = report['bad.lede'];
  assert.equal(d.severity, 'error');
  assert.equal(d.line, 3);
  assert.equal(typeof d.code, 'string');
});

test('the installed lede bin builds a shell page whose script hashes to its policy, and refuses --unsafe-html', () => {
  writeFileSync(join(app, 'ask.lede'), '# Go\n\nask a | Who?\nexport json\n');
  const bin = join(app, 'node_modules/.bin/lede');
  const b = run(bin, ['build', 'ask.lede', '--shell', '-o', 'ask.html']);
  assert.equal(b.status, 0, b.stderr);
  const html = readFileSync(join(app, 'ask.html'), 'utf8');
  const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2);
  const hash = `sha256-${createHash('sha256').update(scripts[1][2], 'utf8').digest('base64')}`;
  assert.ok(html.includes(`; script-src '${hash}'">`), 'the policy names the runtime');
  assert.equal(run(bin, ['build', 'ask.lede', '--shell', '--unsafe-html']).status, 2);
});

test('plain Node imports the libraries from dist/', () => {
  writeFileSync(
    join(app, 'use.mjs'),
    `import { compile } from '@lede-lang/html';
import { parse } from '@lede-lang/core';
const { html, doc } = await compile('# Hello\\n\\ndiagram f\\nf: a -> b\\n');
console.log(JSON.stringify({
  html: html.slice(0, 15), svg: html.includes('<svg'), errors: doc.diagnostics.length,
  blocks: parse('# Hi').blocks.length,
  coreUrl: import.meta.resolve('@lede-lang/core'), htmlUrl: import.meta.resolve('@lede-lang/html'),
}));
`,
  );
  const r = run(process.execPath, ['use.mjs']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.match(String(out.html), /^<!doctype html>/i);
  assert.equal(out.svg, true);
  assert.equal(out.errors, 0);
  assert.equal(out.blocks, 1);
  assert.match(String(out.coreUrl), /\/node_modules\/@lede-lang\/core\/dist\/index\.js$/);
  assert.match(String(out.htmlUrl), /\/node_modules\/@lede-lang\/html\/dist\/index\.js$/);
});

test('the CLI confinement subpath resolves from the installed tarball and keeps its symlink checks', () => {
  mkdirSync(join(app, 'tree/inside'), { recursive: true });
  mkdirSync(join(app, 'outside'), { recursive: true });
  writeFileSync(join(app, 'tree/inside/a.csv'), 'k,v\n');
  writeFileSync(join(app, 'outside/secret.csv'), 'k,v\n');
  symlinkSync(join(app, 'outside'), join(app, 'tree/link'));
  writeFileSync(
    join(app, 'confine.mjs'),
    `import { confine, Unreachable } from '@lede-lang/cli/confine';
const base = new URL('./tree', import.meta.url).pathname;
const refused = (p) => { try { confine(base, p); return false; } catch (e) { return e instanceof Unreachable && e.reason; } };
console.log(JSON.stringify({
  url: import.meta.resolve('@lede-lang/cli/confine'),
  inside: confine(base, 'inside/a.csv').endsWith('/tree/inside/a.csv'),
  parent: refused('../outside/secret.csv'), symlink: refused('link/secret.csv'),
}));
`,
  );
  const r = run(process.execPath, ['confine.mjs']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.match(String(out.url), /\/node_modules\/@lede-lang\/cli\/dist\/confine\.js$/);
  assert.equal(out.inside, true);
  assert.equal(out.parent, 'outside');
  assert.equal(out.symlink, 'outside');
});

test('the installed library renders a shell page whose script hashes to its policy', () => {
  writeFileSync(
    join(app, 'shell.mjs'),
    `import { createHash } from 'node:crypto';
import { compile, RUNTIME, RUNTIME_SHA256 } from '@lede-lang/html';
const { html } = await compile('ask a | q\\nexport json', { shell: true });
const scripts = [...html.matchAll(/<script([^>]*)>([\\s\\S]*?)<\\/script>/g)];
const digest = (s) => 'sha256-' + createHash('sha256').update(s, 'utf8').digest('base64');
console.log(JSON.stringify({ n: scripts.length, text: scripts[1][2] === RUNTIME, hash: digest(scripts[1][2]) === RUNTIME_SHA256, csp: html.includes("script-src '" + RUNTIME_SHA256 + "'") }));
`,
  );
  const r = run(process.execPath, ['shell.mjs']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { n: 2, text: true, hash: true, csp: true });
});

test('a TypeScript consumer type-checks against the shipped declarations', () => {
  writeFileSync(
    join(app, 'use.ts'),
    `import { compile, type RenderOptions } from '@lede-lang/html';
import { parse, LedeStream, type LedeDocument, type Diagnostic } from '@lede-lang/core';
const opts: RenderOptions = { allowRemote: false };
const doc: LedeDocument = parse('# Hi');
const first: Diagnostic | undefined = doc.diagnostics[0];
const stream = new LedeStream();
export const out: Promise<{ html: string; doc: LedeDocument }> = compile('# Hi', opts);
export { first, stream };
`,
  );
  // Strict settings and skipLibCheck off, so a broken specifier or a type leaking from a devDependency fails here.
  writeFileSync(
    join(app, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { module: 'nodenext', target: 'es2023', strict: true, noEmit: true, skipLibCheck: false, types: [] },
      files: ['use.ts'],
    }),
  );
  const r = run(join(root, 'node_modules/.bin/tsc'), ['-p', '.']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('plain Node imports the viewer without a DOM', () => {
  writeFileSync(
    join(app, 'viewer.mjs'),
    `import { LedeStreamView, POLICY } from '@lede-lang/stream';
console.log(JSON.stringify({ view: typeof LedeStreamView, policy: POLICY.startsWith("default-src 'none'"), url: import.meta.resolve('@lede-lang/stream') }));
`,
  );
  const r = run(process.execPath, ['viewer.mjs']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout) as Record<string, unknown>;
  assert.equal(out.view, 'function');
  assert.equal(out.policy, true);
  assert.match(String(out.url), /\/node_modules\/@lede-lang\/stream\/dist\/index\.js$/);
});

const browserDir = (pkg: string) => join(app, 'node_modules/@lede-lang', pkg, 'dist/browser');
const manifestOf = (pkg: string) => JSON.parse(readFileSync(join(browserDir(pkg), 'manifest.json'), 'utf8')) as BundleManifest;

// Each budget is the size measured when the bundle was first built (2026-12) plus 20%, in bytes (internal spec, lede-lang/meta).
// The entries are counted without the layout engine, which is a chunk of its own; the sanitizer is in the entry, since an
// `html` fence is drawn synchronously.
const BUDGET = { core: 124_000, html: 513_000, stream: 503_000, elk: 1_750_000, elkApi: 5_500, worker: 1_913_000 };

test('the browser bundles are within their size budgets, and each manifest names the files beside it', () => {
  const core = manifestOf('core');
  const html = manifestOf('html');
  const stream = manifestOf('stream');
  const sized: [string, { file: string; bytes: number } | undefined, number][] = [
    ['lede-core.js', core.entry, BUDGET.core],
    ['lede-html.js', html.entry, BUDGET.html],
    ['lede-stream.js', stream.entry, BUDGET.stream],
    ['the html elk chunk', html.elk, BUDGET.elk],
    ['the stream elk chunk', stream.elk, BUDGET.elk],
    ['the stream elk-api chunk', stream.elkApi, BUDGET.elkApi],
    ['elk-worker.js', stream.worker, BUDGET.worker],
  ];
  for (const [name, f, max] of sized) {
    assert.ok(f, `${name} is in its manifest`);
    assert.ok(f.bytes <= max, `${name} is ${f.bytes} bytes, over its budget of ${max}`);
  }
  assert.deepEqual([core.entry.file, html.entry.file, stream.entry.file], ['lede-core.js', 'lede-html.js', 'lede-stream.js']);
  assert.equal(core.elk, undefined, 'core holds no layout engine');
  assert.equal(stream.worker?.file, 'elk-worker.js');
  for (const [pkg, m] of [
    ['core', core],
    ['html', html],
    ['stream', stream],
  ] as const)
    for (const f of [m.entry, m.elk, m.elkApi, m.worker, ...m.chunks])
      if (f) assert.equal(readFileSync(join(browserDir(pkg), f.file)).length, f.bytes, `${pkg}: ${f.file}`);
});

// CI's `test` job has no Chromium (its browser checks run in another job), so this skips there; the release workflow sets
// LEDE_REQUIRE_CHROME, which makes a missing Chromium a failure.
const chrome = resolveChrome();
test(
  'Chromium loads the installed browser bundles over http: core parses, html compiles, the viewer streams a flow diagram in its Worker',
  { skip: !chrome && !process.env.LEDE_REQUIRE_CHROME ? 'no Chromium found: set CHROME' : false, timeout: 120_000 },
  async () => {
    assert.ok(chrome, 'no Chromium found, and LEDE_REQUIRE_CHROME is set: set CHROME');
    const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>pack</title></head><body><div id="c" style="height:600px"></div>
<script type="module">
import { parse } from './node_modules/@lede-lang/core/dist/browser/lede-core.js';
import { compile } from './node_modules/@lede-lang/html/dist/browser/lede-html.js';
import { LedeStreamView } from './node_modules/@lede-lang/stream/dist/browser/lede-stream.js';
const workers = [];
const Real = window.Worker;
window.Worker = class extends Real { constructor(url) { super(url); workers.push(String(url)); } };
const src = '# Hello\\n\\ndiagram f\\nf: a -> b\\n\\nDone.\\n';
const { html } = await compile(src);
const view = new LedeStreamView(document.getElementById('c'));
await view.ready;
for (let i = 0; i < src.length; i += 5) view.write(src.slice(i, i + 5));
const end = await view.end();
const main = view.frame.contentDocument.querySelector('main');
window.result = {
  blocks: parse(src).blocks.length, compiled: html.includes('<svg') && !html.includes('<script'),
  equal: end.equal, drawn: !!main.querySelector('figure.dg-fig svg'), busy: view.frame.hasAttribute('aria-busy'), workers,
};
</script></body></html>`;
    const server = await serveStatic(app, { '/pack.html': page });
    const browser = await chromium.launch({ executablePath: chrome });
    try {
      const tab = await browser.newPage();
      const errors: string[] = [];
      tab.on('pageerror', (e) => errors.push(String(e)));
      await tab.goto(`${server.url}/pack.html`);
      await tab
        .waitForFunction('window.result', undefined, { timeout: 30_000 })
        .catch(() => assert.fail(`the page did not finish: ${errors.join('; ')}`));
      const r = await tab.evaluate<Record<string, unknown>>('window.result');
      assert.deepEqual(r, {
        blocks: 3,
        compiled: true,
        equal: true,
        drawn: true,
        busy: false,
        workers: [`${server.url}/node_modules/@lede-lang/stream/dist/browser/elk-worker.js`],
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      await server.close();
    }
  },
);
