// D91: `--icons DIR` gives `aws-NAME` nodes the icon of that name from a local folder. The fixtures here are drawn for the test:
// the AWS icon set may not be redistributed, so no file of it is in this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const CLI = new URL('../src/cli.ts', import.meta.url).pathname;
const run = (args: string[], cwd: string) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
const svg = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${fill}"/></svg>`;
const uri = (fill: string) => `data:image/svg+xml;base64,${Buffer.from(svg(fill)).toString('base64')}`;

/** A folder laid out as the AWS package is, with stand-in pictures, and a page beside it. */
function setup(source: string): { dir: string; icons: string } {
  const dir = mkdtempSync(join(tmpdir(), 'lede-icons-'));
  const icons = join(dir, 'pack');
  const put = (path: string, text: string) => {
    mkdirSync(join(icons, path, '..'), { recursive: true });
    writeFileSync(join(icons, path), text);
  };
  put('Architecture-Service-Icons_01012026/Arch_Compute/48/Arch_AWS-Lambda_48.svg', svg('#111111'));
  put('Architecture-Service-Icons_01012026/Arch_Compute/64/Arch_AWS-Lambda_64.svg', svg('#999999'));
  put('Architecture-Service-Icons_01012026/Arch_Storage/48/Arch_Amazon-Simple-Storage-Service_48.svg', svg('#222222'));
  put('Architecture-Service-Icons_01012026/Arch_Storage/48/Arch_Amazon-EFS_48.svg', 'not a picture');
  put('Resource-Icons_01012026/Res_General-Icons/Res_48_Light/Res_Users_48_Light.svg', svg('#333333'));
  writeFileSync(join(dir, 'p.lede'), source);
  return { dir, icons };
}
const images = (html: string) => [...html.matchAll(/<image [^>]*href="([^"]*)"/g)].map((m) => m[1]);
interface Diag {
  code: string;
  severity: string;
  line: number;
  message: string;
  detail?: { node: string; kind: string; reason: string };
}
const checked = (dir: string, ...args: string[]): Diag[] =>
  (JSON.parse(run(['check', 'p.lede', '--json', ...args], dir).stdout) as Record<string, Diag[]>)['p.lede'];

const PAGE = `@title Icons
diagram site dir=LR
site: u "Visitors" aws-users
site: fn "Collector" aws-lambda "analytics"
site: b "Bucket" aws-s3
site: api "API" svc
site: u -> fn -> b
site: fn -> api
`;

test('--icons draws the icon of an aws- kind, by service name, alias and general name, and leaves other kinds alone', () => {
  const { dir, icons } = setup(PAGE);
  const r = run(['build', 'p.lede', '-o', 'p.html', '--icons', icons], dir);
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(join(dir, 'p.html'), 'utf8');
  // Each node is drawn in the desktop and the phone drawing; the 48-unit file is the one read.
  assert.deepEqual([...new Set(images(html))].toSorted(), [uri('#111111'), uri('#222222'), uri('#333333')]);
  assert.ok(!html.includes('AWS-LAMBDA'), 'an icon stands in for the kind tag');
  assert.ok(html.includes('>SVC<'), 'a kind with no prefix keeps its tag');
  assert.deepEqual(checked(dir, '--icons', icons), []);
});

test('without --icons an aws- kind is an ordinary kind tag and the page holds no icon', () => {
  const { dir } = setup(PAGE);
  assert.equal(run(['build', 'p.lede', '-o', 'p.html'], dir).status, 0);
  const html = readFileSync(join(dir, 'p.html'), 'utf8');
  assert.deepEqual(images(html), []);
  assert.ok(html.includes('AWS-LAMBDA'));
  assert.deepEqual(checked(dir), []);
});

test('an unknown name, and a file that is not an SVG, keep the tag with W diagram-icon; build and check agree', () => {
  const { dir, icons } = setup(`diagram d\nd: a "A" aws-lamda\nd: b "B" aws-efs\nd: a -> b\n`);
  const diags = checked(dir, '--icons', icons);
  assert.deepEqual(
    diags.map((d) => [d.code, d.severity, d.line, d.detail]),
    [
      ['diagram-icon', 'warning', 1, { node: 'a', kind: 'aws-lamda', reason: 'unknown' }],
      ['diagram-icon', 'warning', 1, { node: 'b', kind: 'aws-efs', reason: 'type' }],
    ],
  );
  const r = run(['build', 'p.lede', '-o', 'p.html', '--icons', icons], dir);
  assert.equal(r.status, 0);
  assert.equal((r.stderr.match(/\[diagram-icon\]/g) ?? []).length, 2);
  const html = readFileSync(join(dir, 'p.html'), 'utf8');
  assert.deepEqual(images(html), []);
  assert.ok(html.includes('AWS-LAMDA') && html.includes('AWS-EFS'));
});

test('a near name is offered, and a sequence diagram takes no icon', () => {
  const near = setup(`diagram d\nd: a "A" aws-storage\nd: a -> b\n`);
  assert.match(checked(near.dir, '--icons', near.icons)[0].message, /did you mean aws-simple-storage-service\?/);
  const seq = setup(`diagram s sequence\ns: a "A" aws-lambda\ns: a -> b : call\n`);
  assert.equal(run(['build', 'p.lede', '-o', 'p.html', '--icons', seq.icons], seq.dir).status, 0);
  assert.deepEqual(images(readFileSync(join(seq.dir, 'p.html'), 'utf8')), []);
});

test('--icons needs a folder that exists, once', () => {
  const { dir, icons } = setup(PAGE);
  for (const args of [
    ['--icons'],
    ['--icons', join(dir, 'nowhere')],
    ['--icons', join(dir, 'p.lede')],
    ['--icons', icons, '--icons', icons],
  ]) {
    const r = run(['build', 'p.lede', '-o', 'p.html', ...args], dir);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--icons/);
  }
});

test('--help documents the flag and the code', () => {
  const help = run(['--help'], tmpdir()).stdout;
  for (const cmd of ['build', 'watch', 'check'])
    assert.match(help, new RegExp(`lede ${cmd} [^\\n]*(\\n\\s+[^\\n]*)?\\[--icons DIR\\]`), cmd);
  assert.match(help, /--icons DIR\s+build\/watch\/check: a folder holding your own copy of the AWS Architecture Icons package/);
  assert.match(help, /W diagram-icon/);
});
