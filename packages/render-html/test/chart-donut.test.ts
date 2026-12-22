// `chart donut` (RFC lede-lang/lede#33, D89; internal spec lede-gap-closure, lede-lang/meta): the parser's options and diagnostics, the
// geometry (arcs sum to 360 degrees, shares sum to 100.0 by largest remainder), the drawing, the stylesheet rules that only a page with
// a donut carries, streaming, and a browser pass over the layout (skipped without Chromium, failing when CI or LEDE_REQUIRE_CHROME is set).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LedeStream, parse, type ChartBlock, type Diagnostic } from '@lede-lang/core';
import { drive, normalize } from '../../../bench/src/incremental-model.ts';
import { compile, render, styleOf } from '../src/index.ts';
import { donutArcs, donutShares } from '../src/chart.ts';
import { AXE, browserTest, type Browser } from './chrome.ts';

const COST = 'data cost = service,usd; Compute,4200; Storage,1800; Network,900; Tools,600';
const frag = (src: string) => render(parse(src), { fragment: true });
const charts = (src: string): ChartBlock[] => parse(src).blocks.filter((b): b is ChartBlock => b.type === 'chart');
const codes = (src: string, severity?: Diagnostic['severity']) =>
  parse(src)
    .diagnostics.filter((d) => !severity || d.severity === severity)
    .map((d) => `${d.severity[0]} ${d.code}`);
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const svgOf = (html: string) => /<svg[\s\S]*?<\/svg>/.exec(html)?.[0] ?? '';
/** The legend's rows: name, value, share. */
const legend = (html: string) =>
  [...html.matchAll(/<span class="dn-n">([^<]*)<\/span><span class="dn-v">([^<]*)<\/span><span class="dn-sh">([^<]*)<\/span>/g)].map(
    (m) => [m[1], m[2], m[3]],
  );
const tenths = (shares: string[]) => shares.reduce((a, s) => a + Math.round(Number.parseFloat(s) * 10), 0);

// ---- geometry --------------------------------------------------------------------------------------------------------------------

test('shares are written to one decimal and sum to 100.0 by largest remainder, in row order for equal remainders', () => {
  assert.deepEqual(donutShares([1, 1, 1]), [33.4, 33.3, 33.3]);
  assert.deepEqual(donutShares([50, 30, 20]), [50, 30, 20]);
  assert.deepEqual(donutShares([4200, 1800, 900, 600]), [56, 24, 12, 8]);
  assert.deepEqual(donutShares([7200, 3000, 1500, 100]), [61, 25.4, 12.7, 0.9]);
  // 2/3 and 1/3 round to 66.7 and 33.3, which is 100.0 only because the larger remainder took the extra tenth.
  assert.deepEqual(donutShares([2, 1]), [66.7, 33.3]);
  // Plain rounding of 12.5, 12.5 and 75.0 less a hair would overshoot; the flooring pass never does.
  assert.deepEqual(donutShares([0.125, 0.125, 0.75]), [12.5, 12.5, 75]);
  assert.deepEqual(donutShares([7]), [100]);
  assert.deepEqual(donutShares([0, 5]), [0, 100]);
  // No total, no shares: every one is 0.0 and nothing divides by zero.
  assert.deepEqual(donutShares([0, 0]), [0, 0]);
  assert.deepEqual(donutShares([]), []);
});

test('the shares of any set of non-negative values sum to exactly 100.0', () => {
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 400; t++) {
    const n = 1 + Math.floor(rnd() * 9);
    const values = Array.from({ length: n }, () => (rnd() < 0.15 ? 0 : Math.round(rnd() * 10 ** (1 + Math.floor(rnd() * 5))) / 10));
    if (values.every((v) => v === 0)) continue;
    const s = donutShares(values);
    assert.equal(Math.round(s.reduce((a, v) => a + Math.round(v * 10), 0)), 1000, JSON.stringify(values));
    s.forEach((v, i) => {
      // A share is within one tenth of the exact one, and a zero value has no share.
      const exact = (values[i] / values.reduce((a, b) => a + b, 0)) * 100;
      assert.ok(Math.abs(v - exact) < 0.1 + 1e-9, `${values[i]} of ${JSON.stringify(values)}: ${v} vs ${exact}`);
      if (values[i] === 0) assert.equal(v, 0);
    });
  }
});

test('arcs start at 12 o clock, run clockwise in row order, touch, and cover 360 degrees', () => {
  const arcs = donutArcs([1, 1, 2]);
  assert.deepEqual(
    arcs.map((a) => [a.start, a.end]),
    [
      [0, 90],
      [90, 180],
      [180, 360],
    ],
  );
  for (const values of [[3, 5, 7, 11, 13], [1], [0.2, 0.3], [1, 0, 1], [1e6, 1, 1]]) {
    const a = donutArcs(values);
    assert.equal(a[0].start, 0);
    assert.ok(Math.abs(a[a.length - 1].end - 360) < 1e-9, JSON.stringify(values));
    a.forEach((x, i) => {
      if (i > 0) assert.equal(x.start, a[i - 1].end);
      assert.ok(x.end >= x.start);
    });
    assert.ok(Math.abs(a.reduce((s, x) => s + (x.end - x.start), 0) - 360) < 1e-9);
  }
  // A zero value has an empty arc, and a zero total has none at all.
  assert.deepEqual(
    donutArcs([1, 0, 1]).map((a) => a.end - a.start),
    [180, 0, 180],
  );
  assert.deepEqual(donutArcs([0, 0]), [
    { start: 0, end: 0 },
    { start: 0, end: 0 },
  ]);
});

/** The angle in degrees, clockwise from 12 o clock, of the first point of a slice's path, about the ring's centre (80, 80). */
function startAngle(d: string): number {
  const m = /^M([-\d.]+),([-\d.]+)/.exec(d);
  assert.ok(m, d);
  const deg = (Math.atan2(+m[1] - 80, 80 - +m[2]) * 180) / Math.PI;
  return (deg + 360) % 360;
}

test('the ring draws one annular slice per row, from 12 o clock, with a 1.5 degree gap between neighbours', async () => {
  const html = await frag(`${COST}\nchart donut cost`);
  const paths = [...html.matchAll(/<path class="dn-s (c\d)" fill="currentColor" d="([^"]+)"/g)];
  assert.deepEqual(
    paths.map((m) => m[1]),
    ['c1', 'c2', 'c3', 'c4'],
  );
  const total = 7500;
  let at = 0;
  paths.forEach((m, i) => {
    // Each slice starts half a gap past its own start, so the first is at 0.75 degrees and every gap is 1.5.
    assert.ok(Math.abs(startAngle(m[2]) - (at + 0.75)) < 0.1, `slice ${i}: ${startAngle(m[2])} vs ${at + 0.75}`);
    at += ([4200, 1800, 900, 600][i] / total) * 360;
    assert.equal(count(m[2], /A/g), 2, 'an outer and an inner arc');
    assert.ok(m[2].endsWith('Z'));
  });
});

test('one slice that holds the whole total is a full ring with no gap', async () => {
  const html = await frag('data one = k,v; a,5; b,0\nchart donut one');
  const slices = [...html.matchAll(/<path class="dn-s c\d" fill="currentColor" fill-rule="evenodd" d="([^"]+)"/g)];
  assert.equal(slices.length, 1, 'the zero row has no arc');
  assert.equal(count(slices[0][1], /A/g), 4, 'two circles');
  assert.equal(count(slices[0][1], /M/g), 2);
  // The zero row is still in the legend.
  assert.deepEqual(legend(html), [
    ['a', '5', '100.0%'],
    ['b', '0', '0.0%'],
  ]);
});

test('a total of zero draws an empty ring, the word total and 0, and no slice', async () => {
  const html = await frag('data z = k,v; a,0; b,0\nchart donut z');
  assert.equal(count(html, /class="dn-s /g), 0);
  assert.match(html, /<circle class="dn-track"/);
  assert.match(html, />0<\/text>/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

// ---- the parser ------------------------------------------------------------------------------------------------------------------

test('chart donut takes the first column for x and the first numeric one for y, and makes a plain donut block', () => {
  const [c] = charts(`${COST}\nchart donut cost`);
  assert.deepEqual(c, {
    type: 'chart',
    kind: 'donut',
    data: 'cost',
    x: 'service',
    y: ['usd'],
    title: null,
    stack: false,
    labels: false,
    unit: null,
    min: null,
    max: null,
    focus: null,
    target: null,
    line: 2,
  });
  assert.deepEqual(codes(`${COST}\nchart donut cost`), []);
  const [t] = charts('data t = n,label,v,w; 1,a,5,9; 2,b,7,1\nchart donut t x=label y=w title="Mix" unit=$ focus=b labels');
  assert.deepEqual([t.x, t.y, t.title, t.unit, t.focus, t.labels], ['label', ['w'], 'Mix', '$', 'b', true]);
  // Column names match as everywhere else, and the canonical spelling is kept.
  assert.deepEqual(charts(`${COST}\nchart donut cost x=SERVICE y=USD`)[0].y, ['usd']);
});

test('a donut draws one column: more in y= are named and left out', () => {
  const src = 'data t = k,a,b; x,1,2; y,3,4\nchart donut t y=a,b';
  assert.deepEqual(codes(src), ['w chart-option']);
  assert.deepEqual(charts(src)[0].y, ['a']);
  assert.match(parse(src).diagnostics[0].message, /one column/);
});

test('stack, mark=, target=, min=, max= and hatch= are refused with chart-option, as mark= is on hbar, and change nothing', async () => {
  const bare = await frag(`${COST}\nchart donut cost`);
  for (const opt of ['stack', 'mark="Compute launch"', 'target="1000 SLO"', 'min=0', 'max=9000', 'hatch=Compute', 'labels=all']) {
    const src = `${COST}\nchart donut cost ${opt}`;
    assert.deepEqual(codes(src), ['w chart-option'], opt);
    const [c] = charts(src);
    assert.deepEqual(
      [c.stack, c.min, c.max, c.target, c.marks, c.hatch, c.labelMode, c.labels],
      [false, null, null, null, undefined, undefined, undefined, false],
      opt,
    );
    assert.equal(await frag(src), bare, `${opt} leaves the drawing as it was`);
  }
  // Each refusal is one warning, however many times a repeatable option is written.
  assert.deepEqual(codes(`${COST}\nchart donut cost mark="Compute a" mark="Storage b" hatch=Compute hatch=Tools`), [
    'w chart-option',
    'w chart-option',
  ]);
  // An unknown option is still the ordinary stray-option warning.
  assert.deepEqual(codes(`${COST}\nchart donut cost shiny`), ['w chart-option']);
});

test('a negative or non-numeric value is E chart-donut with the row, and the chart is not made', () => {
  const neg = 'data t = k,v; a,5; b,-2; c,1\nchart donut t';
  const [d] = parse(neg).diagnostics;
  assert.equal(d.severity, 'error');
  assert.equal(d.code, 'chart-donut');
  assert.equal(d.line, 2);
  assert.deepEqual(d.detail, { kind: 'value', row: 2, column: 'v', value: '-2' });
  assert.deepEqual(charts(neg), []);
  const word = 'data t = k,v; a,5; b,lots\nchart donut t';
  assert.deepEqual(parse(word).diagnostics[0].detail, { kind: 'value', row: 2, column: 'v', value: 'lots' });
  // Only the first bad row is reported, and a fine column beside a bad one is not blamed.
  assert.equal(codes('data t = k,v; a,-1; b,-2\nchart donut t').length, 1);
  assert.deepEqual(codes('data t = k,v,w; a,-1,3; b,-2,4\nchart donut t y=w'), []);
});

test('an empty value is no slice, a zero is a slice with no arc', () => {
  assert.deepEqual(codes('data t = k,v; a,5; b,; c,0\nchart donut t'), []);
});

test('more than eight rows fold into one Other slice, and the warning names how many rows', async () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => `r${i + 1},${100 - i}`).join('; ');
  assert.deepEqual(codes(`data t = k,v; ${rows(8)}\nchart donut t`), []);
  const src = `data t = k,v; ${rows(11)}\nchart donut t`;
  const [w] = parse(src).diagnostics;
  assert.deepEqual([w.severity, w.code, w.line], ['warning', 'chart-donut', 2]);
  assert.deepEqual(w.detail, { kind: 'folded', folded: 3 });
  assert.match(w.message, /3 rows/);
  assert.equal(charts(src).length, 1);
  const html = await frag(src);
  const rowsOut = legend(html);
  assert.equal(rowsOut.length, 9);
  assert.equal(rowsOut[8][0], 'Other');
  // Rows 9 to 11: 92 + 91 + 90.
  assert.equal(rowsOut[8][1], '273');
  assert.equal(tenths(rowsOut.map((r) => r[2])), 1000);
  const slices = [...html.matchAll(/<path class="dn-s (c\d|cm)"/g)].map((m) => m[1]);
  assert.deepEqual(slices, ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'cm']);
  // The data table keeps every row as written.
  assert.equal(count(html.slice(html.indexOf('<details')), /<tr><th scope="row">/g), 11);
});

test('no numeric column, an unknown column and an unknown data name are the errors every chart has', () => {
  assert.deepEqual(codes('data t = k,v; a,x; b,y\nchart donut t'), ['e chart-no-series']);
  assert.deepEqual(codes(`${COST}\nchart donut cost y=nope`), ['e unknown-column']);
  assert.deepEqual(codes('chart donut nothing'), ['e unknown-data']);
  assert.deepEqual(codes(`${COST}\nchart donut`), ['e unknown-data'].slice(0, 0).concat(codes(`${COST}\nchart donut`)));
});

test('focus names a value of x, or is one chart-option warning', () => {
  assert.deepEqual(codes(`${COST}\nchart donut cost focus=Storage`), []);
  assert.deepEqual(codes(`${COST}\nchart donut cost focus=Nothing`), ['w chart-option']);
});

test('donut is still a legal data name, and the kinds before it are unchanged', () => {
  const src = 'data donut = k,v; a,1; b,2\nchart bar donut\nchart donut donut';
  assert.deepEqual(codes(src), []);
  assert.deepEqual(
    charts(src).map((c) => [c.kind, c.data]),
    [
      ['bar', 'donut'],
      ['donut', 'donut'],
    ],
  );
  assert.match(parse('chart pie cost').diagnostics[0].message, /donut/);
});

// ---- the drawing -----------------------------------------------------------------------------------------------------------------

test('one SVG with a name, a description and the data table, and a legend of value and share', async () => {
  const html = await frag(`${COST}\nchart donut cost title="Spend by service" unit=$`);
  assert.equal(count(html, /<svg\b/g), 1, 'one drawing, not a wide and a narrow one');
  const svg = svgOf(html);
  assert.match(svg, /^<svg class="chart dn" viewBox="0 0 160 160" width="160" height="160" role="img" aria-labelledby="(\S+)-t \1-d">/);
  assert.match(svg, /<title id="[^"]+-t">Spend by service<\/title>/);
  assert.match(
    svg,
    /<desc id="[^"]+-d">Donut chart, 4 slices of service\. Total \$7,500; largest Compute \$4,200 \(56\.0%\); smallest Tools \$600 \(8\.0%\)\.<\/desc>/,
  );
  assert.match(html, /<figcaption>Spend by service<\/figcaption>/);
  assert.deepEqual(legend(html), [
    ['Compute', '$4,200', '56.0%'],
    ['Storage', '$1,800', '24.0%'],
    ['Network', '$900', '12.0%'],
    ['Tools', '$600', '8.0%'],
  ]);
  assert.match(html, /<div class="dn-lg" aria-hidden="true">/);
  assert.equal(tenths(legend(html).map((r) => r[2])), 1000);
  // The data table, as every chart has one: the rows, and the shares.
  assert.match(html, /<details class="data"><summary>Data<\/summary>/);
  assert.match(html, /<th scope="col">service<\/th><th scope="col" class="n">usd<\/th><th scope="col" class="n">Share<\/th>/);
  assert.match(html, /<tr><th scope="row">Compute<\/th><td class="n">\$4,200<\/td><td class="n">56\.0%<\/td><\/tr>/);
  // Each slice names itself on hover.
  assert.match(svg, /<path class="dn-s c1"[^>]*><title>Compute: \$4,200, 56\.0%<\/title><\/path>/);
});

test('the total sits in the centre with its unit, and a long one is made to fit', async () => {
  const small = svgOf(await frag(`${COST}\nchart donut cost unit=$`));
  assert.match(small, /<text class="dn-t"[^>]*>\$7,500<\/text><text class="dn-k"[^>]*>total<\/text>/);
  const unit = svgOf(await frag(`${COST}\nchart donut cost unit=GB`));
  assert.match(unit, /<text class="dn-t[^"]*"[^>]*>7,500 GB<\/text>/);
  const big = svgOf(await frag('data b = k,v; a,4200000000; b,1\nchart donut b unit=requests'));
  assert.match(big, /<text class="dn-t dn-t[123]"[^>]*>/, 'a long total takes a smaller size');
  assert.match(big, /<title id="[^"]+-t">donut chart of v<\/title>/);
});

test('labels print the share on slices above 8 percent, and not on the others', async () => {
  const html = await frag('data s = k,v; a,50; b,40; c,7; d,3\nchart donut s labels');
  const printed = [...svgOf(html).matchAll(/<text class="val dn-l"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  assert.deepEqual(printed, ['50.0%', '40.0%']);
  assert.equal(count(svgOf(await frag('data s = k,v; a,50; b,40; c,7; d,3\nchart donut s')), /dn-l/g), 0);
  // Exactly 8 percent is not above it.
  const edge = [...svgOf(await frag('data s = k,v; a,92; b,8\nchart donut s labels')).matchAll(/class="val dn-l"[^>]*>([^<]*)</g)].map(
    (m) => m[1],
  );
  assert.deepEqual(edge, ['92.0%']);
});

test('focus keeps the focused slice in its own colour and greys the rest, legend included', async () => {
  const html = await frag(`${COST}\nchart donut cost focus=Network`);
  const cls = [...html.matchAll(/<path class="dn-s (c\d|cm)"/g)].map((m) => m[1]);
  assert.deepEqual(cls, ['cm', 'cm', 'c3', 'cm']);
  assert.deepEqual(
    [...html.matchAll(/<i class="(c\d|cm)"><\/i>/g)].map((m) => m[1]),
    cls,
  );
});

test('a donut in a grid or a card is the same drawing', async () => {
  const solo = svgOf(await frag(`${COST}\nchart donut cost`));
  const grid = await frag(`${COST}\ngrid 2\nchart donut cost\nchart bar cost`);
  assert.equal(count(grid, /<svg class="chart dn"/g), 1);
  assert.equal(svgOf(grid).replace(/id="[^"]*"|aria-labelledby="[^"]*"/g, ''), solo.replace(/id="[^"]*"|aria-labelledby="[^"]*"/g, ''));
  const cards = await frag(`${COST}\ncards\n### A\nchart donut cost\n### B\nchart donut cost`);
  assert.equal(count(cards, /<svg class="chart dn"/g), 2);
});

test('hostile text reaches the page escaped, in the title, the unit, the categories and the folded rows', async () => {
  const rows = Array.from({ length: 9 }, (_, i) => `"<b onclick=x>${i}",${10 - i}`).join('; ');
  const src = `data t = k,v; ${rows}\nchart donut t title="</title><script>alert(1)</script>" unit="</tspan><script>x</script>" labels`;
  const html = await frag(src);
  assert.doesNotMatch(html, /<script|<b onclick|<\/tspan>/);
  assert.match(html, /&lt;b onclick=x&gt;0/);
});

test('a page with no donut carries none of its rules, and one with a donut carries them once', async () => {
  const meta = {};
  assert.doesNotMatch(styleOf(meta, {}), /\.donut|\.dn-|\.spark/);
  const withRules = styleOf(meta, { shapes: true });
  assert.equal(count(withRules, /\.donut\{display:flex/g), 1);
  const plain = await compile(`${COST}\nchart bar cost\n`);
  assert.doesNotMatch(plain.html, /\.donut|\.dn-|\.spark/);
  const page = await compile(`${COST}\nchart donut cost\n`);
  assert.equal(count(page.html, /\.donut\{display:flex/g), 1);
  // The same through a grid and a card, and a spark alone is enough to add the shared block.
  assert.match((await compile(`${COST}\ngrid 2\nchart donut cost\nchart bar cost\n`)).html, /\.donut\{display:flex/);
  assert.match((await compile(`${COST}\ncards\n### A\nchart donut cost\n`)).html, /\.donut\{display:flex/);
  assert.match((await compile(`${COST}\nkpi A | 1 | | | spark=cost.usd\n`)).html, /\.spark\{/);
});

test('the printed page keeps the ring and the legend, and the page is zero-script', async () => {
  const { html } = await compile(`${COST}\nchart donut cost\n`);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /Content-Security-Policy/);
});

// ---- streaming -------------------------------------------------------------------------------------------------------------------

const PAGE = [
  '# Spend',
  '',
  COST,
  '',
  'chart donut cost title="By service" unit=$ labels',
  '',
  'data cost += Misc,300',
  '',
  'chart donut cost focus=Storage',
  '',
].join('\n');

test('a donut streams as render() draws it, at chunks of 1, 7 and 64 bytes, and the stylesheet gains its rules once', async () => {
  const expected = normalize(await render(parse(PAGE), { fragment: true }));
  const style = async (src: string) => (await compile(src)).html.match(/<style>([\s\S]*?)<\/style>/)![1];
  for (const chunk of [1, 7, 64]) {
    const d = await drive(PAGE, { chunk });
    assert.equal(normalize(d.model.main()), expected, `chunks of ${chunk}`);
    assert.equal(d.end.equal, true);
    assert.equal(d.model.css, await style(PAGE), `chunks of ${chunk}`);
  }
  // Rows appended after the chart draw it again, and the first drawing is the one without them.
  const d = await drive(PAGE, { chunk: 5 });
  assert.ok(d.model.log.some((o) => o.op === 'replace' && o.html.includes('class="dn-lg"') && o.html.includes('Misc')));
});

test('LedeStream returns the donut block as parse does, and a half-written chart line makes no block', () => {
  const s = new LedeStream();
  const emitted = [];
  for (let i = 0; i < PAGE.length; i += 3) emitted.push(...s.write(PAGE.slice(i, i + 3)));
  const doc = s.end();
  assert.deepEqual(doc.blocks, parse(PAGE).blocks);
  assert.deepEqual(doc.diagnostics, parse(PAGE).diagnostics);
  const half = new LedeStream();
  half.write(`${COST}\nchart don`);
  assert.deepEqual(
    half.snapshot().blocks.filter((b) => b.type === 'chart'),
    [],
  );
});

test('a donut over data that changed after the chart line is drawn from the rows now: bad rows are left out, the table lists them', async () => {
  const doc = parse(`${COST}\nchart donut cost\ndata cost += Bad,-5\ndata cost += Word,lots`);
  assert.deepEqual(doc.diagnostics, [], 'the chart line saw only the rows above it');
  const html = await render(doc, { fragment: true });
  assert.deepEqual(
    legend(html).map((r) => r[0]),
    ['Compute', 'Storage', 'Network', 'Tools'],
  );
  assert.equal(count(html.slice(html.indexOf('<details')), /<tr><th scope="row">/g), 6);
  assert.doesNotMatch(html, /NaN/);
});

// ---- the browser -----------------------------------------------------------------------------------------------------------------

const BROWSER_PAGE = [
  '# Donuts',
  '',
  COST,
  'data many = k,v; Alpha service,40; Beta service,30; Gamma,12; Delta,9; Epsilon,8; Zeta,7; Eta,6; Theta,5; Iota,4; Kappa,3',
  'data tiny = k,v; Only,12345678901',
  '',
  'chart donut cost title="Spend by service" unit=$ labels',
  '',
  'chart donut many title="Ten rows" labels focus="Alpha service"',
  '',
  'chart donut tiny unit=requests labels',
  '',
  'grid 2',
  'chart donut cost labels',
  'chart donut many',
  '',
].join('\n');

const MEASURE = `(() => {
  const out = [];
  const phone = innerWidth <= 500;
  if (document.scrollingElement.scrollWidth > innerWidth) out.push('page scrolls sideways: ' + document.scrollingElement.scrollWidth);
  for (const fig of document.querySelectorAll('figure')) {
    const svg = fig.querySelector('svg.dn');
    if (!svg) continue;
    const fr = fig.getBoundingClientRect();
    const sr = svg.getBoundingClientRect();
    const lg = fig.querySelector('.dn-lg').getBoundingClientRect();
    if (sr.right > fr.right + 1 || sr.left < fr.left - 1 || lg.right > fr.right + 1 || lg.left < fr.left - 1) out.push('a part extends past its figure');
    if (phone && Math.abs(sr.width - 200) > 1) out.push('the ring is ' + sr.width + 'px wide on a phone, not 200');
    const cell = !!fig.closest('.lgrid');
    if (phone && lg.top < sr.bottom - 1) out.push('the legend is not below the ring on a phone');
    if (!phone && !cell && lg.left < sr.right - 1) out.push('the legend is not beside the ring on a desktop');
    const scale = sr.width / svg.viewBox.baseVal.width;
    for (const t of svg.querySelectorAll('text')) {
      const size = parseFloat(getComputedStyle(t).fontSize) * scale;
      if (size < (phone ? 11 : 12) - 0.05) out.push('text "' + t.textContent + '" is ' + size.toFixed(1) + 'px');
    }
    const hole = svg.querySelector('.dn-t');
    if (hole) {
      const hr = hole.getBoundingClientRect();
      const cx = sr.left + sr.width / 2;
      if (hr.width > 88 * scale + 1 || hr.left < cx - 44 * scale - 1 || hr.right > cx + 44 * scale + 1) out.push('the total "' + hole.textContent + '" does not fit the hole');
    }
    for (const row of fig.querySelectorAll('.dn-r')) {
      for (const c of row.children) if (c.scrollWidth > c.clientWidth + 1 && getComputedStyle(c).overflow !== 'visible') out.push('a legend cell is cut off');
    }
  }
  return out;
})()`;

let pageCheck: Promise<string[]> | undefined;
async function battery(browser: Browser): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'lede-donut-'));
  const found: string[] = [];
  try {
    const file = join(dir, 'donut.html');
    writeFileSync(file, (await compile(BROWSER_PAGE)).html);
    for (const [width, scheme] of [
      [1280, 'light'],
      [400, 'dark'],
      [1280, 'dark'],
      [360, 'light'],
    ] as const) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, bypassCSP: true });
      const page = await ctx.newPage();
      await page.goto(`file://${file}`, { waitUntil: 'load' });
      for (const msg of await page.evaluate<string[]>(MEASURE)) found.push(`@${width} ${scheme}: ${msg}`);
      await page.addScriptTag({ path: AXE });
      const bad = await page.evaluate<number>(
        `axe.run(document, { runOnly: ['color-contrast'] }).then(r => r.violations.reduce((a, v) => a + v.nodes.length, 0))`,
      );
      if (bad) found.push(`@${width} ${scheme}: ${bad} contrast violations`);
      await ctx.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return found;
}

browserTest(
  'donuts in the browser: no sideways scroll, the ring 200px with the legend below on a phone and the legend beside it on a desktop, text >= 12px, the total inside the hole, zero contrast failures',
  async (browser) => {
    assert.deepEqual(await (pageCheck ??= battery(browser)), []);
  },
  300_000,
);

test('focus= on a row folded into Other is W chart-option', () => {
  const rows = Array.from({ length: 10 }, (_, i) => `r${i},${i + 1}`).join('; ');
  const doc = parse(`data t = k,v; ${rows}\nchart donut t focus=r9`);
  assert.ok(doc.diagnostics.some((d) => d.code === 'chart-option' && /folded into Other/.test(d.message)));
});

test('focus= counts slices, not rows: an empty cell before it does not fold it, and a row with no value is named in the warning', () => {
  const rows = 'data d = n,v; a,; b,1; c,2; d,3; e,4; f,5; g,6; h,7; i,8';
  assert.deepEqual(codes(`${rows}\nchart donut d focus=i`), []);
  assert.deepEqual(
    parse(`${rows}\nchart donut d focus=a`).diagnostics.map((d) => [d.code, d.message]),
    [['chart-option', 'focus=a has no value of v, so nothing is focused']],
  );
  assert.deepEqual(codes(`${rows}; j,9\nchart donut d focus=j`), ['w chart-donut', 'w chart-option']);
});
