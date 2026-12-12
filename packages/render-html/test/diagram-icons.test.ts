// D91: a flow node that carries `icon` (set by the command line's `--icons`, never by the parser) draws it in place of its kind tag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, type DiagramBlock } from '@lede-lang/core';
import { render } from '../src/index.ts';

const SRC = `diagram d dir=LR\nd: a "Function" aws-lambda "handler"\nd: b "Queue" queue\nd: a -> b\n`;
const ICON = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=';
const withIcon = async (icon: string | undefined): Promise<string> => {
  const doc = parse(SRC);
  const node = (doc.blocks.find((b) => b.type === 'diagram') as DiagramBlock).nodes[0];
  if (icon !== undefined) node.icon = icon;
  return render(doc, { fragment: true });
};
const images = (html: string) => [...html.matchAll(/<image ([^>]*)>/g)].map((m) => m[1]);

test('a node with a data: icon draws it at 32 units, square, with no transform, and drops its kind tag', async () => {
  const html = await withIcon(ICON);
  const drawn = images(html);
  assert.ok(drawn.length >= 1);
  for (const attrs of drawn) {
    assert.match(attrs, /width="32" height="32"/);
    assert.ok(attrs.includes(`href="${ICON}"`));
    assert.ok(!attrs.includes('transform'));
  }
  assert.ok(!html.includes('AWS-LAMBDA'));
  assert.ok(html.includes('QUEUE'), 'the other node keeps its tag');
});

test('the parser never sets icon, and a page without one is unchanged', async () => {
  const doc = parse(SRC);
  assert.ok(!('icon' in (doc.blocks.find((b) => b.type === 'diagram') as DiagramBlock).nodes[0]));
  const html = await withIcon(undefined);
  assert.deepEqual(images(html), []);
  assert.ok(html.includes('AWS-LAMBDA'));
});

test('an icon that is not a data: image is not drawn, so the page fetches nothing', async () => {
  for (const icon of ['https://example.com/a.svg', '//example.com/a.svg', 'a.svg', 'data:text/html,<p>', 'javascript:alert(1)']) {
    const html = await withIcon(icon);
    assert.deepEqual(images(html), [], icon);
    assert.ok(html.includes('AWS-LAMBDA'), icon);
    assert.ok(!html.includes('example.com'), icon);
  }
});
