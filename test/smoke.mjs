// The installed command, used the way a person uses it, on whatever system and Node this runs on. Plain JavaScript with no
// dependency, so it runs on the oldest Node the packages support, which cannot run this repository's TypeScript. CI runs it on
// Windows, macOS and Linux against the packed tarballs:
//   node test/smoke.mjs <folder the four tarballs are installed in>
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const app = process.argv[2];
if (!app) throw new Error('usage: node test/smoke.mjs <install-folder>');
const pkg = resolve(app, 'node_modules/@lede-lang/cli');
const bin = join(pkg, JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).bin.lede);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'lede smoke '));
const lede = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });
const step = (name) => console.log(`ok  ${name}`);

const version = lede('--version');
assert.equal(version.status, 0, version.stderr);
step(`lede ${version.stdout.trim()} on ${process.platform}, Node ${process.version}`);

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
mkdirSync(join(dir, 'data'));
writeFileSync(join(dir, 'data', 'sales.csv'), 'month,orders\r\nMay,12\r\nJune,18\r\n');
writeFileSync(join(dir, 'dot.png'), Buffer.from(PNG, 'base64'));
writeFileSync(
  join(dir, 'page.lede'),
  '# Orders\r\n\r\ndata sales < data/sales.csv\r\n\r\nchart bar sales\r\n\r\nimage dot.png "A dot"\r\n\r\ndiagram f\r\nf: a "Shop"\r\nf: b "Store"\r\nf: a -> b : saves\r\n',
);
const check = lede('check', 'page.lede');
assert.equal(check.status, 0, check.stderr);
assert.match(check.stderr, /^ok$/m);
step('check: CRLF lines, a data file in a folder, an image');

const build = lede('build', 'page.lede', '-o', 'page.html');
assert.equal(build.status, 0, build.stderr);
const page = readFileSync(join(dir, 'page.html'), 'utf8');
assert.ok(page.includes('June') && page.includes('data:image/png;base64,') && page.includes('Store') && !page.includes('<script'));
step('build: the data, the picture and the diagram are in one file with no script');

writeFileSync(join(dir, 'out.lede'), '# T\n\ndata d < ../secret.csv\n\ntable d\n');
const outside = lede('check', 'out.lede');
assert.equal(outside.status, 1);
assert.match(outside.stdout + outside.stderr, /outside the document's directory/);
step("check: a data file outside the document's folder is refused");

const sample = lede('build', join(root, 'examples', 'kitchen-sink.lede'), '-o', join(dir, 'sample.html'));
assert.equal(sample.status, 0, sample.stderr);
step('build: the kitchen-sink example');

const { compile } = await import(pathToFileURL(resolve(app, 'node_modules/@lede-lang/html/dist/index.js')).href);
assert.match((await compile('# Hi\n')).html, /<h1[^>]*>Hi<\/h1>/);
step('import { compile }');

// watch: a save rebuilds the page.
const child = spawn(process.execPath, [bin, 'watch', 'page.lede', '-o', 'watched.html'], { cwd: dir, stdio: 'ignore' });
const until = async (what, done) => {
  for (let i = 0; i < 150; i++) {
    try {
      if (done()) return;
    } catch {
      // not written yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timed out waiting for ${what}`);
};
const watched = () => readFileSync(join(dir, 'watched.html'), 'utf8');
try {
  await until('the first build', () => watched().includes('Orders'));
  // The watcher starts after the first build is written, so the save is repeated until one is seen.
  await until('the rebuild', () => {
    writeFileSync(join(dir, 'page.lede'), '# Changed\n');
    return watched().includes('Changed');
  });
} finally {
  child.kill();
}
step('watch: a save rebuilds the page');
