import type { ChartBlock, DataSet } from '@lede-lang/core';
import { DONUT_SLICES, num } from '@lede-lang/core';
import { esc, fmtNum, inline, maxOf, minOf, plain, textWidth, wrapTo } from './util.ts';

const FONT = 12;
const TARGET_FONT = 12;
const X_LINE = 15; // height of a second line of x labels

export function niceTicks(lo: number, hi: number, n = 5): number[] {
  // A range that is not a range (an end that is not finite, or `hi` below `lo`) still gets an axis: a renderer never writes NaN.
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) return [0, 1];
  // Ticks are rounded to ten decimals, so a span below that would print as one repeated tick.
  if (hi - lo < 1e-9) {
    hi = lo + 1;
    lo = lo === 0 ? 0 : lo - 1;
  }
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? mag * 10;
  const start = Math.floor(lo / step + 1e-9) * step;
  const ticks: number[] = [];
  for (let v = start; v <= hi + step * 1e-6; v += step) ticks.push(+v.toFixed(10));
  if (ticks[ticks.length - 1] < hi - 1e-9) ticks.push(+(ticks[ticks.length - 1] + step).toFixed(10));
  return ticks;
}

/**
 * The axis range after `min=` and `max=`: `lo` to `hi` is the range the data asks for, and an option replaces its end only while the
 * range stays a range. `max=-5` over positive values, `min=100` over smaller ones, or a pair the parser did not refuse (a document
 * built by hand) would leave nothing to draw and divide by zero, so that option is dropped and `min`/`max` say which one held.
 * A `target=` past a pinned end moves that end out to it: the line the writer asked for is always on the chart (D95).
 */
function pinnedRange(c: ChartBlock, lo: number, hi: number): { lo: number; hi: number; min: boolean; max: boolean } {
  const min = c.min !== null && Number.isFinite(c.min) && c.min < hi;
  if (min) lo = Math.min(c.min!, c.target?.value ?? Infinity);
  const max = c.max !== null && Number.isFinite(c.max) && c.max > lo;
  if (max) hi = Math.max(c.max!, c.target?.value ?? -Infinity);
  return { lo, hi, min, max };
}

/** `v` with at most `digits` decimals (2 or more), and thousands grouped; one that rounds to nothing keeps its own digits. */
const decimals = (v: number, digits: number): string =>
  Math.abs(v) >= 1000
    ? v.toLocaleString('en-US', { maximumFractionDigits: digits })
    : `${+v.toFixed(Math.min(Math.max(2, digits), 100)) || fmtNum(v)}`;

/** The sum of `vs`; parts that cancel out give 0, not the 5.6e-17 that floating point leaves. */
function netTotal(vs: number[]): number {
  const sum = vs.reduce((a, v) => a + v, 0);
  return Math.abs(sum) < 1e-12 * maxOf(vs.map(Math.abs), 0) ? 0 : sum;
}

/** How many decimals write `step` exactly (0 to 10). */
function stepDigits(step: number): number {
  let digits = 0;
  while (digits < 10 && Math.abs(step - +step.toFixed(digits)) > step * 1e-6) digits++;
  return digits;
}

/**
 * Number format shared by every label in one chart, picked from the largest magnitude on the axis and, for a fine axis, the step
 * between its ticks: ticks 0.025 apart need three decimals.
 */
export function scaleFormat(maxAbs: number, step = 1): (v: number) => string {
  /** `v` in units of `size`; a value too small to show in them (3,000 on an axis of millions) is written out, not printed as 0M. */
  const compact = (size: number, digits: number, suffix: string) => (v: number) => {
    const n = +(v / size).toFixed(digits);
    return n === 0 ? fmtNum(v) : `${n}${suffix}`;
  };
  if (maxAbs >= 1e9) return compact(1e9, 2, 'B');
  if (maxAbs >= 1e6) return compact(1e6, 2, 'M');
  if (maxAbs >= 1e4) return compact(1e3, 1, 'k');
  return plainFormat(step);
}

/** Numbers written out, with the decimals a step needs and no unit of thousands. */
function plainFormat(step: number): (v: number) => string {
  const digits = stepDigits(step);
  return (v) => decimals(v, digits);
}

/** The format of a chart's description, list and table: as written on the page, with three significant digits for a set all under 0.1. */
function valueFormat(vals: number[]): (v: number) => string {
  const top = maxOf(vals.map(Math.abs), 0);
  return top > 0 && top < 0.1 ? (v) => decimals(v, Math.ceil(-Math.log10(top)) + 2) : fmtNum;
}

let currentFormat: (v: number) => string = fmtNum;

export function withUnit(v: number, unit: string | null): string {
  const s = currentFormat(v);
  if (!unit) return s;
  if (unit === '$' || unit === '€' || unit === '£') return s.startsWith('-') ? `-${unit}${s.slice(1)}` : `${unit}${s}`;
  if (unit === '%') return `${s}%`;
  return `${s} ${unit}`;
}

/**
 * A number axis from `lo` to `hi`: its ticks, their labels and the range drawn, with `currentFormat` set to write its values. A pinned
 * end keeps its value and drops the ticks past it; a free end moves out to its last tick.
 */
function numberAxis(
  lo: number,
  hi: number,
  narrow: boolean,
  pin: { min: boolean; max: boolean },
  unit: string | null,
): { ticks: number[]; tickLabels: string[]; lo: number; hi: number } {
  const all = niceTicks(lo, hi, narrow ? 3 : 5);
  const last = all[all.length - 1];
  const from = pin.min ? lo : all[0];
  const to = pin.max ? hi : last;
  const ticks = all.filter((t) => t >= from - 1e-9 && t <= to + 1e-9);
  const step = all[1] - all[0];
  currentFormat = scaleFormat(Math.max(Math.abs(all[0]), Math.abs(last)), step);
  let tickLabels = ticks.map((t) => withUnit(t, unit));
  // A compact format ("1M") can print several ticks of a narrow range identically: spell them out.
  if (new Set(tickLabels).size < tickLabels.length) {
    currentFormat = plainFormat(step);
    tickLabels = ticks.map((t) => withUnit(t, unit));
  }
  return { ticks, tickLabels, lo: from, hi: to };
}

/** `cls` is the drawn colour class (possibly muted by focus); `base` is the series' own colour class. */
interface Series {
  name: string;
  values: (number | null)[];
  cls: string;
  base: string;
}

/* stream v04-1: semantic series colours */
// Series named as status words take the status-pill tokens (green / amber / red / grey) instead of the categorical
// palette (F.6: good/neutral/bad take green/amber/red, so "neutral" is amber with "at risk" and "in progress");
// "not started" is grey, as its status pill is. Mixed names keep the palette.
const SEMANTIC: [RegExp, string][] = [
  [/^(good|favou?rable|done|on track|pass|passed|up)$/, 's-good'],
  [/^(neutral|at risk|in progress)$/, 's-warn'],
  [/^(bad|unfavou?rable|blocked|failed|fail|down)$/, 's-bad'],
  [/^(not started)$/, 's-none'],
];

export function semanticClass(name: string): string | null {
  const n = plain(name).trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  return SEMANTIC.find(([re]) => re.test(n))?.[1] ?? null;
}
/* end stream v04-1 */

function seriesOf(c: ChartBlock, d: DataSet): { xs: string[]; series: Series[] } {
  const xi = d.columns.indexOf(c.x);
  const xs = d.rows.map((r) => r[xi]);
  const sem = c.y.length > 0 && c.y.every((n) => semanticClass(n) !== null);
  const series = c.y.map((name, j) => {
    const base = sem ? semanticClass(name)! : `c${(j % 8) + 1}`;
    return {
      name,
      values: d.rows.map((r) => num(r[d.columns.indexOf(name)])),
      // focus=series mutes the other series; focus="x value" is handled per bar, so series keep their colors here.
      cls: c.focus && c.y.includes(c.focus) ? (name === c.focus ? (sem ? base : 'c1') : 'cm') : base,
      base,
    };
  });
  return { xs, series };
}

/** The class that dashes a line of a line chart, so its series are told apart without their colours; the first line stays solid. */
const dashOf = (c: ChartBlock, series: Series[], j: number): string =>
  c.kind === 'line' && series.length > 1 && j > 0 ? ` ln${((j - 1) % 3) + 2}` : '';

/** Renders a chart as a figure holding a wide and a narrow SVG (CSS shows one), a legend and a data table. */
export interface ChartOpts {
  /** Content width in px of the figure's SVG when the chart sits in a grid cell; absent outside grids. */
  cellWidth?: number;
  /** Width of the desktop drawing outside a grid cell. The figure scales it to its own width, and its text with it. */
  width?: number;
}

/** The desktop drawing's width in the reading column, and across a dashboard's: close to each figure's own width, so text keeps its size. */
const COLUMN_W = 640;
export const DASH_W = 820;

export function renderChart(c: ChartBlock, d: DataSet, uid: string, opts: ChartOpts = {}): string {
  if (c.kind === 'range') return renderRange(c, d, uid, opts);
  if (c.kind === 'donut') return renderDonut(c, d, uid);
  const { xs, series } = seriesOf(c, d);
  if (xs.length === 0) return `<figure class="viz"><p class="empty">No data in ${esc(d.name)}.</p></figure>`;
  const title = c.title ? `<figcaption>${inline(c.title)}</figcaption>` : '';
  const hatched = hatchSet(c, xs);
  const legend =
    series.length > 1
      ? `<div class="legend" aria-hidden="true">${series.map((s, j) => `<span><i class="${s.cls}${dashOf(c, series, j)}"></i>${esc(s.name)}</span>`).join('')}${hatched.size ? '<span><i class="hatch-k"></i>estimate</span>' : ''}</div>`
      : '';
  const label = plain(c.title ?? `${c.kind} chart of ${c.y.join(', ')}`);
  currentFormat = valueFormat(series.flatMap((x) => x.values).filter((v): v is number => v !== null));
  const marks = resolveMarks(c, xs);
  const desc = describe(c, xs, series, marks) + (hatched.size ? ` Striped (estimate): ${[...hatched].map((i) => xs[i]).join(', ')}.` : '');
  const table = dataTable(c, xs, series, marks);
  const list = barList(c, xs, series);
  if (list) return `<figure class="viz chart-fig">${title}${list}${table}</figure>`;
  const focusX = focusIndex(c, xs);
  const cw = opts.cellWidth && opts.cellWidth > 0 ? Math.round(opts.cellWidth) : 0;
  // In a grid cell the desktop drawing is made at the cell's own width (CSS shows it from 720px up).
  const wide = cw
    ? `<div class="chart-wide chart-cell">${svg(c, xs, series, cw, `${uid}c`, label, desc, marks, focusX)}</div>`
    : `<div class="chart-wide">${svg(c, xs, series, opts.width ?? COLUMN_W, `${uid}w`, label, desc, marks, focusX)}</div>`;
  const narrow = svg(c, xs, series, 360, `${uid}n`, label, desc, marks, focusX);
  currentFormat = fmtNum;
  return `<figure class="viz chart-fig">${title}${legend}${wide}<div class="chart-narrow">${narrow}</div>${table}</figure>`;
}

/** Index of the x value `focus` names, when it names one and no series (series names win). */
function focusIndex(c: ChartBlock, xs: string[]): number {
  if (!c.focus || c.y.includes(c.focus)) return -1;
  return xs.indexOf(c.focus);
}

/** Req 3.6: a single-series hbar of at most 8 categories is HTML rows with no axis. */
function barList(c: ChartBlock, xs: string[], series: Series[]): string | null {
  if (c.kind !== 'hbar' || series.length !== 1 || xs.length > 8) return null;
  // Whatever an axis-less list would misstate keeps the axis chart: negatives, gaps, a target, a pinned range.
  if (c.target || c.min !== null || c.max !== null) return null;
  // v0.4: striped bars and labels=end need the drawn chart (the list always prints every value).
  if (hatchSet(c, xs).size || c.labelMode === 'end') return null;
  const vals = series[0].values;
  if (vals.some((v) => v === null || v < 0)) return null;
  const max = maxOf(vals as number[]);
  const on = focusIndex(c, xs);
  const rows = xs.map((x, i) => {
    const w = max > 0 ? +((vals[i]! / max) * 100).toFixed(1) : 0;
    return `<div class="bl${i === on ? ' on' : ''}"><span class="bl-l">${esc(x)}</span><span class="bl-b" style="--w:${w}%"></span><span class="bl-v">${esc(withUnit(vals[i]!, c.unit))}</span></div>`;
  });
  return `<div class="barlist${on >= 0 ? ' focus' : ''}">${rows.join('')}</div>`;
}

function describe(c: ChartBlock, xs: string[], series: Series[], marks: Mark[]): string {
  const parts = series.map((s) => {
    const pts = s.values.map((v, i) => [v, i] as const).filter(([v]) => v !== null) as [number, number][];
    if (!pts.length) return `${s.name}: no values`;
    const [first, last] = [pts[0], pts[pts.length - 1]];
    const max = pts.reduce((a, b) => (b[0] > a[0] ? b : a));
    const min = pts.reduce((a, b) => (b[0] < a[0] ? b : a));
    return `${s.name} goes from ${withUnit(first[0], c.unit)} (${xs[first[1]]}) to ${withUnit(last[0], c.unit)} (${xs[last[1]]}); highest ${withUnit(max[0], c.unit)} at ${xs[max[1]]}, lowest ${withUnit(min[0], c.unit)} at ${xs[min[1]]}`;
  });
  const kind = { line: 'Line', area: 'Area', bar: 'Bar', hbar: 'Horizontal bar', range: 'Range', donut: 'Donut' }[c.kind];
  const events = marks.length ? ` Events: ${marks.map((m) => (m.label ? `${m.x}, ${m.label}` : m.x)).join('; ')}.` : '';
  return `${kind} chart, ${xs.length} values of ${c.x}. ${parts.join('. ')}.${events}`;
}

function dataTable(c: ChartBlock, xs: string[], series: Series[], marks: Mark[]): string {
  const ev = marks.length > 0;
  const head = `<tr><th scope="col">${esc(c.x)}</th>${series.map((s) => `<th scope="col" class="n">${esc(s.name)}</th>`).join('')}${ev ? '<th scope="col">Event</th>' : ''}</tr>`;
  const body = xs
    .map(
      (x, i) =>
        `<tr><th scope="row">${esc(x)}</th>${series.map((s) => `<td class="n">${s.values[i] === null ? '' : esc(withUnit(s.values[i], c.unit))}</td>`).join('')}${
          ev
            ? `<td>${esc(
                marks
                  .filter((m) => m.i === i)
                  .map((m) => m.label)
                  .filter(Boolean)
                  .join('; '),
              )}</td>`
            : ''
        }</tr>`,
    )
    .join('');
  return dataDetails(head, body);
}

/** Bar with a 4px rounded data end and a square baseline end. */
// oxlint-disable-next-line eslint/consistent-return -- exhaustive over `dir`
function barPath(x: number, y: number, w: number, h: number, dir: 'up' | 'down' | 'right' | 'left', round = true): string {
  const r = round ? Math.min(4, w / 2, h / 2) : 0;
  const f = (n: number) => n.toFixed(1);
  if (h <= 0 || w <= 0) return '';
  switch (dir) {
    case 'up':
      return `M${f(x)},${f(y + h)}V${f(y + r)}Q${f(x)},${f(y)} ${f(x + r)},${f(y)}H${f(x + w - r)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}V${f(y + h)}Z`;
    case 'down':
      return `M${f(x)},${f(y)}V${f(y + h - r)}Q${f(x)},${f(y + h)} ${f(x + r)},${f(y + h)}H${f(x + w - r)}Q${f(x + w)},${f(y + h)} ${f(x + w)},${f(y + h - r)}V${f(y)}Z`;
    case 'right':
      return `M${f(x)},${f(y)}H${f(x + w - r)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}V${f(y + h - r)}Q${f(x + w)},${f(y + h)} ${f(x + w - r)},${f(y + h)}H${f(x)}Z`;
    case 'left':
      return `M${f(x + w)},${f(y)}H${f(x + r)}Q${f(x)},${f(y)} ${f(x)},${f(y + r)}V${f(y + h - r)}Q${f(x)},${f(y + h)} ${f(x + r)},${f(y + h)}H${f(x + w)}Z`;
  }
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
const FS = 1.06; // safety factor on estimated text widths: the real font is rarely narrower than the estimate

function svg(
  c: ChartBlock,
  xs: string[],
  series: Series[],
  W: number,
  uid: string,
  label: string,
  desc: string,
  allMarks: Mark[],
  focusX = -1,
): string {
  const narrow = W < 500;
  /** Class of one bar: focus="x value" keeps the series color on that category and mutes the rest. */
  const barCls = (s: Series, _j: number, i: number): string => (focusX < 0 ? s.cls : i === focusX ? s.base : 'cm');
  const vals = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const stacked = c.stack && c.kind !== 'line';
  let dataLo = vals.length ? minOf(vals) : 0;
  let dataHi = vals.length ? maxOf(vals) : 1;
  if (stacked) {
    const pos = xs.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0));
    const neg = xs.map((_, i) => series.reduce((a, s) => a + Math.min(0, s.values[i] ?? 0), 0));
    dataHi = maxOf(pos, 0);
    dataLo = minOf(neg, 0);
  }
  let lo: number;
  let hi: number;
  // Req 3.3: bars always start at zero; line and area charts too, unless the data span is under 25% of its maximum.
  const sameSign = dataLo > 0 || dataHi < 0;
  const truncate25 =
    (c.kind === 'line' || c.kind === 'area') &&
    !stacked &&
    sameSign &&
    (dataHi - dataLo) / Math.max(Math.abs(dataHi), Math.abs(dataLo)) < 0.25;
  if (truncate25) {
    const pad = (dataHi - dataLo) * 0.1 || Math.abs(dataHi) * 0.05;
    lo = dataLo - pad;
    hi = dataHi + pad;
  } else {
    lo = Math.min(0, dataLo);
    hi = Math.max(0, dataHi);
  }
  if (c.target) {
    lo = Math.min(lo, c.target.value);
    hi = Math.max(hi, c.target.value);
  }
  const pin = pinnedRange(c, lo, hi);
  ({ lo, hi } = pin);
  const axis = numberAxis(lo, hi, narrow, pin, c.unit);
  const { ticks, tickLabels } = axis;
  ({ lo, hi } = axis);
  const valueW = Math.max(...tickLabels.map((t) => textWidth(t, FONT)));
  const out: string[] = [];
  const titleId = `${uid}-t`;
  const descId = `${uid}-d`;
  const hatched = hatchSet(c, xs);
  const hatchId = `${uid}-h`;
  const head = (H: number) =>
    `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="${titleId} ${descId}"><title id="${titleId}">${esc(label)}</title><desc id="${descId}">${esc(desc)}</desc>${hatched.size ? hatchDefs(hatchId) : ''}`;
  /** The striped overlay drawn over a hatched bar (the bar underneath keeps the series colour). */
  const hatchOver = (i: number, d: string): string => (hatched.has(i) && d ? `<path class="hatch" fill="url(#${hatchId})" d="${d}"/>` : '');
  const est = (i: number): string => (hatched.has(i) ? ' (estimate)' : '');
  const mode = c.labelMode;

  if (c.kind === 'hbar') {
    const labelW = Math.min(W * 0.38, maxOf(xs.map((x) => textWidth(x, FONT))) + 8);
    const k = stacked ? 1 : series.length;
    const barH = Math.min(24, Math.max(8, k === 1 ? 24 : 16));
    const rowH = k * barH + (k - 1) * 2 + 12;
    // A target's label sits in its own band above the first row, so it never meets a bar label.
    const T = 8 + (c.target ? 18 : 0);
    const B = 24;
    const L = labelW + 8;
    const showVals = c.labels || xs.length * k <= 24;
    const R = 12 + (showVals ? valueW + 6 : 0);
    const H = T + rowH * xs.length + B;
    const pw = W - L - R;
    const sx = (v: number) => L + ((v - lo) / (hi - lo)) * pw;
    const ruleX = c.target ? sx(c.target.value) : NaN;
    /** Where a value label starts beside the bar end at `x` (`dir` 1: to its right): 6px off, or just past the target rule when the rule would strike it through. */
    const clearOfRule = (x: number, text: string, dir: 1 | -1): number => {
      const w = textWidth(text, FONT) * FS;
      return (ruleX - x) * dir > 0 && (ruleX - x) * dir < 8 + w ? ruleX + 5 * dir : x + 6 * dir;
    };
    out.push(head(H));
    for (let t = 0; t < ticks.length; t++) {
      const x = sx(ticks[t]);
      out.push(`<line class="grid${ticks[t] === 0 ? ' zero' : ''}" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T}" y2="${H - B}"/>`);
      out.push(`<text class="tick" x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(tickLabels[t])}</text>`);
    }
    xs.forEach((x, i) => {
      const y0 = T + rowH * i + 6;
      out.push(
        `<text class="cat" x="${L - 8}" y="${(y0 + (rowH - 12) / 2 + 4).toFixed(1)}" text-anchor="end">${esc(truncate(x, labelW))}</text>`,
      );
      let acc = 0;
      let accN = 0;
      series.forEach((s, j) => {
        const v = s.values[i];
        if (v === null) return;
        let a: number;
        let b: number;
        if (stacked) {
          if (v >= 0) {
            a = acc;
            b = acc + v;
            acc = b;
          } else {
            a = accN + v;
            b = accN;
            accN = a;
          }
        } else {
          a = Math.min(0, v);
          b = Math.max(0, v);
        }
        // Bars grow from the axis baseline, which min=/max= may have moved off zero.
        a = Math.max(a, lo);
        b = Math.min(b, hi);
        if (b <= a) return;
        const yy = stacked ? y0 : y0 + j * (barH + 2);
        const x0 = sx(a);
        const x1 = sx(b);
        const isTop = !stacked || j === lastIdx(series, i, v >= 0);
        const gap = stacked && !isTop ? 2 : 0;
        const d = barPath(x0, yy, Math.max(x1 - x0 - gap, 1), barH, v >= 0 ? 'right' : 'left', isTop);
        out.push(
          `<path class="${barCls(s, j, i)}" fill="currentColor" d="${d}"><title>${esc(`${x} · ${s.name}: ${withUnit(v, c.unit)}${est(i)}`)}</title></path>${hatchOver(i, d)}`,
        );
        if (showVals && !stacked && (mode !== 'end' || i === xs.length - 1)) {
          const lx = v >= 0 ? clearOfRule(x1, withUnit(v, c.unit), 1) : clearOfRule(x0, withUnit(v, c.unit), -1);
          out.push(
            `<text class="val" x="${lx.toFixed(1)}" y="${(yy + barH / 2 + 4).toFixed(1)}" text-anchor="${v >= 0 ? 'start' : 'end'}">${esc(withUnit(v, c.unit))}</text>`,
          );
        }
        // labels=all on a stack: every segment's own value, centred in the segment (the total still follows the stack).
        if (mode === 'all' && stacked) {
          out.push(
            `<text class="val seg-v" x="${((x0 + x1) / 2).toFixed(1)}" y="${(yy + barH / 2 + 4).toFixed(1)}" text-anchor="middle">${esc(withUnit(v, c.unit))}</text>`,
          );
        }
      });
      if (showVals && stacked && (mode !== 'end' || i === xs.length - 1)) {
        const net = netTotal(series.map((s) => s.values[i] ?? 0));
        out.push(
          `<text class="val" x="${clearOfRule(sx(Math.min(Math.max(acc, lo), hi)), withUnit(net, c.unit), 1).toFixed(1)}" y="${(y0 + barH / 2 + 4).toFixed(1)}">${esc(withUnit(net, c.unit))}</text>`,
        );
      }
    });
    if (c.target) {
      const x = sx(c.target.value);
      out.push(`<line class="target" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T - 4}" y2="${H - B}"/>`);
      const text = c.target.label || withUnit(c.target.value, c.unit);
      const tw = textWidth(text, 12, { bold: true }) * FS;
      const atEnd = x + 4 + tw > W; // no room to the right of the line: hang the label to its left
      out.push(
        `<text class="target-l" x="${(atEnd ? Math.min(x - 4, W) : x + 4).toFixed(1)}" y="${T - 8}" text-anchor="${atEnd ? 'end' : 'start'}">${esc(text)}</text>`,
      );
    }
    out.push('</svg>');
    return out.join('');
  }

  const L = valueW + 12;
  const endLabels = c.kind !== 'bar' && series.length > 1 && series.length <= 4 && !narrow;
  const lastOf = (s: Series): number | null => [...s.values].toReversed().find((v) => v !== null) ?? null;
  // `labels` and labels=end print "name value" at the line ends, so the column is measured with the value.
  const endValues = c.labels && mode !== 'all';
  const endLabelW = !endLabels
    ? 0
    : endValues
      ? maxOf(series.map((s) => textWidth(`${s.name} ${lastOf(s) === null ? '' : withUnit(lastOf(s)!, c.unit)}`, FONT) * FS)) + 22
      : maxOf(series.map((s) => textWidth(s.name, FONT))) + 22;
  // labels=end reserves the last-value column even on a stack (each series' own last value); labels=all labels in place.
  // The column holds each series' last value as printed, which can be wider than any tick ("$42.70" beside "$44").
  const lastValW = (): number =>
    maxOf(
      series.map((s) => lastOf(s)).map((v) => (v === null ? 0 : textWidth(withUnit(v, c.unit), FONT) * FS)),
      0,
    );
  const lastVal = c.kind !== 'bar' && (mode === 'end' || (c.labels && !stacked && mode !== 'all')) ? Math.max(valueW, lastValW()) + 10 : 0;
  const R = Math.max(12, endLabelW, lastVal);
  const pw = W - L - R;
  const n = xs.length;
  // Bars: width, value-label rows and the head room they need are settled before the plot is laid out.
  const band = pw / n;
  const XGAP = 10; // least gap between two x labels
  // A bar chart whose category labels would touch wraps them onto two lines, when every label then fits its band,
  // so no category goes unnamed (D79). Charts with event markers keep the one-line rule below.
  const xLines = ((): string[][] | null => {
    if (c.kind !== 'bar' || allMarks.length || band < 2 * FONT) return null;
    const w = (t: string) => textWidth(t, FONT) * FS;
    if (xs.every((x, i) => i === 0 || (w(xs[i - 1]) + w(x)) / 2 + XGAP <= band)) return null;
    const lines = xs.map((x) => wrapTo(x, (band - XGAP) / FS, FONT, {}));
    return lines.every((l) => l.length <= 2 && l.every((t) => w(t) <= band - XGAP)) ? lines : null;
  })();
  const B = 28 + (xLines ? X_LINE : 0);
  const kBars = stacked ? 1 : series.length;
  const bw = Math.max(2, (band * (narrow ? 0.76 : 0.68) - 2 * (kBars - 1)) / kBars); // Req 3.8: >= 60% / 70% of the band
  const groupW = bw * kBars + 2 * (kBars - 1);
  const valLabelW = maxOf(
    series.flatMap((s) => s.values.map((v) => (v === null ? 0 : textWidth(withUnit(v, c.unit), FONT) * FS))),
    0,
  );
  // Value-space bar segments, so the labels can be planned before the plot's height is known.
  interface Seg {
    i: number;
    j: number;
    v: number;
    a: number;
    b: number;
    x0: number;
    top: boolean;
    gap: number;
  }
  const segs: Seg[] = [];
  const stackTop: number[] = []; // top of the positive stack, per category
  if (c.kind === 'bar') {
    xs.forEach((_, i) => {
      let acc = 0;
      let accN = 0;
      series.forEach((s, j) => {
        const v = s.values[i];
        if (v === null) return;
        const x0 = L + band * (i + 0.5) + (stacked ? -bw / 2 : -groupW / 2 + j * (bw + 2));
        let a: number;
        let b: number;
        if (stacked) {
          if (v >= 0) {
            a = acc;
            b = acc + v;
            acc = b;
          } else {
            a = accN + v;
            b = accN;
            accN = a;
          }
        } else {
          a = Math.min(0, v);
          b = Math.max(0, v);
        }
        a = Math.max(a, lo);
        b = Math.min(b, hi);
        if (b <= a) return;
        const top = !stacked || j === lastIdx(series, i, v >= 0);
        segs.push({ i, j, v, a, b, x0, top, gap: stacked && !top ? 2 : 0 });
      });
      stackTop[i] = Math.min(Math.max(acc, lo), hi);
    });
  }
  const totals = xs.map((_, i) => netTotal(series.map((s) => s.values[i] ?? 0)));
  // Value labels by default when every label fits over its own bar.
  // A stack prints its total the same way (D79), when the total is the height of the stack: every value positive, no
  // empty category and no pinned axis. Mixed signs net out and are printed only when the writer asks with `labels`.
  const plainStack = (): boolean =>
    !pin.min && !pin.max && series.every((s) => s.values.every((v) => v === null || v >= 0)) && stackTop.every((t) => t > 0);
  const fitsBand = (w: number): boolean => w <= (kBars === 1 ? band * 0.9 : bw + 2);
  const showVals =
    c.kind === 'bar' &&
    (c.labels ||
      (stacked
        ? plainStack() &&
          fitsBand(
            maxOf(
              totals.map((t) => textWidth(withUnit(t, c.unit), FONT) * FS),
              0,
            ),
          )
        : fitsBand(valLabelW)));
  // Event markers: flags sit in a band above the plot, so the plot keeps its size and the axis range is untouched.
  const markX = (i: number): number => (c.kind === 'bar' ? L + (pw / n) * (i + 0.5) : n === 1 ? L + pw / 2 : L + (pw / (n - 1)) * i);
  const flags = allMarks.length ? layoutFlags(allMarks, markX, W, narrow) : null;
  const t0 = (showVals ? 18 : c.labels && stacked ? 22 : 12) + (mode === 'all' && c.kind !== 'bar' ? 14 : 0);
  /** Geometry for `m` px of extra head room (labels that had to be lifted clear of their neighbours). */
  const geom = (m: number) => {
    const flagBand = flags ? flags.lanes * FLAG_LANE + 6 + m : 0;
    const H = (narrow ? 220 : 280) + flagBand + (xLines ? X_LINE : 0); // a second line of x labels adds to the height, not to the plot
    const T = t0 + (flags ? flagBand : m);
    const ph = H - T - B;
    return { H, T, ph, sy: (v: number) => T + ph - ((v - lo) / (hi - lo)) * ph };
  };
  interface Lbl {
    text: string;
    x: number;
    y: number;
  }
  /** Bar value labels (or stack totals) at their bars; one that would touch an earlier label is lifted 14px at a time. */
  const planLabels = (sy: (v: number) => number): { items: Lbl[]; up: number } => {
    const items: Lbl[] = [];
    const placed: Box[] = [];
    let up = 0;
    const put = (text: string, x: number, y: number, dir: 1 | -1) => {
      const w = textWidth(text, FONT) * FS;
      let step = 0;
      // The target's rule runs the width of the plot, so a label it would strike through is lifted as from another label.
      const ruleY = c.target ? sy(c.target.value) : NaN;
      const clashes = (yy: number) =>
        placed.filter((p) => x - w / 2 - 2 < p.x1 && p.x0 < x + w / 2 + 2 && yy - 12 < p.y1 && p.y0 < yy + 3).length +
        (yy - 13 < ruleY && ruleY < yy + 4 ? 1 : 0);
      while (step < 5 && clashes(y + dir * 14 * step)) step++;
      if (step === 5) step = [0, 1, 2, 3, 4].reduce((best, k) => (clashes(y + dir * 14 * k) < clashes(y + dir * 14 * best) ? k : best), 0);
      const yy = y + dir * 14 * step;
      placed.push({ x0: x - w / 2, x1: x + w / 2, y0: yy - 12, y1: yy + 3 });
      if (dir < 0) up = Math.max(up, step * 14);
      items.push({ text, x, y: yy });
    };
    if (showVals && stacked) {
      xs.forEach((_, i) => {
        if (mode !== 'end' || i === n - 1) put(withUnit(totals[i], c.unit), L + band * (i + 0.5), sy(stackTop[i]) - 5, -1);
      });
    } else if (showVals) {
      for (const g of segs)
        if (mode !== 'end' || g.i === n - 1)
          put(withUnit(g.v, c.unit), g.x0 + bw / 2, g.v >= 0 ? sy(g.b) - 5 : sy(g.a) + 13, g.v >= 0 ? -1 : 1);
    }
    return { items, up };
  };
  let m = 0;
  let g = geom(0);
  let plan = planLabels(g.sy);
  for (let k = 0; k < 6 && plan.up !== m; k++) {
    m = plan.up;
    g = geom(m);
    plan = planLabels(g.sy);
  }
  const { H, T, sy } = g;
  const maxLift = m;
  const valBoxes: Box[] = [];
  /** A value label; its box is remembered so the target label can keep clear of it. */
  const valText = (text: string, x: number, y: number, anchor: 'start' | 'middle' | 'end'): string => {
    const w = textWidth(text, FONT) * FS;
    const x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
    valBoxes.push({ x0, x1: x0 + w, y0: y - 12, y1: y + 3 });
    return `<text class="val" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}">${esc(text)}</text>`;
  };
  out.push(head(H));
  for (let t = 0; t < ticks.length; t++) {
    const y = sy(ticks[t]);
    out.push(`<line class="grid${ticks[t] === 0 ? ' zero' : ''}" x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`);
    out.push(`<text class="tick" x="${L - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(tickLabels[t])}</text>`);
  }
  // Req 3.3: a line or area axis that does not start at zero says so with a break glyph at its base.
  if ((c.kind === 'line' || c.kind === 'area') && !pin.min && ticks[0] > 0) {
    const by = sy(ticks[0]);
    out.push(
      `<path class="ybreak" fill="none" d="M${(L - 4).toFixed(1)},${(by - 2).toFixed(1)}l9,-6M${(L - 4).toFixed(1)},${(by + 4).toFixed(1)}l9,-6"/>`,
    );
  }
  const backAt = out.length; // rules and bands are spliced in here, behind the series
  let barLabels = false;
  let cx: (i: number) => number;
  if (c.kind === 'bar') {
    cx = (i) => L + band * (i + 0.5);
    barLabels = showVals;
    for (const sg of segs) {
      const s = series[sg.j];
      const y0 = sy(sg.b) + (sg.v >= 0 ? sg.gap : 0);
      const y1 = sy(sg.a) - (sg.v < 0 ? sg.gap : 0);
      const d = barPath(sg.x0, y0, bw, Math.max(y1 - y0, 1), sg.v >= 0 ? 'up' : 'down', sg.top);
      out.push(
        `<path class="${barCls(s, sg.j, sg.i)}" fill="currentColor" d="${d}"><title>${esc(`${xs[sg.i]} · ${s.name}: ${withUnit(sg.v, c.unit)}${est(sg.i)}`)}</title></path>${hatchOver(sg.i, d)}`,
      );
    }
    // labels=all on a stack: each segment's own value in the segment's middle, besides the total above the stack.
    if (mode === 'all' && stacked) {
      for (const sg of segs)
        out.push(
          valText(withUnit(sg.v, c.unit), sg.x0 + bw / 2, (sy(sg.a) + sy(sg.b)) / 2 + 4, 'middle').replace(
            'class="val"',
            'class="val seg-v"',
          ),
        );
    }
    // Req 3.5: with labels, a stack's total (positives and negatives netted) is printed above the stack.
    for (const l of plan.items) out.push(valText(l.text, l.x, l.y, 'middle'));
  } else {
    const step = pw / Math.max(n - 1, 1);
    cx = (i) => (n === 1 ? L + pw / 2 : L + step * i);
    const cum = xs.map(() => 0);
    // A pinned range the data runs past: the shapes are cut at the plot's edges, as bars are, with room for a dot on the edge (D95).
    // `overflow: visible` on the drawing would otherwise let a line run over the rest of the page.
    const cut = dataLo < lo || dataHi > hi;
    const clipId = `${uid}-c`;
    if (cut)
      out.push(
        `<clipPath id="${clipId}"><rect x="${(L - 5).toFixed(1)}" y="${T - 5}" width="${(pw + 10).toFixed(1)}" height="${H - B - T + 10}"/></clipPath><g clip-path="url(#${clipId})">`,
      );
    const inPlot = (y: number): number => Math.min(Math.max(y, T), H - B);
    const ends: { y: number; name: string; cls: string; v: number }[] = [];
    const allPts: { i: number; x: number; y: number; v: number }[] = [];
    series.forEach((s, j) => {
      const pts: [number, number, number][] = [];
      const basePts: [number, number][] = [];
      s.values.forEach((v, i) => {
        if (v === null) return;
        const b = stacked ? cum[i] : lo < 0 && hi > 0 ? 0 : lo;
        const top = stacked ? cum[i] + v : v;
        if (stacked) cum[i] = top;
        pts.push([cx(i), sy(top), i]);
        basePts.push([cx(i), sy(b)]);
      });
      if (!pts.length) return;
      const line = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
      if (c.kind === 'area') {
        const back = [...basePts]
          .toReversed()
          .map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`)
          .join(' ');
        out.push(`<polygon class="${s.cls} area" fill="currentColor" points="${line} ${back}"/>`);
      }
      out.push(`<polyline class="${s.cls} line${dashOf(c, series, j)}" fill="none" stroke="currentColor" points="${line}"/>`);
      if (n <= 16 && c.kind === 'line') {
        for (const [px, py] of pts.slice(0, -1))
          out.push(`<circle class="${s.cls} pt" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3" fill="currentColor"/>`);
      }
      const [ex, ey, ei] = pts[pts.length - 1];
      out.push(`<circle class="${s.cls} dot" cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="4" fill="currentColor"/>`);
      for (const [px, py, i] of pts) {
        out.push(
          `<circle class="hit" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="9"><title>${esc(`${xs[i]} · ${s.name}: ${withUnit(s.values[i]!, c.unit)}`)}</title></circle>`,
        );
      }
      ends.push({ y: inPlot(ey), name: s.name, cls: s.cls, v: s.values[ei]! });
      if (mode === 'all') for (const [px, py, i] of pts) allPts.push({ i, x: px, y: py, v: s.values[i]! });
    });
    if (cut) out.push('</g>');
    const spread = () => {
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
      const over = ends.length ? ends[ends.length - 1].y - (H - B) : 0;
      if (over > 0) ends.forEach((e) => (e.y -= over));
    };
    spread();
    if (endLabels) {
      for (const e of ends) {
        const x = W - R + 10;
        out.push(`<rect class="${e.cls}" fill="currentColor" x="${x}" y="${(e.y - 4).toFixed(1)}" width="8" height="8" rx="2"/>`);
        out.push(
          `<text class="end" x="${x + 12}" y="${(e.y + 4).toFixed(1)}">${esc(e.name)}${endValues ? ` ${esc(withUnit(e.v, c.unit))}` : ''}</text>`,
        );
      }
    } else if (mode === 'end' || (c.labels && !stacked && mode !== 'all')) {
      // labels, labels=end: each series' last value beside its end point, nudged apart so two never touch.
      for (const e of ends) out.push(valText(withUnit(e.v, c.unit), W - R + 8, e.y + 4, 'start'));
    }
    if (mode === 'all') {
      // labels=all: every point's value, never hidden. At each x the topmost point is labelled above, the rest below.
      for (let i = 0; i < n; i++) {
        const here = allPts.filter((p) => p.i === i).toSorted((a, b) => a.y - b.y);
        const anchor = n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle';
        const ys = here.map((p, k) => Math.min(Math.max(k === 0 ? p.y - 9 : p.y + 17, 12), H - B - 2));
        // Points past a pinned end are all held at the same edge, so their values are stacked there.
        if (cut) {
          for (let k = 1; k < ys.length; k++) ys[k] = Math.max(ys[k], ys[k - 1] + 13);
          for (let k = ys.length - 1, top = H - B - 2; k >= 0; k--, top -= 13) ys[k] = Math.min(ys[k], top);
        }
        here.forEach((p, k) => out.push(valText(withUnit(p.v, c.unit), p.x, ys[k], anchor)));
      }
    }
    // Req 3.5: a stacked area prints its total at the last x, above the top edge.
    if (c.labels && stacked && mode === undefined) {
      const last = n - 1;
      const topY = inPlot(sy(totals[last])) - 8;
      out.push(valText(withUnit(totals[last], c.unit), cx(last), topY, 'end'));
    }
  }
  if (c.target) {
    const y = sy(c.target.value);
    const text = c.target.label || withUnit(c.target.value, c.unit);
    out.push(`<line class="target" x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`);
    const tl = flags
      ? targetLabelSlot(textWidth(text, TARGET_FONT, { bold: true }) * FS, L, W - R, flags.rules)
      : { x: W - R - 4, anchor: 'end' as const, maxW: Infinity };
    const shown = tl.maxW < Infinity ? truncateTo(text, tl.maxW, TARGET_FONT) : text;
    const tw = textWidth(shown, TARGET_FONT, { bold: true }) * 1.04 * FS;
    // Right-aligned at the plot's edge, just above the line. When that spot would cover a value label (or a marker
    // rule), slide left, then try below and higher up: the cheapest free spot wins.
    let best = { x: tl.x, y: y - 6, cost: Infinity };
    for (const [dy, pen] of [
      [-6, 0],
      [16, 40],
      [-26, 80],
      [36, 120],
    ] as const) {
      for (let x = tl.x; x - tw >= L; x -= 6) {
        const box: Box = { x0: x - tw - 2, x1: x + 2, y0: y + dy - 13, y1: y + dy + 4 };
        if (box.y0 < 0 || box.y1 > H - B) continue;
        // Over a bar the label is legible only by its outline, so a spot clear of the bars is worth a move.
        const overBar = segs.some((s) => box.x0 < s.x0 + bw && s.x0 < box.x1 && box.y0 < sy(s.a) && sy(s.b) < box.y1);
        const cost = tl.x - x + pen + (overBar ? 400 : 0);
        if (cost >= best.cost) continue;
        const hitsVal = valBoxes.some((v) => box.x0 < v.x1 && v.x0 < box.x1 && box.y0 < v.y1 && v.y0 < box.y1);
        const hitsRule = flags ? flags.rules.some((r) => r > box.x0 && r < box.x1) : false;
        if (!hitsVal && !hitsRule) best = { x, y: y + dy, cost };
      }
    }
    if (best.cost === Infinity) best = { x: tl.x, y: y - 6, cost: 0 };
    out.push(
      `<text class="target-l" x="${best.x.toFixed(1)}" y="${best.y.toFixed(1)}" text-anchor="${tl.anchor}">${shown === text ? '' : `<title>${esc(text)}</title>`}${esc(shown)}</text>`,
    );
  }
  if (xLines) {
    xLines.forEach((lines, i) =>
      lines.forEach((t, k) =>
        out.push(`<text class="tick" x="${cx(i).toFixed(1)}" y="${H - B + 20 + k * X_LINE}" text-anchor="middle">${esc(t)}</text>`),
      ),
    );
  } else {
    // x labels (Req 3.1): first and last are always kept, marked categories next, then every step-th label, with the
    // smallest step at which no two labels touch. The estimate carries a safety margin because the real font may be wider.
    const must = new Set(allMarks.map((mk) => mk.i));
    const spans = xs.map((x, i) => {
      const w = textWidth(x, FONT, { bold: must.has(i) }) * FS;
      let anchor: 'start' | 'middle' | 'end' = 'middle';
      if (c.kind !== 'bar' && n > 1 && i === 0) anchor = 'start';
      if (c.kind !== 'bar' && n > 1 && i === n - 1) anchor = 'end';
      let px = cx(i);
      let x0 = anchor === 'start' ? px : anchor === 'end' ? px - w : px - w / 2;
      // Bars centre their label under the bar; one that would leave the drawing is pushed back inside it.
      if (anchor === 'middle' && x0 < 1) {
        anchor = 'start';
        px = x0 = 1;
      } else if (anchor === 'middle' && x0 + w > W - 1) {
        anchor = 'end';
        px = W - 1;
        x0 = px - w;
      }
      return { x0, x1: x0 + w, anchor, px };
    });
    const clear = (a: number, b: number): boolean => spans[a].x1 + XGAP <= spans[b].x0 || spans[b].x1 + XGAP <= spans[a].x0;
    const pickTicks = (step: number): number[] | null => {
      const keep: number[] = [];
      for (const i of [0, n - 1, ...[...must].toSorted((a, b) => a - b)])
        if (!keep.includes(i) && keep.every((k) => clear(k, i))) keep.push(i);
      const required = keep.slice();
      for (let i = step; i < n - 1; i += step) {
        if (keep.includes(i)) continue;
        if (keep.every((k) => clear(k, i))) keep.push(i);
        else if (!required.some((k) => !clear(k, i))) return null; // blocked by another regular label: this step is too tight
      }
      return keep;
    };
    let kept: number[] = [];
    for (let step = 1; step <= Math.max(n, 1); step++) {
      const got = pickTicks(step);
      if (got) {
        kept = got;
        break;
      }
    }
    if (!kept.length) kept = [0, n - 1].filter((i, k, a) => a.indexOf(i) === k && (k === 0 || clear(0, i)));
    kept.sort((a, b) => a - b);
    for (const i of kept)
      out.push(
        `<text class="tick${must.has(i) ? ' mk-x' : ''}" x="${spans[i].px.toFixed(1)}" y="${H - 8}" text-anchor="${spans[i].anchor}">${esc(xs[i])}</text>`,
      );
  }
  if (flags) {
    // Per category: the topmost flag's pole runs down to the baseline (or, on bars, to just above the group's labels).
    const stemEnd = (i: number): number => {
      let top = sy(0 < lo ? lo : 0 > hi ? hi : 0);
      let acc = 0;
      for (const s of series) {
        const v = s.values[i];
        if (v === null) continue;
        top = Math.min(top, sy(stacked ? (acc += Math.max(0, v)) : Math.max(v, 0 < lo ? lo : 0)));
      }
      return top - (barLabels ? 22 + maxLift : 8);
    };
    const back: string[] = [];
    const seen = new Set<number>();
    for (const f of flags.items) {
      if (seen.has(f.m.i)) continue;
      seen.add(f.m.i);
      const topF = flags.items.filter((h) => h.m.i === f.m.i).reduce((best, h) => (h.lane < best.lane ? h : best));
      const y1 = flagTop(topF.lane) + FLAG_H;
      if (c.kind === 'bar') {
        back.push(
          `<rect class="mk-band" x="${(L + band * f.m.i + 2).toFixed(1)}" y="${T}" width="${Math.max(band - 4, 1).toFixed(1)}" height="${H - B - T}"/>`,
        );
        const y2 = Math.max(y1, stemEnd(f.m.i));
        back.push(
          `<line class="mk-rule" x1="${f.x.toFixed(1)}" x2="${f.x.toFixed(1)}" y1="${y1}" y2="${y2.toFixed(1)}"/><circle class="mk-dot" cx="${f.x.toFixed(1)}" cy="${y2.toFixed(1)}" r="2.5"/>`,
        );
      } else {
        back.push(`<line class="mk-rule" x1="${f.x.toFixed(1)}" x2="${f.x.toFixed(1)}" y1="${y1}" y2="${H - B}"/>`);
      }
    }
    out.splice(backAt, 0, ...back);
    for (const f of flags.items) out.push(flagSvg(f));
  }
  out.push('</svg>');
  return out.join('');
}

function lastIdx(series: Series[], i: number, positive: boolean): number {
  let idx = -1;
  series.forEach((s, j) => {
    const v = s.values[i];
    if (v !== null && v >= 0 === positive) idx = j;
  });
  return idx;
}

function truncate(s: string, w: number): string {
  if (textWidth(s, FONT) <= w) return s;
  let t = s;
  while (t.length > 1 && textWidth(`${t}…`, FONT) > w) t = t.slice(0, -1);
  return `${t}…`;
}

/* stream-a: event markers */

export interface Mark {
  i: number;
  x: string;
  label: string;
}

const FLAG_FONT = 12;
const FLAG_H = 20;
const FLAG_LANE = 24;
const FLAG_PAD = 7;
const flagTop = (lane: number): number => 2 + lane * FLAG_LANE;

/** Marks that resolve to a category of the chart's current data; unresolved ones are skipped silently. */
export function resolveMarks(c: ChartBlock, xs: string[]): Mark[] {
  if (c.kind === 'hbar') return [];
  const out: Mark[] = [];
  for (const m of c.marks ?? []) {
    const i = xs.indexOf(m.x);
    if (i >= 0) out.push({ i, x: m.x, label: m.label });
  }
  return out;
}

export interface Flag {
  m: Mark;
  x: number;
  x0: number;
  w: number;
  side: 'r' | 'l' | 'c';
  lane: number;
  text: string;
}

/**
 * Places flags in lanes above the plot. A flag hangs off its rule like a pennant (right of it, or left near the
 * right edge). Lanes are assigned in x order so that no two flags overlap and no rule crosses another flag.
 */
export function layoutFlags(
  marks: Mark[],
  cx: (i: number) => number,
  W: number,
  narrow: boolean,
): { items: Flag[]; lanes: number; rules: number[] } {
  const maxW = narrow ? 124 : 200;
  const items: Flag[] = [];
  // A bare tick adds nothing where a labelled flag already marks the same category.
  const shown = marks.filter((m, k) => m.label || !marks.some((o, j) => o.i === m.i && (o.label || j < k)));
  const order = shown.map((m, k) => ({ m, k })).toSorted((a, b) => cx(a.m.i) - cx(b.m.i) || a.k - b.k);
  const gap = 6;
  for (const { m } of order) {
    const x = cx(m.i);
    let side: Flag['side'] = 'c';
    let w = 8;
    let text = '';
    if (m.label) {
      const full = textWidth(m.label, FLAG_FONT, { bold: true }) * 1.04 + 2 * FLAG_PAD;
      w = Math.min(full, maxW);
      const availR = W - 2 - x;
      const availL = x - 2;
      if (w <= availR) side = 'r';
      else if (w <= availL) side = 'l';
      else {
        side = availR >= availL ? 'r' : 'l';
        w = Math.max(24, Math.min(w, Math.max(availR, availL)));
      }
      text = truncateTo(m.label, w - 2 * FLAG_PAD, FLAG_FONT);
    }
    const x0 = side === 'r' ? x : side === 'l' ? x - w : x - w / 2;
    const f: Flag = { m, x, x0, w, side, lane: 0, text };
    const inside = (px: number, g: Flag) => px > g.x0 + 1 && px < g.x0 + g.w - 1;
    // Hard rule: flags in one lane never overlap. Soft rule: no rule runs through a lower flag (it would only
    // disappear behind the flag, so it is given up when a flag flipped to the left makes it impossible).
    const ok = (lane: number, soft: boolean): boolean =>
      items.every((g) => {
        const overlap = f.x0 < g.x0 + g.w + gap && g.x0 < f.x0 + f.w + gap;
        if (overlap && lane === g.lane) return false;
        if (!soft) return true;
        if (inside(f.x, g) && lane <= g.lane) return false; // this rule would run through g
        if (inside(g.x, f) && lane >= g.lane) return false; // g's rule would run through this flag
        return true;
      });
    let relaxed = 0;
    while (!ok(relaxed, false)) relaxed++;
    let lane = 0;
    while (lane <= relaxed + 1 && !ok(lane, true)) lane++;
    f.lane = lane <= relaxed + 1 ? lane : relaxed;
    items.push(f);
  }
  return { items, lanes: items.reduce((a, f) => Math.max(a, f.lane + 1), 0), rules: items.map((f) => f.x) };
}

function flagSvg(f: Flag): string {
  const y = flagTop(f.lane);
  const tip = esc(f.m.label ? `${f.m.x}: ${f.m.label}` : f.m.x);
  const px = f.x.toFixed(1);
  const hit = `<rect class="mk-hit" x="${(f.x - 5).toFixed(1)}" y="${y}" width="10" height="${FLAG_H}"/>`;
  if (!f.m.label) {
    return `<g class="mark"><title>${tip}</title>${hit}<line class="mk-pole" x1="${px}" x2="${px}" y1="${y}" y2="${y + FLAG_H}"/><circle class="mk-dot" cx="${px}" cy="${y + 4}" r="3"/></g>`;
  }
  const tx = f.side === 'r' ? f.x + FLAG_PAD : f.x - FLAG_PAD;
  return (
    `<g class="mark"><title>${tip}</title><rect class="mk-flag" x="${f.x0.toFixed(1)}" y="${y}" width="${f.w.toFixed(1)}" height="${FLAG_H}" rx="3"/>` +
    `<line class="mk-pole" x1="${px}" x2="${px}" y1="${y}" y2="${y + FLAG_H}"/>` +
    `<text class="mk-t" x="${tx.toFixed(1)}" y="${y + 14}" text-anchor="${f.side === 'r' ? 'start' : 'end'}">${esc(f.text)}</text></g>`
  );
}

/** Where the target label goes so no marker rule runs through it: the rightmost free gap, else the default. */
function targetLabelSlot(w: number, left: number, right: number, rules: number[]): { x: number; anchor: 'start' | 'end'; maxW: number } {
  const pad = 6;
  const edgeRule = rules.some((r) => Math.abs(r - right) < 1) ? 5 : 0;
  right -= edgeRule;
  const xs = [...new Set(rules)].filter((r) => r > left && r < right).toSorted((a, b) => a - b);
  const edges = [left, ...xs, right];
  let best = { x: right - 4, w: 0 };
  for (let k = edges.length - 2; k >= 0; k--) {
    const a = edges[k] + (k === 0 ? 0 : pad);
    const b = edges[k + 1] - (k === edges.length - 2 ? 0 : pad);
    if (b - a >= w + 8) return { x: b - 4, anchor: 'end', maxW: Infinity };
    if (b - a > best.w) best = { x: b - 4, w: b - a };
  }
  // No gap holds the whole label: cut it to the widest gap (full text goes in a title), else keep the default spot.
  if (best.w >= 40) return { x: best.x, anchor: 'end', maxW: best.w - 8 };
  return { x: right - 4, anchor: 'end', maxW: Infinity };
}

function truncateTo(s: string, w: number, size: number): string {
  const wd = (t: string) => textWidth(t, size, { bold: true }) * 1.04;
  if (wd(s) <= w + 0.5) return s;
  let t = s;
  while (t.length > 1 && wd(`${t}…`) > w) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/* stream v04-1: hatch, chart range */

/** Indexes of the x values `hatch=` names. Only bar and hbar draw stripes; other kinds ignore `hatch`. */
function hatchSet(c: ChartBlock, xs: string[]): Set<number> {
  const out = new Set<number>();
  if ((c.kind !== 'bar' && c.kind !== 'hbar') || !c.hatch?.length) return out;
  const want = new Set(c.hatch.map((h) => h.trim()));
  xs.forEach((x, i) => {
    if (want.has((x ?? '').trim())) out.add(i);
  });
  return out;
}

/**
 * One stripe pattern per SVG. Inside a <pattern>, currentColor follows the pattern's own ancestors, not the bar that
 * uses it, so the stripes are surface-coloured gaps laid over a bar drawn in its normal series colour.
 */
function hatchDefs(id: string): string {
  return `<defs><pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="hatch-s" x="0" y="0" width="2.5" height="6"/></pattern></defs>`;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 864e5;
const ISO_RE = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/;

/** An ISO date (YYYY-MM-DD) as UTC epoch days; null when it is not one or names no real day (2026-02-30). */
export function isoDay(s: string | undefined): number | null {
  const m = ISO_RE.exec(s ?? '');
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const t = Date.UTC(y, mo - 1, d);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return t / DAY_MS;
}

const ymd = (day: number): [number, number, number] => {
  const dt = new Date(Math.round(day) * DAY_MS);
  return [dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()];
};
/** "Mar 1", or "Mar 1, 2026" with the year. Always UTC, so no time zone moves a date. */
export function fmtDay(day: number, year = false): string {
  const [y, m, d] = ymd(day);
  return `${MON[m]} ${d}${year ? `, ${y}` : ''}`;
}
const dayOf = (y: number, m: number, d = 1): number => Date.UTC(y, m, d) / DAY_MS;

/** Calendar-aligned tick candidates for a date span, finest first: days, weeks (Mondays), month starts, years. */
function dateTickCandidates(lo: number, hi: number): { ticks: number[]; labels: string[] }[] {
  const out: { ticks: number[]; labels: string[] }[] = [];
  const span = hi - lo;
  for (const step of [1, 2, 7, 14]) {
    if (span / step > 40) continue;
    // Weeks start on Mondays (epoch day 4, 1970-01-05, was a Monday).
    let s = Math.ceil(lo);
    if (step >= 7) s += (((4 - s) % 7) + 7) % 7;
    const ticks: number[] = [];
    for (let v = s; v <= hi; v += step) ticks.push(v);
    out.push({ ticks, labels: ticks.map((t) => fmtDay(t)) });
  }
  const [y0, m0] = ymd(lo);
  for (const step of [1, 2, 3, 6]) {
    if (span / (30 * step) > 40) continue;
    const ticks: number[] = [];
    for (let k = y0 * 12 + m0; ; k++) {
      if (k % step) continue;
      const v = dayOf(Math.floor(k / 12), k % 12);
      if (v > hi) break;
      if (v >= lo) ticks.push(v);
    }
    // The year is printed on the first tick and on every January.
    out.push({
      ticks,
      labels: ticks.map((t, i) => {
        const [y, m] = ymd(t);
        return i === 0 || m === 0 ? `${MON[m]} ${y}` : MON[m];
      }),
    });
  }
  for (const step of [1, 2, 5, 10, 25, 50, 100]) {
    const ticks: number[] = [];
    for (let y = Math.ceil(y0 / step) * step; ; y += step) {
      const v = dayOf(y, 0);
      if (v > hi) break;
      if (v >= lo) ticks.push(v);
    }
    out.push({ ticks, labels: ticks.map((t) => String(ymd(t)[0])) });
  }
  return out;
}

interface RangeRow {
  label: string;
  a: number;
  b: number;
  at: number | null;
}
interface RangeAxis {
  dates: boolean;
  lo: number;
  hi: number;
  /** Whether `lo` and `hi` are the page's `min=` and `max=` (never on a date axis); an end that is not keeps its tick. */
  pin: { min: boolean; max: boolean };
  long: (v: number) => string;
}
type RangeTarget = { v: number; label: string } | null;

/** A chart's data as a table in a box that scrolls sideways, so it takes focus and has a name (WCAG 2.1.1). */
const dataBox = (head: string, body: string) =>
  `<div class="scroll" tabindex="0" role="region" aria-label="Chart data"><table>${head}${body}</table></div>`;
const dataDetails = (head: string, body: string) => `<details class="data"><summary>Data</summary>${dataBox(head, body)}</details>`;

/** The head and body of a range chart's data; `cls` goes on every column but the first. */
function rangeRows(d: DataSet, cols: number[], cls = ''): [head: string, body: string] {
  const cell = (r: string[], i: number, k: number) =>
    k === 0 ? `<th scope="row">${esc(r[i] ?? '')}</th>` : `<td${cls}>${esc(r[i] ?? '')}</td>`;
  return [
    `<tr>${cols.map((i, k) => `<th scope="col"${k === 0 ? '' : cls}>${esc(d.columns[i])}</th>`).join('')}</tr>`,
    d.rows.map((r) => `<tr>${cols.map((i, k) => cell(r, i, k)).join('')}</tr>`).join(''),
  ];
}

/** Shown when nothing in a range chart can be drawn: the data as a plain table, as other charts do on bad input. */
function rangeFallback(c: ChartBlock, d: DataSet, cols: number[]): string {
  const title = c.title ? `<figcaption>${inline(c.title)}</figcaption>` : '';
  return `<figure class="viz chart-fig rg-fallback">${title}${dataBox(...rangeRows(d, cols))}</figure>`;
}

/**
 * `chart range` (F.2): one bar per row from `from` to `to` on a shared to-scale axis. The first column is the row
 * label. Values are all numbers or all ISO dates, decided by the majority of the from/to cells; a row whose from or
 * to does not read in that kind is skipped (the data table still lists it). A span written backwards (from > to) is
 * drawn the same as forwards; a zero-length span is drawn as a 3px sliver. Nothing drawable: the data as a table.
 */
function renderRange(c: ChartBlock, d: DataSet, uid: string, opts: ChartOpts): string {
  if (d.rows.length === 0) return `<figure class="viz"><p class="empty">No data in ${esc(d.name)}.</p></figure>`;
  const fi = c.from ? d.columns.indexOf(c.from) : -1;
  const ti = c.to ? d.columns.indexOf(c.to) : -1;
  const ai = c.at ? d.columns.indexOf(c.at) : -1;
  const cols = [0, fi, ti, ai].filter((v, k, a) => v >= 0 && a.indexOf(v) === k);
  if (fi < 0 || ti < 0)
    return rangeFallback(
      c,
      d,
      d.columns.map((_, i) => i),
    );
  const cells = d.rows.flatMap((r) => [r[fi], r[ti]]);
  const dates = cells.filter((v) => isoDay(v) !== null).length > cells.filter((v) => num(v) !== null && !ISO_RE.test(v ?? '')).length;
  const val = (s: string | undefined): number | null => (dates ? isoDay(s) : ISO_RE.test(s ?? '') ? null : num(s));
  const rows: RangeRow[] = [];
  for (const r of d.rows) {
    const f = val(r[fi]);
    const t = val(r[ti]);
    if (f === null || t === null) continue;
    rows.push({ label: r[0] ?? '', a: Math.min(f, t), b: Math.max(f, t), at: ai >= 0 ? val(r[ai]) : null });
  }
  if (!rows.length) return rangeFallback(c, d, cols);
  const target = rangeTarget(c, dates);
  const bands = (c.bands ?? [])
    .map((b) => val(b))
    .filter((v): v is number => v !== null)
    .slice(0, 4);
  const all = [...rows.flatMap((r) => (r.at === null ? [r.a, r.b] : [r.a, r.b, r.at])), ...bands, ...(target ? [target.v] : [])];
  let lo = minOf(all);
  let hi = maxOf(all);
  currentFormat = valueFormat(all);
  let axis: RangeAxis;
  if (dates) {
    const pad = Math.max(1, (hi - lo) * 0.03);
    axis = { dates, lo: lo - pad, hi: hi + pad, pin: { min: false, max: false }, long: (v) => fmtDay(v, true) };
  } else {
    const pin = pinnedRange(c, lo, hi);
    axis = { dates, lo: pin.lo, hi: pin.hi, pin, long: (v) => withUnit(v, c.unit) };
  }
  const label = plain(c.title ?? `Range chart of ${c.from} to ${c.to}`);
  const desc = describeRange(c, rows, axis, target, bands);
  const legend =
    ai >= 0
      ? `<div class="legend" aria-hidden="true"><span><i class="c1"></i>${esc(c.from!)} – ${esc(c.to!)}</span><span><i class="rg-at-k"></i>${esc(c.at!)}</span></div>`
      : '';
  const title = c.title ? `<figcaption>${inline(c.title)}</figcaption>` : '';
  const table = dataDetails(...rangeRows(d, cols, ' class="n"'));
  const cw = opts.cellWidth && opts.cellWidth > 0 ? Math.round(opts.cellWidth) : 0;
  const draw = (W: number, id: string) => rangeSvg(c, rows, axis, target, bands, W, id, label, desc);
  const wide = cw
    ? `<div class="chart-wide chart-cell">${draw(cw, `${uid}c`)}</div>`
    : `<div class="chart-wide">${draw(opts.width ?? COLUMN_W, `${uid}w`)}</div>`;
  const narrow = draw(360, `${uid}n`);
  currentFormat = fmtNum;
  return `<figure class="viz chart-fig">${title}${legend}${wide}<div class="chart-narrow">${narrow}</div>${table}</figure>`;
}

/**
 * The target on a range chart. On a date axis a numeric `target.value` is read as UTC epoch days (days since
 * 1970-01-01): that is how a date target travels in the AST's numeric field. Until the parser reads dates in
 * target=, the v0.3 split of `target="2026-03-15 launch"` (value 2026, label "-03-15 launch") is put back together,
 * and a label that itself starts with an ISO date is read as the date.
 */
function rangeTarget(c: ChartBlock, dates: boolean): RangeTarget {
  if (!c.target) return null;
  const { value, label } = c.target;
  if (dates) {
    const split = /^(-\d{2}-\d{2})(?:\s+|$)(.*)$/.exec(label);
    if (split && Number.isInteger(value) && value >= 1000 && value <= 9999) {
      const v = isoDay(`${value}${split[1]}`);
      if (v !== null) return { v, label: split[2].trim() };
    }
    const lead = /^(\d{4}-\d{2}-\d{2})(?:\s+|$)(.*)$/.exec(label);
    if (lead && isoDay(lead[1]) !== null) return { v: isoDay(lead[1])!, label: lead[2].trim() };
  }
  // The parser (Appendix F.2) delivers a date target as UTC epoch milliseconds; the axis is in epoch days.
  if (dates && Number.isFinite(value) && Math.abs(value) >= 1e8) return { v: value / 86_400_000, label };
  return Number.isFinite(value) ? { v: value, label } : null;
}

function describeRange(c: ChartBlock, rows: RangeRow[], axis: RangeAxis, target: RangeTarget, bands: number[]): string {
  const parts = rows.map((r) => `${r.label}: ${axis.long(r.a)} to ${axis.long(r.b)}${r.at === null ? '' : `, ${c.at} ${axis.long(r.at)}`}`);
  const t = target ? ` Target${target.label ? ` ${target.label}` : ''} at ${axis.long(target.v)}.` : '';
  const b = bands.length ? ` Thresholds at ${bands.map((v) => axis.long(v)).join(', ')}.` : '';
  return `Range chart, ${rows.length} row${rows.length === 1 ? '' : 's'} on a ${axis.dates ? 'date' : 'number'} axis. ${parts.join('; ')}.${t}${b}`;
}

function rangeSvg(
  c: ChartBlock,
  rows: RangeRow[],
  axis: RangeAxis,
  target: RangeTarget,
  bands: number[],
  W: number,
  uid: string,
  label: string,
  desc: string,
): string {
  const narrow = W < 500;
  const labelW = narrow ? 0 : Math.min(W * 0.38, maxOf(rows.map((r) => textWidth(r.label, FONT))) + 8);
  const L = narrow ? 8 : labelW + 8;
  const R = 12;
  const pw = W - L - R;
  let lo = axis.lo;
  let hi = axis.hi;
  let ticks: number[];
  let tickLabels: string[];
  if (axis.dates) {
    // Calendar-aligned ticks: the finest set whose labels keep 10px apart (at most 4 on phones, 7 on desktop).
    const maxN = narrow ? 4 : 7;
    const at = (v: number) => L + ((v - lo) / (hi - lo)) * pw;
    const fits = (t: number[], l: string[]) =>
      t.length <= maxN &&
      t.every((v, k) => k === 0 || at(v) - at(t[k - 1]) >= ((textWidth(l[k], FONT) + textWidth(l[k - 1], FONT)) * FS) / 2 + 10);
    const cands = dateTickCandidates(lo, hi);
    const pick = cands.find((k) => k.ticks.length >= 2 && fits(k.ticks, k.labels)) ??
      cands.find((k) => k.ticks.length >= 1 && fits(k.ticks, k.labels)) ?? { ticks: [Math.round(lo)], labels: [fmtDay(lo)] };
    ticks = pick.ticks;
    tickLabels = pick.labels;
  } else {
    ({ ticks, tickLabels, lo, hi } = numberAxis(lo, hi, narrow, axis.pin, c.unit));
  }
  if (!(hi > lo)) hi = lo + 1;
  const sx = (v: number) => L + ((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * pw;
  /** Whether `v` is on the axis: what lies wholly past a pinned end is not drawn at it (D95); the table still lists it. */
  const shown = (v: number): boolean => v >= lo && v <= hi;
  const fmt = (v: number) => (axis.dates ? fmtDay(v) : withUnit(v, c.unit));
  // Threshold and target labels share a strip above the rows, stacked in lanes so that none touches another.
  interface Ann {
    x0: number;
    w: number;
    text: string;
    cls: string;
    lane: number;
  }
  const anns: Ann[] = [];
  const items = [
    ...bands.filter(shown).map((v) => ({ v, text: fmt(v), cls: 'rg-band-l' })),
    ...(target ? [{ v: target.v, text: target.label || fmt(target.v), cls: 'target-l' }] : []),
  ];
  for (const a of items.toSorted((p, q) => p.v - q.v)) {
    const text = truncateTo(a.text, W - 8, FONT);
    const w = textWidth(text, FONT, { bold: true }) * 1.04 * FS;
    const x0 = Math.min(Math.max(sx(a.v) - w / 2, 2), W - 2 - w);
    let lane = 0;
    while (anns.some((o) => o.lane === lane && x0 < o.x0 + o.w + 8 && o.x0 < x0 + w + 8)) lane++;
    anns.push({ x0, w, text, cls: a.cls, lane });
  }
  const lanes = anns.reduce((m, a) => Math.max(m, a.lane + 1), 0);
  const LANE = 16;
  const T = lanes ? 10 + lanes * LANE : 8;
  const rowH = narrow ? 40 : 30;
  const barH = narrow ? 12 : 14;
  const B = 24;
  const H = T + rowH * rows.length + B;
  const focusRow = c.focus ? rows.findIndex((r) => r.label === c.focus) : -1;
  const titleId = `${uid}-t`;
  const descId = `${uid}-d`;
  const out: string[] = [
    `<svg class="chart rg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="${titleId} ${descId}"><title id="${titleId}">${esc(label)}</title><desc id="${descId}">${esc(desc)}</desc>`,
  ];
  // Tick labels centre on their tick, but are pushed back inside the drawing at its edges.
  ticks.forEach((t, k) => {
    const x = sx(t);
    out.push(`<line class="grid" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T}" y2="${H - B}"/>`);
    const w = textWidth(tickLabels[k], FONT) * FS;
    const anchor = x - w / 2 < 1 ? 'start' : x + w / 2 > W - 1 ? 'end' : 'middle';
    const tx = anchor === 'start' ? 1 : anchor === 'end' ? W - 1 : x;
    out.push(`<text class="tick" x="${tx.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${esc(tickLabels[k])}</text>`);
  });
  for (const v of bands.filter(shown)) {
    const x = sx(v).toFixed(1);
    out.push(`<line class="rg-band" x1="${x}" x2="${x}" y1="${T - 4}" y2="${H - B}"/>`);
  }
  rows.forEach((r, k) => {
    const top = T + rowH * k;
    const by = narrow ? top + 18 : top + (rowH - barH) / 2;
    if (narrow) out.push(`<text class="cat" x="${L}" y="${top + 13}">${esc(truncate(r.label, W - L - 2))}</text>`);
    else
      out.push(
        `<text class="cat" x="${L - 8}" y="${(by + barH / 2 + 4).toFixed(1)}" text-anchor="end">${esc(truncate(r.label, labelW))}</text>`,
      );
    const x0 = Math.min(sx(r.a), W - R - 3);
    const w = Math.max(sx(r.b) - x0, 3);
    const cls = focusRow >= 0 && focusRow !== k ? 'cm' : 'c1';
    const tip = `${r.label}: ${axis.long(r.a)} to ${axis.long(r.b)}${r.at === null ? '' : `; ${c.at} ${axis.long(r.at)}`}`;
    if (r.b >= lo && r.a <= hi)
      out.push(
        `<rect class="rg-bar ${cls}" fill="currentColor" x="${x0.toFixed(1)}" y="${by.toFixed(1)}" width="${w.toFixed(1)}" height="${barH}" rx="3"><title>${esc(tip)}</title></rect>`,
      );
    if (r.at !== null && shown(r.at))
      out.push(
        `<circle class="rg-at" cx="${sx(r.at).toFixed(1)}" cy="${(by + barH / 2).toFixed(1)}" r="${narrow ? 4.5 : 5}"><title>${esc(`${r.label} · ${c.at}: ${axis.long(r.at)}`)}</title></circle>`,
      );
  });
  if (target) {
    const x = sx(target.v).toFixed(1);
    out.push(`<line class="target" x1="${x}" x2="${x}" y1="${T - 4}" y2="${H - B}"/>`);
  }
  for (const a of anns) out.push(`<text class="${a.cls}" x="${a.x0.toFixed(1)}" y="${8 + a.lane * LANE + 12}">${esc(a.text)}</text>`);
  out.push('</svg>');
  return out.join('');
}
/* end stream v04-1 */

/* D89: chart donut and the kpi sparkline */

/** The ring's drawing: a 160 unit square, the ring centred, 8 units of room all round. */
const DN_C = 80;
const DN_OUT = 72;
const DN_IN = 44;
/** The gap between neighbouring slices, in degrees. */
const DN_GAP = 1.5;
/** The widest the total may be and still sit in the hole. */
const DN_HOLE_W = 80;

/**
 * The share of each value, as a percent to one decimal, summing to exactly 100.0: each is rounded down to a tenth, and the tenths
 * left over go to the largest remainders, the earlier slice first on a tie. With nothing to share (a total of zero) every share is 0.
 */
export function donutShares(values: readonly number[]): number[] {
  const total = values.reduce((a, v) => a + v, 0);
  if (!(total > 0)) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 1000);
  const tenths = exact.map(Math.floor);
  let left = 1000 - tenths.reduce((a, t) => a + t, 0);
  const byRemainder = exact.map((e, i) => ({ i, r: e - tenths[i] })).toSorted((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    tenths[i]++;
    left--;
  }
  return tenths.map((t) => t / 10);
}

/** Where each value's arc starts and ends, in degrees clockwise from 12 o clock: in row order, touching, and 360 in all (none for a total of zero). */
export function donutArcs(values: readonly number[]): { start: number; end: number }[] {
  const total = values.reduce((a, v) => a + v, 0);
  if (!(total > 0)) return values.map(() => ({ start: 0, end: 0 }));
  let sum = 0;
  return values.map((v) => {
    const start = (sum / total) * 360;
    sum += v;
    return { start, end: (sum / total) * 360 };
  });
}

interface DonutSlice {
  label: string;
  value: number;
  /** The rows of the data set it holds: one, or the folded rows of `Other`. */
  rows: number[];
  cls: string;
}

const f2 = (n: number): string => `${+n.toFixed(2)}`;
const dnPoint = (r: number, deg: number): string => {
  const a = (deg * Math.PI) / 180;
  return `${f2(DN_C + r * Math.sin(a))},${f2(DN_C - r * Math.cos(a))}`;
};

/** The annular slice from `a0` to `a1` degrees. */
function dnSector(a0: number, a1: number): string {
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${dnPoint(DN_OUT, a0)}A${DN_OUT},${DN_OUT} 0 ${large} 1 ${dnPoint(DN_OUT, a1)}L${dnPoint(DN_IN, a1)}A${DN_IN},${DN_IN} 0 ${large} 0 ${dnPoint(DN_IN, a0)}Z`;
}

/** The whole ring as one path of two circles, filled between them (an arc cannot be a full turn). */
function dnRing(): string {
  const [o, i] = [DN_OUT, DN_IN];
  const circle = (r: number, sweep: 0 | 1) =>
    `M${DN_C + r},${DN_C}A${r},${r} 0 1 ${sweep} ${DN_C - r},${DN_C}A${r},${r} 0 1 ${sweep} ${DN_C + r},${DN_C}Z`;
  return circle(o, 1) + circle(i, 0);
}

/** The total as it is written in the hole: the first size from 22px down that holds it, then its compact form, then cut short. */
function dnTotal(total: number, unit: string | null): { text: string; size: 0 | 1 | 2 | 3 } {
  const sizes = [22, 18, 15, 12];
  const wide = (t: string, px: number) => textWidth(t, px) * 1.08;
  const exact = withUnit(total, unit);
  const compactFormat = currentFormat;
  currentFormat = scaleFormat(Math.abs(total));
  const compact = withUnit(total, unit);
  currentFormat = compactFormat;
  for (const t of [exact, compact]) {
    const k = sizes.findIndex((px) => wide(t, px) <= DN_HOLE_W);
    if (k >= 0) return { text: t, size: k as 0 | 1 | 2 | 3 };
  }
  return { text: truncateTo(compact, DN_HOLE_W, 12), size: 3 };
}

/**
 * `chart donut` (D89): one ring of up to eight named slices and an `Other`, the total in the hole, a legend of value and share, and
 * the data table. A row whose value is empty, negative or not a number is no slice (the parser refuses such a chart; this is for a
 * set that changed after the line), and every row is in the table. The ring is one drawing, which CSS sets at 160px, or 200px on a phone.
 */
function renderDonut(c: ChartBlock, d: DataSet, uid: string): string {
  if (d.rows.length === 0) return `<figure class="viz"><p class="empty">No data in ${esc(d.name)}.</p></figure>`;
  const xi = d.columns.indexOf(c.x);
  const yi = d.columns.indexOf(c.y[0]);
  const rows = d.rows.map((r) => {
    const v = num(r[yi]);
    return { label: r[xi] ?? '', cell: (r[yi] ?? '').trim(), v: v !== null && v >= 0 ? v : null };
  });
  const drawn = rows.flatMap((r, i) => (r.v === null ? [] : [i]));
  const slices: DonutSlice[] = drawn
    .slice(0, DONUT_SLICES)
    .map((i, k) => ({ label: rows[i].label, value: rows[i].v!, rows: [i], cls: `c${k + 1}` }));
  const rest = drawn.slice(DONUT_SLICES);
  if (rest.length) slices.push({ label: 'Other', value: rest.reduce((a, i) => a + rows[i].v!, 0), rows: rest, cls: 'cm' });
  // focus="x value" keeps that slice's colour and mutes the others; a value that is no slice (or is folded) mutes nothing.
  const on = c.focus ? slices.findIndex((s) => s.cls !== 'cm' && s.label === c.focus) : -1;
  if (on >= 0) for (const [k, s] of slices.entries()) if (k !== on) s.cls = 'cm';
  const values = slices.map((s) => s.value);
  const total = values.reduce((a, v) => a + v, 0);
  const shares = donutShares(values);
  const arcs = donutArcs(values);
  currentFormat = valueFormat(values);
  const val = (v: number) => withUnit(v, c.unit);
  const pct = (s: number) => `${s.toFixed(1)}%`;
  const label = plain(c.title ?? `donut chart of ${c.y[0]}`);
  const live = slices.map((s, k) => ({ s, k })).filter(({ s }) => s.value > 0);
  const big = live.length ? live.reduce((a, b) => (b.s.value > a.s.value ? b : a)) : null;
  const small = live.length ? live.reduce((a, b) => (b.s.value < a.s.value ? b : a)) : null;
  const named = (x: { s: DonutSlice; k: number }) => `${x.s.label} ${val(x.s.value)} (${pct(shares[x.k])})`;
  const desc =
    `Donut chart, ${slices.length} slice${slices.length === 1 ? '' : 's'} of ${c.x}. Total ${val(total)}` +
    (big && small ? `; largest ${named(big)}; smallest ${named(small)}.` : '.');
  const titleId = `${uid}d-t`;
  const descId = `${uid}d-d`;
  const out: string[] = [
    `<svg class="chart dn" viewBox="0 0 160 160" width="160" height="160" role="img" aria-labelledby="${titleId} ${descId}"><title id="${titleId}">${esc(label)}</title><desc id="${descId}">${esc(desc)}</desc>`,
  ];
  if (!(total > 0)) out.push(`<circle class="dn-track" cx="${DN_C}" cy="${DN_C}" r="${(DN_OUT + DN_IN) / 2}" fill="none"/>`);
  const whole = live.length === 1;
  for (const [k, s] of slices.entries()) {
    if (!(s.value > 0)) continue;
    const { start, end } = arcs[k];
    const span = end - start;
    const tip = `<title>${esc(`${s.label}${s.rows.length > 1 ? `, ${s.rows.length} rows` : ''}: ${val(s.value)}, ${pct(shares[k])}`)}</title>`;
    if (whole || span >= 359.99) {
      out.push(`<path class="dn-s ${s.cls}" fill="currentColor" fill-rule="evenodd" d="${dnRing()}">${tip}</path>`);
      continue;
    }
    const shown = Math.max(span - DN_GAP, Math.min(span, 0.6));
    const mid = (start + end) / 2;
    out.push(`<path class="dn-s ${s.cls}" fill="currentColor" d="${dnSector(mid - shown / 2, mid + shown / 2)}">${tip}</path>`);
  }
  if (c.labels) {
    for (const [k, s] of slices.entries()) {
      // Above 8 percent of the total: a smaller slice has no room for its number.
      if (!(s.value * 100 > 8 * total)) continue;
      const mid = (arcs[k].start + arcs[k].end) / 2;
      const [x, y] = dnPoint((DN_OUT + DN_IN) / 2, mid)
        .split(',')
        .map(Number);
      out.push(`<text class="val dn-l" x="${x}" y="${f2(y + 4)}" text-anchor="middle">${pct(shares[k])}</text>`);
    }
  }
  const t = dnTotal(total, c.unit);
  currentFormat = fmtNum;
  out.push(
    `<text class="dn-t${t.size ? ` dn-t${t.size}` : ''}" x="${DN_C}" y="${DN_C + 3}" text-anchor="middle">${esc(t.text)}</text>`,
    `<text class="dn-k" x="${DN_C}" y="${DN_C + 19}" text-anchor="middle">total</text></svg>`,
  );
  const legend = `<div class="dn-lg" aria-hidden="true">${slices
    .map(
      (s, k) =>
        `<div class="dn-r"><i class="${s.cls}"></i><span class="dn-n">${esc(s.label)}</span><span class="dn-v">${esc(val(s.value))}</span><span class="dn-sh">${pct(shares[k])}</span></div>`,
    )
    .join('')}</div>`;
  const shareOf = new Map<number, string>();
  for (const [k, s] of slices.entries()) for (const i of s.rows) shareOf.set(i, s.rows.length > 1 ? 'in Other' : pct(shares[k]));
  const head = `<tr><th scope="col">${esc(c.x)}</th><th scope="col" class="n">${esc(c.y[0])}</th><th scope="col" class="n">Share</th></tr>`;
  const body = rows
    .map(
      (r, i) =>
        `<tr><th scope="row">${esc(r.label)}</th><td class="n">${esc(r.v === null ? r.cell : val(r.v))}</td><td class="n">${esc(shareOf.get(i) ?? '')}</td></tr>`,
    )
    .join('');
  const title = c.title ? `<figcaption>${inline(c.title)}</figcaption>` : '';
  return `<figure class="viz chart-fig">${title}<div class="donut">${out.join('')}${legend}</div>${dataDetails(head, body)}</figure>`;
}

/** The most points a sparkline draws: one for each pixel of its width. */
const SPARK_MAX = 64;

/**
 * The sparkline of a `kpi` (D89): the column's numbers (a cell that is not one is skipped; the last 64 when there are more), a
 * 64 by 20 polyline scaled to their range with the last point marked. Empty when fewer than two numbers remain, as when the set was redefined.
 */
export function sparkSvg(d: DataSet | undefined, column: string): string {
  const ci = d ? d.columns.indexOf(column) : -1;
  if (!d || ci < 0) return '';
  const pts = d.rows
    .flatMap((r) => {
      const v = num(r[ci]);
      return v === null ? [] : [{ v, cell: (r[ci] ?? '').trim() }];
    })
    .slice(-SPARK_MAX);
  if (pts.length < 2) return '';
  const lo = minOf(pts.map((p) => p.v));
  const hi = maxOf(pts.map((p) => p.v));
  const xy = pts.map((p, i) => {
    const x = 2 + (60 * i) / (pts.length - 1);
    const y = hi > lo ? 18 - (16 * (p.v - lo)) / (hi - lo) : 10;
    return [+x.toFixed(1), +y.toFixed(1)] as const;
  });
  const text = esc(`trend of ${column}, ${pts.length} points, ${pts[0].cell} to ${pts[pts.length - 1].cell}`);
  const [lx, ly] = xy[xy.length - 1];
  return `<svg class="spark" viewBox="0 0 64 20" width="64" height="20" role="img" aria-label="${text}"><title>${text}</title><polyline class="sp-l" fill="none" points="${xy.map(([x, y]) => `${x},${y}`).join(' ')}"/><circle class="sp-d" cx="${lx}" cy="${ly}" r="2"/></svg>`;
}
