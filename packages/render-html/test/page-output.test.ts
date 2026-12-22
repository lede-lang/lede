// What D94 adds to every page: the contents bar, the faces and palettes, right-to-left pages, headings and labels in any script,
// a list for a diagram too large to lay out, and the marks that do not lean on colour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FONT_NAMES, PALETTES, parse } from '@lede-lang/core';
import { compile, contentsBar, sectionOf } from '../src/index.ts';
import { freeId, slug, textWidth, wrapTo } from '../src/util.ts';

const html = async (src: string) => (await compile(src)).html;
/** `n` sections, each with a list and a table: a run of short ones would be drawn as a set of cards, which has no bar. */
const sections = (n: number, name = (i: number) => `Part ${i}`) =>
  Array.from({ length: n }, (_, i) => `## ${name(i + 1)}\n\n1. One\n2. Two\n\ndata d${i} = a,b; x,1\n\ntable d${i}\n`).join('\n');
const barOf = (page: string) => /<nav class="bar[\s\S]*?<\/nav>/.exec(page)?.[0] ?? '';

test('the contents bar comes at four sections, at two when asked for, and never with @toc off', async () => {
  const bar = async (meta: string, n: number) => barOf(await html(`${meta}# T\n\n${sections(n)}`)) !== '';
  assert.equal(await bar('', 3), false);
  assert.equal(await bar('', 4), true);
  assert.equal(await bar('@toc on\n', 1), false);
  assert.equal(await bar('@toc on\n', 2), true);
  assert.equal(await bar('@toc off\n', 9), false);
});

test('every link of the bar names an id on the page, and the first one skips past it', async () => {
  const page = await html(`# T\n\n${sections(4, () => 'Same & "name"')}`);
  const bar = barOf(page);
  const hrefs = [...bar.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
  assert.equal(hrefs.length, 5);
  assert.equal(new Set(hrefs).size, 5);
  assert.equal(hrefs[0], 'contents-end');
  for (const id of hrefs) assert.equal(page.split(` id="${id}"`).length, 2, id);
  assert.match(bar, /Same &amp; &quot;name&quot;/);
});

test('the bar stays in view only while its links fit one line', () => {
  const list = (n: number, text: string) =>
    Array.from({ length: n }, (_, i) => sectionOf({ type: 'heading', level: 2, text, line: 1 }, `<h2 id="s${i}">${text}</h2>`)!);
  assert.match(contentsBar({}, list(4, 'Short')), /class="bar sticky"/);
  assert.match(contentsBar({}, list(4, 'A section name that is much too long to share a line')), /class="bar"/);
});

test('a page without a bar carries none of its rules', async () => {
  assert.ok(!(await html('# T\n\nShort.\n')).includes('contents bar'));
});

test('each palette and set of faces changes the page, and the defaults are the page that names none', async () => {
  const src = '# T\n\nText.\n';
  const plain = await html(src);
  const style = (page: string) => /<style>[\s\S]*<\/style>/.exec(page)![0];
  const palettes = await Promise.all(Object.keys(PALETTES).map(async (p) => style(await html(`@palette ${p}\n${src}`))));
  const faces = await Promise.all(FONT_NAMES.map(async (f) => style(await html(`@fonts ${f}\n${src}`))));
  assert.equal(new Set(palettes).size, palettes.length);
  assert.equal(new Set(faces).size, faces.length);
  assert.equal(palettes[Object.keys(PALETTES).indexOf('paper')], style(plain));
  assert.equal(faces[FONT_NAMES.indexOf('editorial')], style(plain));
  for (const s of [...palettes, ...faces]) assert.ok(!/@font-face|@import|url\(/.test(s));
});

test('a page in a right-to-left language is laid out from the right, and code in it is not', async () => {
  for (const lang of ['ar', 'he', 'fa-IR', 'ur']) assert.match(await html(`@lang ${lang}\n# T\n`), /<html [^>]*dir="rtl"/, lang);
  assert.match(await html('@lang AR\n# T\n'), /<html lang="AR" dir="rtl">/);
  assert.match(await html('@lang ar_EG!\n# T\n'), /<html lang="en">/);
  for (const lang of ['en', 'ja', 'de']) assert.ok(!(await html(`@lang ${lang}\n# T\n`)).includes('dir="rtl"'), lang);
});

test('a heading keeps its letters in its id, whatever the script', () => {
  assert.equal(slug('Überblick & Ziele'), 'überblick-ziele');
  assert.equal(slug('概要'), '概要');
  assert.equal(slug('القسم الأول'), 'القسم-الأول');
  assert.equal(slug('!!!'), 'section');
  // The same word composed and decomposed is one id.
  assert.equal(slug('Cafe\u0301'), slug('Caf\u00e9'));
});

test('a heading never takes an id the compiler gives to something else', () => {
  const none = () => false;
  for (const id of ['contents-end', 'dc1', 'c1-t', 'd12w-a']) assert.equal(freeId(id, none), `section-${id}`);
  assert.equal(freeId('results', none), 'results');
  assert.equal(
    freeId('results', (id) => id === 'results' || id === 'results-2'),
    'results-3',
  );
  // Ten thousand equal headings are numbered in order, without counting up from 2 for each.
  const seen = new Set<string>();
  let asked = 0;
  for (let i = 0; i < 10000; i++) seen.add(freeId('a', (id) => (asked++, seen.has(id))));
  assert.equal([...seen].at(-1), 'a-10000');
  assert.ok(asked < 400_000, `${asked} lookups`);
});

test('every id the compiler makes for something else is one a heading cannot take', async () => {
  const src = `# T

${sections(4)}
data d = n,a,b; x,1,2; y,3,4
chart line d
chart bar d stack max=3
chart area d max=3
chart donut d y=a
diagram net
net: a "A" db
net: b "B"
net: a -> b : go | bad
net: b --> a | good
diagram seq sequence
seq: p "P"
seq: q "Q"
seq: p -> q : hi
decision db "Which one?"
db: option one "One"
ask why | Why?
export json
`;
  const { html: page, doc } = await compile(src, { shell: true });
  assert.deepEqual(doc.diagnostics, []);
  const headings = new Set([...page.matchAll(/<h\d id="([^"]+)"/g)].map((m) => m[1]));
  const made = [...page.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]).filter((id) => !headings.has(id));
  assert.ok(made.length > 15, made.join(' '));
  assert.deepEqual(
    made.filter((id) => freeId(id, () => false) === id),
    [],
  );
});

test('Chinese and Japanese text is measured full width and wraps between characters', () => {
  assert.equal(textWidth('概要', 10), 20);
  const lines = wrapTo('注文を受け付けて在庫を確認する', 60, 10, {});
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(textWidth(l, 10) <= 60, l);
  assert.equal(lines.join(''), '注文を受け付けて在庫を確認する');
  assert.deepEqual(wrapTo('one two', 500), ['one two']);
});

test('a diagram with too much in it is drawn as a list, at once, not laid out', async () => {
  const src = `# T\n\ndiagram net\n${Array.from({ length: 201 }, (_, i) => `net: n${i} "Box ${i}"`).join('\n')}\nnet: n0 -> n1 : calls\n`;
  const { html: page, doc } = await compile(src);
  assert.ok(doc.diagnostics.some((d) => d.code === 'diagram-size' && d.severity === 'error'));
  assert.ok(!page.includes('<path class="e'));
  assert.match(page, /Box 0/);
  assert.match(page, /Box 200/);
});

test('a flow diagram is described with its unconnected nodes', async () => {
  const page = await html('# T\n\ndiagram net\nnet: a "Web"\nnet: b "Store" kind=db\nnet: c "Spare"\nnet: a -> b : reads\n');
  const desc = /<desc[^>]*>([\s\S]*?)<\/desc>/.exec(page)?.[1] ?? '';
  for (const word of ['Web', 'Store', 'reads', 'Spare']) assert.ok(desc.includes(word), `${word} in: ${desc}`);
});

test('the lines after the first are told apart by dashes as well as colour', async () => {
  const two = await html('# T\n\ndata t = d,a,b; 1,2,3; 2,4,1\n\nchart line t\n');
  const one = await html('# T\n\ndata t = d,a; 1,2; 2,4\n\nchart line t\n');
  assert.match(two, /class="[^"]*\bln2\b/);
  assert.ok(!/class="[^"]*\bln2\b/.test(one));
});

test('settings that do nothing are warned about, and the ones that work are not', () => {
  const codes = (src: string) => parse(src).diagnostics.map((d) => d.code);
  assert.deepEqual(codes('@palette Plum\n@fonts SLAB\n@toc ON\n# T\n'), []);
  assert.deepEqual(codes('@palette\n@theme\n@lang\n# T\n'), []);
  // A refused value is as if its line were absent: the one before it stands.
  assert.deepEqual(parse('@palette plum\n@palette mauve\n@lang ar\n@lang no such\n# T\n').meta, { palette: 'plum', lang: 'ar' });
  assert.deepEqual(codes('@palette mauve\n# T\n'), ['meta-value']);
});
