// D91, D92: `--icons DIR` gives nodes and groups an icon from a local folder, and `--pack FILE` says how one icon set's kinds name its
// files and how its group kinds are drawn. The pack and the folder here are the test's own, shaped like a real set. The fixtures are drawn for the test:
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

/** A pack as an icon set's maintainer would write it: the test's own, laid over the stand-in folder. */
const PACK = {
  'lede-pack': 1,
  name: 'aws',
  prefix: 'aws-',
  icons: [
    { prefix: 'Arch_', suffix: '_48', strip: ['Amazon-', 'AWS-'] },
    { prefix: 'Res_', suffix: '_48_Light' },
  ],
  aliases: { s3: 'simple-storage-service' },
  groups: {
    'aws-vpc': { stroke: '#8C4FFF', dash: 'none', icon: 'Virtual-private-cloud-VPC_32' },
    'aws-az': { stroke: '#00A4A6', dash: '6 4' },
    'aws-account': { stroke: '#E7157B', icon: 'AWS-Account_32' },
    'aws-region': { stroke: '#00A4A6', dash: '3 3', icon: 'Region_32' },
  },
};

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
  put('Architecture-Group-Icons_01012026/Virtual-private-cloud-VPC_32.svg', svg('#444444'));
  put('Architecture-Group-Icons_01012026/Region_32.svg', 'not a picture');
  put('plain/queue.svg', svg('#555555'));
  put('plain/zone.svg', svg('#666666'));
  writeFileSync(join(dir, 'pack.json'), JSON.stringify(PACK));
  writeFileSync(join(dir, 'p.lede'), source);
  return { dir, icons };
}
const images = (html: string) => [...html.matchAll(/<image [^>]*href="([^"]*)"/g)].map((m) => m[1]);
interface Diag {
  code: string;
  severity: string;
  line: number;
  message: string;
  detail?: { node?: string; group?: string; kind: string; reason: string };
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
  const r = run(['build', 'p.lede', '-o', 'p.html', '--icons', icons, '--pack', 'pack.json'], dir);
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(join(dir, 'p.html'), 'utf8');
  // Each node is drawn in the desktop and the phone drawing; the 48-unit file is the one read.
  assert.deepEqual([...new Set(images(html))].toSorted(), [uri('#111111'), uri('#222222'), uri('#333333')]);
  assert.ok(!html.includes('AWS-LAMBDA'), 'an icon stands in for the kind tag');
  assert.ok(html.includes('>SVC<'), 'a kind with no prefix keeps its tag');
  assert.deepEqual(checked(dir, '--icons', icons, '--pack', 'pack.json'), []);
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
  const diags = checked(dir, '--icons', icons, '--pack', 'pack.json');
  assert.deepEqual(
    diags.map((d) => [d.code, d.severity, d.line, d.detail]),
    [
      ['diagram-icon', 'warning', 1, { node: 'a', kind: 'aws-lamda', reason: 'unknown' }],
      ['diagram-icon', 'warning', 1, { node: 'b', kind: 'aws-efs', reason: 'type' }],
    ],
  );
  const r = run(['build', 'p.lede', '-o', 'p.html', '--icons', icons, '--pack', 'pack.json'], dir);
  assert.equal(r.status, 0);
  assert.equal((r.stderr.match(/\[diagram-icon\]/g) ?? []).length, 2);
  const html = readFileSync(join(dir, 'p.html'), 'utf8');
  assert.deepEqual(images(html), []);
  assert.ok(html.includes('AWS-LAMDA') && html.includes('AWS-EFS'));
});

test('a near name is offered, and a sequence diagram takes no icon', () => {
  const near = setup(`diagram d\nd: a "A" aws-storage\nd: a -> b\n`);
  assert.match(checked(near.dir, '--icons', near.icons, '--pack', 'pack.json')[0].message, /did you mean aws-simple-storage-service\?/);
  const seq = setup(`diagram s sequence\ns: a "A" aws-lambda\ns: a -> b : call\n`);
  assert.equal(run(['build', 'p.lede', '-o', 'p.html', '--icons', seq.icons, '--pack', 'pack.json'], seq.dir).status, 0);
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
  assert.match(help, /--icons DIR\s+build\/watch\/check: a folder of SVG icons of your own/);
  assert.match(help, /--pack FILE\s+build\/watch\/check: a pack, a JSON file/);
  for (const cmd of ['build', 'watch', 'check'])
    assert.match(help, new RegExp(`lede ${cmd} [^\\n]*(\\n\\s+[^\\n]*)?\\[--pack FILE\\]`), cmd);
  assert.match(help, /W diagram-icon/);
});

const GROUPS = `@title Groups
diagram net
net: a "A" svc
net: b "B" svc
net: a -> b
net: group vpc "VPC" kind=aws-vpc a
net: group az "Zone" kind=aws-az b
net: group acct "Account" kind=aws-account vpc, az
net: group reg "Region" kind=aws-region acct
net: group odd "Odd" kind=aws-moon reg
net: group team "Team" kind=team odd
`;

test('--icons gives a group of a known kind its corner icon (D92) and warns for a missing, unreadable or unknown one', () => {
  const { dir, icons } = setup(GROUPS);
  const r = run(['build', 'p.lede', '-o', 'p.html', '--icons', icons, '--pack', 'pack.json'], dir);
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(join(dir, 'p.html'), 'utf8');
  assert.deepEqual([...new Set(images(html))], [uri('#444444')]);
  const warns = checked(dir, '--icons', icons, '--pack', 'pack.json').filter((d) => d.code === 'diagram-icon');
  assert.deepEqual(
    warns.map((d) => d.detail),
    [
      { group: 'acct', kind: 'aws-account', reason: 'missing' },
      { group: 'reg', kind: 'aws-region', reason: 'type' },
      { group: 'odd', kind: 'aws-moon', reason: 'unknown' },
    ],
    'aws-az has no icon in the set and a kind without the prefix is not looked up: neither warns',
  );
  for (const d of warns) assert.equal(d.line, 2);
});

test('with --pack and no --icons a group kind draws its line and no picture, and only an unknown kind warns', () => {
  const { dir } = setup(GROUPS);
  const r = run(['build', 'p.lede', '-o', 'p.html', '--pack', 'pack.json'], dir);
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(join(dir, 'p.html'), 'utf8');
  assert.deepEqual(images(html), []);
  assert.ok(html.includes('stroke:#8C4FFF'));
  assert.deepEqual(
    checked(dir, '--pack', 'pack.json').map((d) => d.detail),
    [{ group: 'odd', kind: 'aws-moon', reason: 'unknown' }],
  );
  // No pack: a group kind is a word the page carries, drawn as a plain group, with nothing reported.
  assert.equal(run(['build', 'p.lede', '-o', 'q.html'], dir).status, 0);
  assert.ok(!readFileSync(join(dir, 'q.html'), 'utf8').includes('stroke:#8C4FFF'));
  assert.deepEqual(checked(dir), []);
});

test('--icons with no pack: a kind is the name of a file, for a node and for a group, and an absent file is no finding', () => {
  const { dir, icons } = setup(`@title Plain
diagram d
d: a "Jobs" queue
d: b "Worker" svc
d: a -> b
d: group g "Zone A" kind=zone a, b
`);
  const plain = join(icons, 'plain');
  const r = run(['build', 'p.lede', '-o', 'p.html', '--icons', plain], dir);
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(join(dir, 'p.html'), 'utf8');
  assert.deepEqual([...new Set(images(html))].toSorted(), [uri('#555555'), uri('#666666')]);
  assert.ok(html.includes('SVC'), 'a kind with no file keeps its tag');
  assert.deepEqual(checked(dir, '--icons', plain), []);
});

test('--pack refuses a file that is not a pack, and names what is wrong', () => {
  const { dir } = setup(PAGE);
  const bad: [string, RegExp][] = [
    ['[]', /not a JSON object/],
    ['{', /not JSON/],
    ['{"lede-pack":2,"prefix":"x-","icons":[]}', /"lede-pack" must be 1/],
    ['{"lede-pack":1,"prefix":"X","icons":[]}', /"prefix"/],
    ['{"lede-pack":1,"prefix":"x-"}', /"icons"/],
    ['{"lede-pack":1,"prefix":"x-","icons":[],"groups":{"x-a":{"stroke":"red;fill:url(//e)"}}}', /"stroke"/],
    ['{"lede-pack":1,"prefix":"x-","icons":[],"groups":{"x-a":{"dash":"1;"}}}', /"dash"/],
    ['{"lede-pack":1,"prefix":"x-","icons":[],"groups":{"x-a":{"icon":"../../etc/passwd"}}}', /"icon"/],
    ['{"lede-pack":1,"prefix":"x-","icons":[],"groups":{"y-a":{}}}', /must be a kind that starts with/],
  ];
  for (const [text, why] of bad) {
    writeFileSync(join(dir, 'bad.json'), text);
    const r = run(['check', 'p.lede', '--pack', 'bad.json'], dir);
    assert.equal(r.status, 2, text);
    assert.match(r.stderr, why);
  }
  for (const args of [['--pack'], ['--pack', 'nowhere.json'], ['--pack', 'pack.json', '--pack', 'pack.json']]) {
    const r = run(['check', 'p.lede', ...args], dir);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--pack/);
  }
});

test('a kind named like an object member finds its own icon file', () => {
  const { dir, icons } = setup('diagram d\nd: a "A" kind=constructor\nd: a -> b\n');
  writeFileSync(join(icons, 'plain/constructor.svg'), svg('#777777'));
  const r = run(['build', 'p.lede', '--icons', icons, '-o', 'out.html'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([...new Set(images(readFileSync(join(dir, 'out.html'), 'utf8')))], [uri('#777777')]);
});
