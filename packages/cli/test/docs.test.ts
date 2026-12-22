// docs/troubleshooting.md names every diagnostic code, and none the compiler does not have (D94).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (p: string) => readFileSync(join(root, p), 'utf8');

/** The codes reported anywhere in the sources: `diag('error', 'code'`, `code: 'code'` and the parser's local `fail('code'`. */
function codes(): Set<string> {
  const found = new Set<string>();
  for (const pkg of ['core', 'cli', 'stream'])
    for (const f of readdirSync(join(root, 'packages', pkg, 'src')).filter((n) => n.endsWith('.ts')))
      for (const m of read(`packages/${pkg}/src/${f}`).matchAll(/(?:'(?:error|warning)',|\bcode:|\bfail\()\s*'([a-z]+(?:-[a-z]+)*)'/g))
        found.add(m[1]);
  for (const f of readdirSync(join(root, 'conformance/errors')).filter((n) => n.endsWith('.json')))
    for (const d of JSON.parse(read(`conformance/errors/${f}`)) as { code: string }[]) found.add(d.code);
  return found;
}

test('every diagnostic code is explained in docs/troubleshooting.md, and every code there exists', () => {
  const rows = read('docs/troubleshooting.md')
    .split('\n')
    .filter((l) => l.startsWith('| `') && !l.startsWith('| `ok`') && !l.startsWith('| `lede: '));
  const documented = new Set(rows.flatMap((l) => [...l.split(' | ')[0].matchAll(/`([a-z-]+)`/g)].map((m) => m[1])));
  const real = codes();
  assert.ok(real.size > 80, `only ${real.size} codes found`);
  assert.deepEqual([...real].filter((c) => !documented.has(c)).toSorted(), [], 'not in the page');
  // The other way round any quoted word of the sources will do: some codes go through a helper with its own shape.
  const quoted = ['core', 'cli', 'stream']
    .flatMap((p) => readdirSync(join(root, `packages/${p}/src`)).map((f) => read(`packages/${p}/src/${f}`)))
    .join('');
  assert.deepEqual([...documented].filter((c) => !real.has(c) && !quoted.includes(`'${c}'`)).toSorted(), [], 'not a code');
});
