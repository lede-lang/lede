// The limits a document is held to (D94): a diagram that would take minutes to lay out, and a source too long to read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/index.ts';
import { DIAGRAM_NODES_MAX, SOURCE_MAX, diagramEdgesMax, diagramExcess } from '../src/limits.ts';

const errors = (src: string) => parse(src).diagnostics.filter((d) => d.severity === 'error');
const net = (nodes: number, edges: number, kind = '') =>
  [
    `diagram net${kind}`,
    ...Array.from({ length: nodes }, (_, i) => `net: n${i} "N${i}"`),
    ...Array.from({ length: edges }, (_, i) => `net: n${i % nodes} -> n${(i * 7 + 1) % nodes} : e${i}`),
  ].join('\n');

test('a diagram at the limit passes and one past it is an error that names what and how many', () => {
  assert.deepEqual(errors(net(DIAGRAM_NODES_MAX, 0)), []);
  const [d] = errors(net(DIAGRAM_NODES_MAX + 1, 0));
  assert.equal(d?.code, 'diagram-size');
  assert.deepEqual(d?.detail, { name: 'net', what: 'nodes', count: 201, max: 200 });
});

test('the edge limit falls as the diagram grows, and never below a tree of the nodes', () => {
  for (let n = 1; n <= DIAGRAM_NODES_MAX; n++) assert.ok(diagramEdgesMax(n) >= n, String(n));
  const n = 40;
  const max = diagramEdgesMax(n);
  assert.deepEqual(errors(net(n, max)), []);
  assert.deepEqual(errors(net(n, max + 1))[0]?.detail, { name: 'net', what: 'edges', count: max + 1, max });
});

test('a sequence diagram has no layout to run away, so it has no such limit', () => {
  assert.equal(diagramExcess({ kind: 'sequence', nodes: [], edges: Array.from({ length: 5000 }) as never }), null);
});

test('a source past the limit is an error, once, and the text before it is still read', () => {
  const doc = parse(`# Title\n\n${'A line of text.\n\n'.repeat(Math.ceil(SOURCE_MAX / 17) + 10)}`);
  const found = doc.diagnostics.filter((d) => d.code === 'source-size');
  assert.equal(found.length, 1);
  assert.deepEqual(found[0]?.detail, { max: SOURCE_MAX });
  assert.equal(doc.blocks[0]?.type, 'heading');
});
