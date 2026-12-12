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

// D92: a group's kind picks AWS's boundary line; `icon` (set by the command line) adds the corner picture.
const GSRC = (kind: string) => `diagram d dir=LR\nd: a "Function" fn\nd: b "Queue" queue\nd: a -> b\nd: group g "Network" ${kind} a, b\n`;
const grouped = async (kind: string, icon?: string): Promise<string> => {
  const doc = parse(GSRC(kind));
  const group = (doc.blocks.find((b) => b.type === 'diagram') as DiagramBlock).groups[0];
  if (icon !== undefined) group.icon = icon;
  return render(doc, { fragment: true });
};
const groupRects = (html: string) => [...html.matchAll(/<rect class="grp"([^>]*)>/g)].map((m) => m[1]);

test('a known group kind has square corners and its own line; the label is still drawn', async () => {
  const html = await grouped('kind=aws-vpc');
  const rects = groupRects(html);
  assert.ok(rects.length >= 1);
  for (const r of rects) {
    assert.match(r, /rx="0"/);
    assert.match(r, /style="stroke:#8C4FFF;stroke-dasharray:none"/);
  }
  assert.match(await grouped('kind=aws-az'), /style="stroke:#00A4A6;stroke-dasharray:6 4"/);
  assert.ok(html.includes('Network'));
  assert.deepEqual(images(html), [], 'no icon without one set');
});

test('a group with no kind, or one the renderer does not know, is drawn as a group always was', async () => {
  const plain = await grouped('');
  for (const r of groupRects(plain)) assert.ok(r.includes('rx="8"') && !r.includes('style='));
  assert.equal(await grouped('kind=team'), plain);
  assert.equal(await grouped('kind=team', ICON), plain, 'an icon on an unknown kind is not drawn');
});

test('a known kind with a data: icon draws it in the corner, square and unturned; any other icon value is not drawn', async () => {
  const html = await grouped('kind=aws-vpc', ICON);
  const drawn = images(html);
  assert.ok(drawn.length >= 1);
  for (const attrs of drawn) {
    assert.match(attrs, /width="(24|16)" height="\1"/);
    assert.ok(attrs.includes(`href="${ICON}"`));
    assert.ok(!attrs.includes('transform'));
  }
  const bare = await grouped('kind=aws-vpc');
  for (const icon of ['https://example.com/a.svg', 'a.svg', 'javascript:alert(1)']) assert.equal(await grouped('kind=aws-vpc', icon), bare);
});
