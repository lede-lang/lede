// `kpi ... | spark=DATA.col` (RFC lede-lang/lede#33, D89; internal spec lede-gap-closure, lede-lang/meta): the field's place in the line,
// its diagnostics, the 64 by 20 polyline with its last point marked, streaming, and a browser pass over the tile layout (skipped
// without Chromium, failing when CI or LEDE_REQUIRE_CHROME is set).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LedeStream, parse, type KpiBlock, type LedeDocument } from '@lede-lang/core';
import { drive, normalize } from '../../../bench/src/incremental-model.ts';
import { compile, render } from '../src/index.ts';
import { AXE, browserTest, type Browser } from './chrome.ts';

const LAT = 'data lat = day,p99,errors; Mon,140,3; Tue,152,2; Wed,149,4; Thu,171,1; Fri,180,2';
const kpis = (src: string): KpiBlock['items'] => (parse(src).blocks.find((b) => b.type === 'kpis') as KpiBlock).items;
const diags = (src: string) => parse(src).diagnostics.map((d) => `${d.severity[0]} ${d.code}`);
const frag = (src: string) => render(parse(src), { fragment: true });
const sparkOf = (html: string) => /<svg class="spark"[\s\S]*?<\/svg>/.exec(html)?.[0] ?? '';
const points = (svg: string) =>
  /<polyline [^>]*points="([^"]+)"/
    .exec(svg)![1]
    .split(' ')
    .map((p) => p.split(',').map(Number) as [number, number]);

// ---- the parser ------------------------------------------------------------------------------------------------------------------

test('spark=DATA.col is a field of its own: the fifth, or in place of the note, and never counted among the four', () => {
  const [a] = kpis(`${LAT}\nkpi Latency | 180 ms | -12 | good | spark=lat.p99`);
  assert.deepEqual([a.value, a.delta, a.tone, a.note, a.spark], ['180 ms', '-12', 'good', '', { data: 'lat', column: 'p99' }]);
  assert.deepEqual(diags(`${LAT}\nkpi Latency | 180 ms | -12 | good | spark=lat.p99`), []);
  const [b] = kpis(`${LAT}\nkpi Latency | 180 ms | -12 | spark=lat.p99`);
  assert.deepEqual([b.delta, b.tone, b.note, b.spark], ['-12', null, '', { data: 'lat', column: 'p99' }]);
  const [c] = kpis(`${LAT}\nkpi Latency | 180 ms | | | spark=lat.p99`);
  assert.deepEqual([c.delta, c.tone, c.note, c.spark?.column], ['', null, '', 'p99']);
  // A note and a spark: the note is the fourth field, the spark the fifth.
  const [d] = kpis(`${LAT}\nkpi Latency | 180 ms | -12 | down from Monday | spark=lat.p99`);
  assert.deepEqual([d.note, d.spark?.column], ['down from Monday', 'p99']);
  // Five fields besides the spark is still too many.
  assert.deepEqual(diags(`${LAT}\nkpi A | 1 | 2 | good | note | spark=lat.p99`), ['w kpi-syntax']);
  // `bar` and `spark=` together, in either order, are both read.
  for (const tail of ['bar | spark=lat.p99', 'spark=lat.p99 | bar']) {
    const [e] = kpis(`${LAT}\nkpi Done | 58% | +3 | good | ${tail}`);
    assert.deepEqual([e.bar, e.spark?.column, e.tone], [true, 'p99', 'good'], tail);
  }
});

test('a tile that has no spark= has no spark key, and its line is read as it always was', () => {
  const [k] = kpis('kpi A | 1 | +1 | good');
  assert.equal('spark' in k, false);
  assert.deepEqual(diags('kpi A | 1 | +1 | good | note | extra'), ['w kpi-syntax']);
  // A note that merely mentions the word is a note.
  assert.equal(kpis('kpi A | 1 | +1 | the spark= field is new')[0].note, 'the spark= field is new');
});

test('=data.col for the value and spark= may name the same column', () => {
  const [k] = kpis(`${LAT}\nkpi Latency | =lat.p99 | | | spark=lat.p99`);
  assert.deepEqual([k.ref, k.spark], ['lat.p99', { data: 'lat', column: 'p99' }]);
  assert.deepEqual(diags(`${LAT}\nkpi Latency | =lat.p99 | | | spark=lat.p99`), []);
});

test('the column is matched as everywhere else and kept in its declared spelling', () => {
  assert.deepEqual(kpis(`${LAT}\nkpi A | 1 | | | spark=lat.P99`)[0].spark, { data: 'lat', column: 'p99' });
  assert.deepEqual(kpis('data t = a,Open bugs; 1,5; 2,6; 3,4\nkpi A | 1 | | | spark=t.open  bugs')[0].spark, {
    data: 't',
    column: 'Open bugs',
  });
});

test('unknown data, an unknown or non-numeric column, one point and a malformed field are W kpi-spark, and the tile has no spark', () => {
  const cases: [string, Record<string, string>][] = [
    [`${LAT}\nkpi A | 1 | | | spark=nope.p99`, { data: 'nope', column: 'p99' }],
    [`${LAT}\nkpi A | 1 | | | spark=lat.zzz`, { data: 'lat', column: 'zzz' }],
    [`${LAT}\nkpi A | 1 | | | spark=lat.day`, { data: 'lat', column: 'day' }],
    ['data one = a,b; x,5\nkpi A | 1 | | | spark=one.b', { data: 'one', column: 'b' }],
    [`${LAT}\nkpi A | 1 | | | spark=lat`, { data: '', column: 'lat' }],
    [`${LAT}\nkpi A | 1 | | | spark=`, { data: '', column: '' }],
  ];
  for (const [src, detail] of cases) {
    const doc = parse(src);
    const w = doc.diagnostics.filter((d) => d.code === 'kpi-spark');
    assert.equal(w.length, 1, src);
    assert.equal(w[0].severity, 'warning', src);
    assert.deepEqual(w[0].detail, detail, src);
    assert.equal(w[0].line, src.split('\n').length, src);
    assert.equal(doc.diagnostics.length, 1, `${src}: nothing else is reported`);
    const [k] = kpis(src);
    assert.equal('spark' in k, false, src);
    assert.equal(k.label, 'A', 'the tile is still drawn');
  }
  // A second spark= on one line is not drawn, and says so.
  const two = parse(`${LAT}\nkpi A | 1 | | | spark=lat.p99 | spark=lat.errors`);
  assert.deepEqual(
    two.diagnostics.map((d) => d.code),
    ['kpi-spark'],
  );
  assert.equal((two.blocks.find((b) => b.type === 'kpis') as KpiBlock).items[0].spark?.column, 'p99');
});

test('non-numeric rows are skipped, so a column of numbers with gaps still draws', () => {
  assert.deepEqual(diags('data t = a,b; x,1; y,; z,n/a; w,4\nkpi A | 1 | | | spark=t.b'), []);
});

test('--fix has nothing to repair in a kpi-spark warning, and leaves the line alone', async () => {
  const { fix } = await import('@lede-lang/core');
  const src = `${LAT}\nkpi A | 1 | | | spark=nope.p99\n`;
  const r = fix(src);
  assert.equal(r.src, src);
  assert.deepEqual(r.applied, []);
  assert.deepEqual(
    r.remaining.map((d) => d.code),
    ['kpi-spark'],
  );
});

// ---- the drawing -----------------------------------------------------------------------------------------------------------------

test('the sparkline is a 64 by 20 polyline of the column, scaled to its range, with a dot on the last point', async () => {
  const html = await frag(`${LAT}\nkpi Latency | 180 ms | -12 | good | spark=lat.p99\nkpi Plain | 1`);
  const svg = sparkOf(html);
  assert.match(
    svg,
    /^<svg class="spark" viewBox="0 0 64 20" width="64" height="20" role="img" aria-label="trend of p99, 5 points, 140 to 180">/,
  );
  assert.match(svg, /<title>trend of p99, 5 points, 140 to 180<\/title>/);
  const pts = points(svg);
  assert.equal(pts.length, 5);
  // x spreads the points evenly across the drawing, with 2 units of room at each end, and y runs from 18 (lowest) to 2 (highest).
  assert.deepEqual(
    pts.map((p) => p[0]),
    [2, 17, 32, 47, 62],
  );
  assert.equal(pts[0][1], 18);
  assert.equal(pts[4][1], 2);
  assert.ok(pts[1][1] < 18 && pts[1][1] > pts[3][1]);
  for (const [x, y] of pts) assert.ok(x >= 0 && x <= 64 && y >= 0 && y <= 20);
  // The last point is marked, at the polyline's end.
  const dot = /<circle class="sp-d" cx="([\d.]+)" cy="([\d.]+)" r="2"\/>/.exec(svg)!;
  assert.deepEqual([+dot[1], +dot[2]], pts[4]);
  assert.match(svg, /<polyline class="sp-l"/);
  // The sparkline follows the value on the value's line, in the tile.
  assert.match(
    html,
    /<div class="kpi"><span class="kl">Latency<\/span><span class="kr"><span class="kvw" style="--kvn:6"><span class="kv">180 ms<\/span><\/span><svg class="spark"/,
  );
  assert.match(html, /<\/svg><\/span><span class="kd good">/);
});

test('a flat series is drawn along the middle, and every number the drawing holds is finite', async () => {
  const svg = sparkOf(await frag('data f = a,b; x,7; y,7; z,7\nkpi A | 7 | | | spark=f.b'));
  assert.deepEqual(
    points(svg).map((p) => p[1]),
    [10, 10, 10],
  );
  assert.doesNotMatch(svg, /NaN|Infinity/);
  const neg = sparkOf(await frag('data n = a,b; x,-5; y,-1; z,-3\nkpi A | 7 | | | spark=n.b'));
  assert.deepEqual(
    points(neg).map((p) => p[1]),
    [18, 2, 10],
  );
});

test('non-numeric rows leave the line, and the title counts the points that were drawn', async () => {
  const svg = sparkOf(await frag('data t = a,b; x,1; y,; z,n/a; w,4; v,2\nkpi A | 1 | | | spark=t.b'));
  assert.equal(points(svg).length, 3);
  assert.match(svg, /trend of b, 3 points, 1 to 2/);
});

test('at most the last 64 values are drawn', async () => {
  const rows = Array.from({ length: 200 }, (_, i) => `r${i},${i}`).join('; ');
  const svg = sparkOf(await frag(`data big = k,v; ${rows}\nkpi A | 1 | | | spark=big.v`));
  assert.equal(points(svg).length, 64);
  assert.match(svg, /trend of v, 64 points, 136 to 199/);
});

test('a single tile at the top of the page is the hero, with the sparkline under its value, and a tile in a card is an ordinary one', async () => {
  const hero = await frag(`${LAT}\nkpi Latency | 180 ms | | | spark=lat.p99`);
  assert.match(hero, /<div class="kpi hero">[\s\S]*<span class="kr">[\s\S]*<svg class="spark"/);
  const card = await frag(`${LAT}\ncards\n### One\nkpi Latency | 180 ms | | | spark=lat.p99\n### Two\nPlain.`);
  assert.match(card, /<div class="kpi"><span class="kl">Latency/);
  assert.equal((card.match(/<svg class="spark"/g) ?? []).length, 1);
});

test('every tile of a row gets its own sparkline, and a tile without one is as it was', async () => {
  const html = await frag(`${LAT}\nkpi A | 1 | | | spark=lat.p99\nkpi B | 2 | | | spark=lat.errors\nkpi C | 3 | +1`);
  assert.equal((html.match(/<svg class="spark"/g) ?? []).length, 2);
  assert.match(html, /<div class="kpi"><span class="kl">C<\/span><span class="kv">3<\/span><span class="kd">/);
  assert.match(html, /trend of errors, 5 points, 3 to 2/);
});

test('the value box of a spark tile always carries its length, so CSS can make room for the drawing', async () => {
  const html = await frag(`${LAT}\nkpi A | 1 | | | spark=lat.p99\nkpi B | 1,234,567 | | | spark=lat.p99`);
  assert.match(html, /<span class="kvw" style="--kvn:1"><span class="kv">1<\/span><\/span>/);
  assert.match(html, /<span class="kvw" style="--kvn:9"><span class="kv">1,234,567<\/span><\/span>/);
});

test('data redefined below the tile leaves it without a sparkline, and nothing breaks', async () => {
  const doc = parse(`${LAT}\nkpi A | 1 | | | spark=lat.p99`);
  const redefined: LedeDocument = { ...doc, data: { lat: { name: 'lat', columns: ['day'], rows: [['Mon']], line: 1 } } };
  const html = await render(redefined, { fragment: true });
  assert.doesNotMatch(html, /spark/);
  assert.match(html, /<span class="kl">A<\/span>/);
});

test('hostile text in the column name reaches the title and the label escaped', async () => {
  const src = 'data s = x,"</title><script>alert(1)</script>"; a,1; b,3; c,2\nkpi A | 5 | | | spark=s.</title><script>alert(1)</script>';
  const html = await frag(src);
  assert.doesNotMatch(html, /<script/);
  assert.match(sparkOf(html), /trend of &lt;\/title&gt;&lt;script&gt;/);
});

test('a page with a sparkline carries its rules once, and one without carries none', async () => {
  const withSpark = (await compile(`${LAT}\nkpi A | 1 | | | spark=lat.p99\n`)).html;
  assert.equal((withSpark.match(/\.spark\{/g) ?? []).length, 1);
  assert.doesNotMatch((await compile('kpi A | 1\n')).html, /\.spark\{/);
});

// ---- streaming -------------------------------------------------------------------------------------------------------------------

const PAGE = [
  '# Ops',
  '',
  LAT,
  '',
  'kpi Latency | =lat.p99 | | | spark=lat.p99',
  'kpi Errors | =lat.errors | | bad | spark=lat.errors',
  '',
  'data lat += Sat,190,5',
  '',
  '## Later',
  '',
  'kpi Late | 5 | | | spark=lat.p99',
  '',
].join('\n');

test('a tile streams as render() draws it, at chunks of 1, 7 and 64 bytes, and is drawn again when its data grows', async () => {
  const expected = normalize(await render(parse(PAGE), { fragment: true }));
  assert.match(expected, /trend of p99, 6 points, 140 to 190/);
  const style = (await compile(PAGE)).html.match(/<style>([\s\S]*?)<\/style>/)![1];
  for (const chunk of [1, 7, 64]) {
    const d = await drive(PAGE, { chunk });
    assert.equal(normalize(d.model.main()), expected, `chunks of ${chunk}`);
    assert.equal(d.end.equal, true);
    assert.equal(d.model.css, style, `chunks of ${chunk}`);
  }
  const d = await drive(PAGE, { chunk: 5 });
  assert.ok(
    d.model.log.some((o) => o.op === 'replace' && o.html.includes('trend of p99, 6 points')),
    'the tile is drawn again with the new row',
  );
  // A tile whose data is declared after it is drawn again once the rows arrive.
  const late = ['# T', '', 'kpi A | 1 | | | spark=lat.p99', '', LAT, '', 'Done.', ''].join('\n');
  assert.equal(parse(late).diagnostics.length, 1, 'the line saw no data, so it is W kpi-spark');
});

test('LedeStream returns the kpi block as parse does, and a half-written spark field makes no spark', () => {
  const s = new LedeStream();
  for (let i = 0; i < PAGE.length; i += 3) s.write(PAGE.slice(i, i + 3));
  const doc = s.end();
  assert.deepEqual(doc.blocks, parse(PAGE).blocks);
  assert.deepEqual(doc.diagnostics, parse(PAGE).diagnostics);
  const half = new LedeStream();
  half.write(`${LAT}\nkpi A | 1 | | | spark=la`);
  assert.deepEqual(
    half.snapshot().blocks.filter((b) => b.type === 'kpis'),
    [],
    'an open line is not a block yet',
  );
});

// ---- the browser -----------------------------------------------------------------------------------------------------------------

const BROWSER_PAGE = [
  '# Tiles',
  '',
  LAT,
  '',
  'kpi Latency | =lat.p99 | -12 | good | spark=lat.p99',
  'kpi Errors | 12 | +2 | bad | spark=lat.errors',
  'kpi Throughput | 1,234,567,890 | | | spark=lat.p99',
  'kpi Region | us-west-2 and friends | | | spark=lat.p99',
  '',
  '## One tile',
  '',
  'kpi Hero latency | 180 ms | -12 | good | spark=lat.p99',
  '',
].join('\n');

const MEASURE = `(() => {
  const out = [];
  if (document.scrollingElement.scrollWidth > innerWidth) out.push('page scrolls sideways: ' + document.scrollingElement.scrollWidth);
  for (const tile of document.querySelectorAll('.kpi')) {
    const sp = tile.querySelector('svg.spark');
    if (!sp) continue;
    const tr = tile.getBoundingClientRect();
    const sr = sp.getBoundingClientRect();
    const v = tile.querySelector('.kv');
    const vr = v.getBoundingClientRect();
    const name = tile.querySelector('.kl').textContent;
    if (Math.abs(sr.width - 64) > 0.5 || Math.abs(sr.height - 20) > 0.5) out.push(name + ': the sparkline is ' + sr.width + ' by ' + sr.height);
    if (sr.right > tr.right + 1 || sr.left < tr.left - 1) out.push(name + ': the sparkline leaves its tile');
    if (v.scrollWidth > v.clientWidth + 1) out.push(name + ': the value is cut off');
    const hero = tile.classList.contains('hero');
    const short = v.textContent.length <= 6;
    const beside = sr.top < vr.bottom - 1;
    if (!hero && short && !(beside && Math.abs((sr.top + sr.bottom) / 2 - (vr.top + vr.bottom) / 2) < vr.height)) out.push(name + ': the sparkline is not on the value line');
    if (!hero && beside && vr.right > sr.left + 1) out.push(name + ': the value runs under the sparkline');
    if (!hero && parseFloat(getComputedStyle(v).fontSize) < 13) out.push(name + ': the value is ' + getComputedStyle(v).fontSize);
    if (hero && sr.top < vr.bottom - 1) out.push(name + ': the hero sparkline is not under its value');
  }
  return out;
})()`;

let pageCheck: Promise<string[]> | undefined;
async function battery(browser: Browser): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'lede-spark-'));
  const found: string[] = [];
  try {
    const file = join(dir, 'spark.html');
    writeFileSync(file, (await compile(BROWSER_PAGE)).html);
    for (const [width, scheme] of [
      [1280, 'light'],
      [400, 'dark'],
      [360, 'light'],
      [1280, 'dark'],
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
  'kpi sparklines in the browser: 64 by 20, on the value line, inside the tile at 360px, the value never under it, zero contrast failures',
  async (browser) => {
    assert.deepEqual(await (pageCheck ??= battery(browser)), []);
  },
  300_000,
);
