// Bytes to text (D94): the CLI refuses a file it cannot read as UTF-8, and a closed pipe ends it quietly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { EncodingError, decode } from '../src/text.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const kindOf = (bytes: Uint8Array): string => {
  try {
    decode(bytes);
    return 'text';
  } catch (e) {
    assert.ok(e instanceof EncodingError);
    return e.kind;
  }
};

test('UTF-8 is read, with or without a byte order mark, and anything else is named', () => {
  assert.equal(decode(Buffer.from('\ufeff# Prix : 5 €')), '# Prix : 5 €');
  assert.equal(decode(new Uint8Array()), '');
  assert.equal(kindOf(Buffer.from('\ufeff# Hi', 'utf16le')), 'utf-16');
  assert.equal(kindOf(Buffer.from('# Hi', 'utf16le')), 'utf-16');
  assert.equal(kindOf(Buffer.from('caf\u00e9', 'latin1')), 'invalid');
  assert.equal(kindOf(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x00, 0x01])), 'binary');
});

test('check and build report a file that is not UTF-8, and a data file that is not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lede-text-'));
  writeFileSync(join(dir, 'p.lede'), Buffer.from('# Caf\u00e9\n', 'latin1'));
  writeFileSync(join(dir, 'd.csv'), Buffer.from('a,b\ncaf\u00e9,2\n', 'latin1'));
  writeFileSync(join(dir, 'q.lede'), '# Q\n\ndata d < d.csv\n\ntable d\n');
  const run = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' });
  const r = run('check', '--json', 'p.lede');
  assert.equal(r.status, 1);
  const [d] = (JSON.parse(r.stdout) as Record<string, { code: string; detail: unknown }[]>)['p.lede'];
  assert.equal(d?.code, 'encoding');
  assert.deepEqual(d?.detail, { kind: 'invalid' });
  assert.equal(run('build', 'p.lede').status, 1);
  writeFileSync(join(dir, 'good.html'), 'the last good page');
  assert.equal(run('build', 'p.lede', '--force', '-o', 'good.html').status, 1);
  assert.equal(readFileSync(join(dir, 'good.html'), 'utf8'), 'the last good page');
  const q = run('check', 'q.lede');
  assert.equal(q.status, 1);
  assert.match(q.stdout + q.stderr, /d\.csv: the text is not valid UTF-8/);
});

test('the oldest Node the command accepts is the one its package names', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const [, major, minor] = /NODE_MIN = \[(\d+), (\d+)\]/.exec(read('../src/cli.ts')) ?? [];
  assert.equal((JSON.parse(read('../package.json')) as { engines: { node: string } }).engines.node, `>=${major}.${minor}`);
});

test('a reader that closes the pipe early ends the build without a stack trace', { skip: process.platform === 'win32' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lede-pipe-'));
  writeFileSync(join(dir, 'p.lede'), `# Long\n\n${'A paragraph of text.\n\n'.repeat(20000)}`);
  const child = spawn(process.execPath, [CLI, 'build', 'p.lede', '-o', '-'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  child.stderr.setEncoding('utf8').on('data', (s: string) => (err += s));
  child.stdout.once('data', () => child.stdout.destroy());
  await once(child, 'close');
  assert.ok(!/EPIPE|\bat /.test(err), err);
});
