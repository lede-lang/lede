// D95: a pinned axis cuts what runs past it, a target is always on the chart, and a small number is never printed as zero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '@lede-lang/core';
import { render } from '../src/index.ts';
import { scaleFormat } from '../src/chart.ts';
import { fmtNum, textWidth } from '../src/util.ts';

/** The desktop drawing in the 46rem column, 640 units wide. */
const wide = async (src: string): Promise<string> => {
  const html = await render(parse(`@width narrow\n${src}`), { fragment: true });
  return /<div class="chart-wide">(<svg[\s\S]*?<\/svg>)/.exec(html)?.[1] ?? '';
};
const nums = (svg: string, re: RegExp): number[] => [...svg.matchAll(re)].map((m) => Number(m[1]));
const labels = (svg: string, cls: string): string[] =>
  [...svg.matchAll(new RegExp(`<text class="${cls}"[^>]*>([^<]*)</text>`, 'g'))].map((m) => m[1]);

test('a line or area that runs past min= or max= is clipped to the plot, and no gridline is drawn past a pinned end', async () => {
  for (const kind of ['line', 'area'])
    for (const pin of ['max=47', 'min=50', 'min=20 max=47']) {
      const svg = await wide(`data d = n,v; a,10; b,300; c,30\nchart ${kind} d ${pin} labels\n`);
      const clip = /<clipPath id="([^"]+)"><rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"\/><\/clipPath>/.exec(svg);
      assert.ok(clip, `${kind} ${pin} is clipped`);
      const group = svg.indexOf(`<g clip-path="url(#${clip[1]})">`);
      assert.ok(group >= 0 && group < svg.indexOf('<polyline') && svg.indexOf('</g>', group) > svg.lastIndexOf('<circle'));
      const [top, bottom] = [Number(clip[2]) + 5, Number(clip[2]) + Number(clip[3]) - 5];
      const inside = (y: number) => y >= top - 0.1 && y <= bottom + 0.1;
      assert.ok(nums(svg, /<line class="grid[^>]*y1="([-\d.]+)"/g).every(inside), `${kind} ${pin}: gridlines in the plot`);
      assert.ok(
        nums(svg, /<text class="val"[^>]*y="([-\d.]+)"/g).every((y) => inside(y - 4)),
        `${kind} ${pin}: labels in the plot`,
      );
    }
});

test('the values of lines past a pinned end are printed apart, not on each other', async () => {
  for (const labelled of ['labels', 'labels=end', 'labels=all']) {
    const html = await render(parse(`data d = n,a,b,c; x,10,20,30; y,60,75,90\nchart line d max=50 ${labelled}\n`), { fragment: true });
    for (const svg of html.split('<svg').slice(1)) {
      const ys = [...svg.matchAll(/<text class="val" x="[\d.]+" y="([\d.]+)"[^>]*>(?:60|75|90)</g)]
        .map((m) => Number(m[1]))
        .toSorted((a, b) => a - b);
      ys.slice(1).forEach((y, i) => assert.ok(y - ys[i] >= 12, `${labelled}: ${ys.join(' ')}`));
    }
  }
});

test('a stack whose parts cancel out totals 0', async () => {
  const src = 'data d = n,a,b,c; x,0.1,0.2,-0.3; y,1,2,-1\n';
  for (const chart of ['bar d stack labels', 'hbar d stack labels']) {
    const html = await render(parse(`${src}chart ${chart}\n`), { fragment: true });
    assert.doesNotMatch(html, /e-\d/, chart);
  }
});

test('a range chart draws no bar, dot or threshold that lies wholly past a pinned end, and its table still lists the row', async () => {
  const src = 'data d = m,a,b,p; x,10,20,15; y,60,90,80; z,40,70,65\nchart range d from=a to=b at=p max=50 bands=30,70\n';
  const svg = await wide(src);
  assert.equal([...svg.matchAll(/<rect class="rg-bar/g)].length, 2, 'x, and z cut at the end');
  assert.equal([...svg.matchAll(/<circle class="rg-at"/g)].length, 1);
  assert.deepEqual(labels(svg, 'rg-band-l'), ['30']);
  assert.match(await render(parse(src), { fragment: true }), /<th scope="row">y<\/th><td class="n">60<\/td>/);
});

test('a chart that fits its range is not clipped', async () => {
  for (const opts of ['', 'max=400', 'min=0 max=300'])
    assert.doesNotMatch(await wide(`data d = n,v; a,10; b,300\nchart line d ${opts}\n`), /clip/);
});

test('a target past a pinned end moves the end out to it, on every kind with a target', async () => {
  for (const [kind, axis, size] of [
    ['line', 'y', 280],
    ['bar', 'y', 280],
    ['hbar', 'x', 640],
  ] as const) {
    const svg = await wide(`data d = n,v; a,10; b,30\nchart ${kind} d max=50 target="80 goal"\n`);
    const [at] = nums(svg, new RegExp(`<line class="target"[^>]*${axis}1="([-\\d.]+)"`, 'g'));
    assert.ok(at > 0 && at < size, `${kind}: the target is at ${at}`);
  }
  const range = await wide('data d = n,a,b; x,10,20; y,15,30\nchart range d from=a to=b max=25 target="80 goal"\n');
  assert.deepEqual(labels(range, 'target-l'), ['goal']);
  assert.ok(labels(range, 'tick').includes('80'), 'the axis reaches the target');
});

test('a stack total past a pinned end stays inside the drawing', async () => {
  const bar = await wide('data d = n,a,b; x,40,50; y,5,6\nchart bar d stack labels max=50\n');
  assert.ok(nums(bar, /<text class="val"[^>]*y="([-\d.]+)"/g).every((y) => y > 0));
  const hbar = await wide('data d = n,a,b; x,40,50; y,5,6\nchart hbar d stack labels max=50\n');
  assert.ok(nums(hbar, /<text class="val" x="([-\d.]+)"/g).every((x) => x < 640));
});

test('a value too small for the axis format is written out, and a currency keeps its digits', async () => {
  const svg = await wide('data d = n,v; a,5000000; b,-3000\nchart bar d unit=$ labels=all\n');
  assert.deepEqual(labels(svg, 'val'), ['$5M', '-$3,000']);
  assert.equal(scaleFormat(5e6)(3000), '3,000');
  assert.equal(scaleFormat(5e6)(0), '0');
  assert.equal(fmtNum(0.004), '0.004');
  assert.equal(fmtNum(-0.0012), '-0.0012');
  assert.equal(fmtNum(0), '0');
  assert.equal(fmtNum(0.125), '0.13');
});

test('the ticks of a fine axis are told apart', async () => {
  const fine = labels(await wide('data d = n,v; a,0.001; b,0.004\nchart line d\n'), 'tick').filter((t) => /\d/.test(t));
  assert.deepEqual(fine, ['0', '0.001', '0.002', '0.003', '0.004']);
  assert.equal(scaleFormat(0.2, 0.025)(0.125), '0.125');
  assert.equal(scaleFormat(1, 0.25)(0.125), '0.13');
  const high = labels(await wide('data d = n,v; a,1000.1; b,1000.4\nchart line d\n'), 'tick').filter((t) => t.startsWith('1'));
  assert.equal(new Set(high).size, high.length, high.join(' '));
});

test('the table and description of a chart of small values tell them apart', async () => {
  const html = await render(parse('data d = n,v; a,0.012; b,0.014\nchart hbar d\n'), { fragment: true });
  for (const v of ['0.012', '0.014']) assert.equal(html.split(`>${v}<`).length - 1, 2, `${v} in the list and the table`);
});

test('the names and values at the ends of several lines have room inside the drawing', async () => {
  for (const flag of ['labels', 'labels=end']) {
    const svg = await wide(`data d = n,latency,errors; a,10,12; b,22000,18000\nchart line d ${flag} unit=ms\n`);
    const ends = [...svg.matchAll(/<text class="end" x="([\d.]+)"[^>]*>([^<]*)</g)];
    assert.equal(ends.length, 2);
    for (const [, x, text] of ends) assert.ok(Number(x) + textWidth(text, 12) <= 640, `${flag}: ${text}`);
  }
});
