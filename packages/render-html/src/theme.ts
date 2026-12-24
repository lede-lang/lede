// The compiler owns the design: every color is a token, redefined for dark mode.
// Categorical series colors are the validated eight-slot order from the dataviz
// reference palette (adjacent-pair CVD ΔE ≥ 8 in both modes).
import {
  FIXED_TOKENS,
  PALETTES,
  SYNTAX_COLOURS,
  SYNTAX_TOKENS,
  THEME_SERIES_MAX,
  usableAccent,
  type FontName,
  type PaletteTokens,
  type SyntaxColours,
  type ThemeName,
  type ThemeTokens,
} from '@lede-lang/core';

/**
 * Every token's declaration, in the order the stylesheet writes them. The palette tokens come from core's palette table and the
 * shared status, series and heat colours from its fixed table, so no hex value is written here (internal spec, lede-lang/meta).
 */
const GROUPS = [
  ['bg', 'surface', 'fg', 'fg2', 'muted', 'line', 'line2'],
  [
    'accent',
    'accent-tint',
    'accent-line',
    'accent-ink',
    'good',
    'good-bg',
    'bad',
    'bad-bg',
    'bad-line',
    'warn',
    'warn-bg',
    'warn-line',
    'info-bg',
  ],
  ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'cm'],
  ['h1', 'h2', 'h3', 'h4', 'h5'],
];
/** The only form a colour takes in the stylesheet. A `--theme` file is validated to it, and this refuses anything else a caller hands over. */
const HEX = /^#[0-9a-f]{6}$/;

/** The declarations of one theme: a palette, with the page's own chart colours (`series`, from the first slot) over the house ones. */
function tokens(theme: ThemeName, palette: PaletteTokens, series: readonly string[] = [], status: Record<string, string> = {}): string {
  const v: Record<string, string> = { ...palette, ...FIXED_TOKENS[theme], ...status };
  series.slice(0, THEME_SERIES_MAX).forEach((c, i) => (v[`c${i + 1}`] = c));
  const decl = (k: string): string => {
    if (!HEX.test(v[k])) throw new TypeError(`theme token ${k} is not a #rrggbb colour`);
    return `--${k}:${v[k]};`;
  };
  return `\n  ${GROUPS.map((g) => g.map(decl).join(' ')).join('\n  ')}\n  color-scheme:${theme};`;
}

/** A name's entry in a table keyed by the names a meta key takes, or the default's: the value is the writer's, so only an own key counts. */
const pick = <K extends string, V>(table: Record<K, V>, name: string | undefined, otherwise: K): V =>
  table[name !== undefined && Object.hasOwn(table, name) ? (name as K) : otherwise];

/** The system sans. Labels, tables, charts and diagrams are set in it whatever `@fonts` says, because their sizes are worked out from its widths. */
const SYSTEM = 'system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';
const CHARTER = 'Charter,"Bitstream Charter","Sitka Text",Cambria,Georgia,ui-serif,serif';
const IOWAN = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,ui-serif,serif';
const GROTESK = 'Inter,Roboto,"Helvetica Neue","Arial Nova","Nimbus Sans",Arial,sans-serif';
const SERAVEK = 'Seravek,"Gill Sans Nova",Ubuntu,Calibri,"DejaVu Sans",source-sans-pro,sans-serif';

/**
 * The typeface pairings of `@fonts` (spec section 4.3, D74): the faces of headings and figures, of running text, and of a long-form page.
 * Every face is one the reader's system has or does not; nothing is fetched.
 */
const PAIRINGS: Record<FontName, { head: string; body: string; prose: string }> = {
  editorial: { head: IOWAN, body: SYSTEM, prose: IOWAN },
  clean: { head: SYSTEM, body: SYSTEM, prose: SYSTEM },
  book: { head: CHARTER, body: CHARTER, prose: CHARTER },
  modern: { head: GROTESK, body: GROTESK, prose: GROTESK },
  humanist: { head: 'Avenir,Montserrat,Corbel,"URW Gothic",source-sans-pro,sans-serif', body: SERAVEK, prose: SERAVEK },
  slab: { head: 'Rockwell,"Rockwell Nova","Roboto Slab","DejaVu Serif","Sitka Small",serif', body: SYSTEM, prose: CHARTER },
};

/**
 * The seven syntax colours of one theme (D84), a line after its other declarations: the house values, with a brand theme's moved ones
 * over them. Only a page that highlights or numbers a fence declares them, so every other page keeps its bytes.
 */
function syntaxTokens(theme: ThemeName, moved: Partial<SyntaxColours> = {}): string {
  const v = { ...SYNTAX_COLOURS[theme], ...moved };
  for (const k of SYNTAX_TOKENS) if (!HEX.test(v[k])) throw new TypeError(`theme token ${k} is not a #rrggbb colour`);
  return `\n  ${SYNTAX_TOKENS.map((k) => `--${k}:${v[k]};`).join(' ')}`;
}
const SYNTAX_LIGHT = syntaxTokens('light');
const SYNTAX_DARK = syntaxTokens('dark');

/**
 * Highlighted and numbered code (spec §4.9), added only to a page that has such a fence. The token classes are colour and nothing
 * else, so a span never moves a character. A diff's added and removed lines are inline blocks as wide as the longest line, in the
 * status colours on their own tints, and their sign (or a context line's leading space) is a two-character gutter. A numbered
 * fence counts its `.ln` lines: the number is generated content in the padding of `<code>`, so it is never selected or copied, and a
 * wrapped line (phones, print) hangs beside it. `g3` to `g6` widen the gutter for three to six digits. Both make `<code>` a block,
 * which would set its lines closer than a plain fence's (those take the height of the `<pre>`'s own line), so it is given that height.
 */
const CODE = `/* code */
.tk-kw{color:var(--tk-kw)}.tk-str{color:var(--tk-str)}.tk-num{color:var(--tk-num)}.tk-cm{color:var(--tk-cm)}
.tk-fn,.tk-hd{color:var(--tk-fn)}.tk-ty{color:var(--tk-ty)}.tk-op{color:var(--tk-op)}.tk-pn{color:var(--fg2)}
.tk-hd{font-weight:600}
.tk-add,.tk-del{display:inline-block;min-width:100%;border-radius:3px}
.tk-add{color:var(--good);background:var(--good-bg)}.tk-del{color:var(--bad);background:var(--bad-bg)}
:is(.tk-add,.tk-del)>.tk-op,pre.code[data-lang="diff"] .tk-pn{display:inline-block;width:2ch;color:inherit}
pre.code[data-lang="diff"] code,pre.code.nums code{display:block;line-height:1.6rem}
pre.code[data-lang="diff"] code{width:max-content;min-width:100%}
pre.code.nums{--lnw:2ch}pre.code.g3{--lnw:3ch}pre.code.g4{--lnw:4ch}pre.code.g5{--lnw:5ch}pre.code.g6{--lnw:6ch}
pre.code.nums code{counter-reset:ln;padding-left:calc(var(--lnw) + 16px)}
.ln{counter-increment:ln}
.ln::before{content:counter(ln);display:inline-block;width:var(--lnw);margin:0 16px 0 calc(-16px - var(--lnw));text-align:right;color:var(--muted);-webkit-user-select:none;user-select:none}
@media (max-width:560px){pre.code[data-lang="diff"] code{width:auto}}
@media print{pre.code[data-lang="diff"] code{width:auto}}
`;

/** A brand theme's two declaration blocks, worked out once per theme object: `watch` and a server draw many pages with one. */
const BRANDS = new WeakMap<ThemeTokens, { light: string; dark: string; syntaxLight: string; syntaxDark: string }>();
function brandTokens(t: ThemeTokens): { light: string; dark: string; syntaxLight: string; syntaxDark: string } {
  let out = BRANDS.get(t);
  if (!out) {
    out = {
      light: tokens('light', t.light, t.series?.light, t.status?.light),
      dark: tokens('dark', t.dark, t.series?.dark, t.status?.dark),
      syntaxLight: syntaxTokens('light', t.syntax?.light),
      syntaxDark: syntaxTokens('dark', t.syntax?.dark),
    };
    BRANDS.set(t, out);
  }
  return out;
}

/** The question words' controls (spec §4.18). Added only to a page that has a field or an `export`, so other pages are unchanged. */
const CONTROLS = `/* question words */
[hidden]{display:none!important}
.q{display:block;min-width:0;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px 16px;font-family:var(--ui)}
fieldset.q{margin:0}
.q-t{display:block;padding:0;margin:0 0 10px;font:600 1rem/1.45 var(--ui);color:var(--fg)}
legend.q-t{float:left;width:100%}
legend.q-t+*{clear:both}
.q input[type=text],.q textarea{display:block;width:100%;min-height:44px;font:16px/1.4 var(--ui);color:var(--fg);background:var(--bg);border:1px solid var(--line2);border-radius:8px;padding:9px 12px}
.q textarea{resize:vertical}
.q-o{display:flex;align-items:center;gap:10px;min-height:44px;margin-top:8px;padding:6px 12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);cursor:pointer}
.q-o input{flex:none;width:20px;height:20px;margin:0;accent-color:var(--accent)}
.q-o:has(input:checked){border-color:var(--accent);background:var(--accent-tint)}
.q-yes:has(input:checked){border-color:var(--good);background:var(--good-bg)}
.q-no:has(input:checked){border-color:var(--bad);background:var(--bad-bg)}
.q input:focus-visible,.q textarea:focus-visible,.q-clear:focus-visible,.q-copy:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.q-clear,.q-copy{min-height:44px;padding:0 16px;font:600 14px/1 var(--ui);color:var(--fg);background:var(--surface);border:1px solid var(--line2);border-radius:8px;cursor:pointer}
.q-clear{margin-top:8px}
.q-copy{color:var(--bg);background:var(--accent);border-color:var(--accent)}
.q-x{margin:0}
.q-xt{margin-bottom:6px;font:600 12px/1.4 var(--ui);letter-spacing:.05em;text-transform:uppercase;color:var(--fg2)}
.q-xn,.q-xn2,.q-st{margin:8px 0 0;font:14px/1.5 var(--ui);color:var(--fg2)}
.q-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;margin-top:10px}
.q-bar .q-xn2,.q-bar .q-st{margin:0}
`;

/**
 * The editor words' controls (spec §4.19), after the rules above and under the same `.q` gate: added only to a page that draws one,
 * so every other page keeps its bytes. No new tokens. Activation moves nothing: the preset row keeps its box when the runtime swaps its
 * text for its button (the two share one grid cell, and the hidden text keeps its box through `visibility`), and a toggle's warning
 * shares the cell of its "Needs" note and takes its place while it shows, so a proposal that starts blocked draws the same rows.
 * The bucket's list resets are prefixed with `.q-bucket` to outrank the prose layout's `.prose li+li` and `.prose ol>li::before`.
 */
const EDITORS = `/* editor words */
.q-pr{display:flex;align-items:center;gap:10px}
.q-pr input[type=range]{flex:1 1 auto;min-width:0;height:44px;margin:0;background:transparent;accent-color:var(--accent)}
.q-pr input[type=number]{flex:none;width:5.5em;min-height:44px;font:16px/1.4 var(--ui);color:var(--fg);background:var(--bg);border:1px solid var(--line2);border-radius:8px;padding:9px 8px;text-align:right}
.q-u{flex:none;font:14px/1 var(--ui);color:var(--fg2)}
.q-toggle{display:grid}
.q-toggle>label{display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer}
.q-toggle>label input{flex:none;width:20px;height:20px;margin:0;accent-color:var(--accent)}
.q-toggle .q-t{margin:0}
.q-nd,.q-toggle .q-st{grid-area:2/1;margin:0;font:14px/1.5 var(--ui);color:var(--fg2)}
.q-toggle:has(.q-st:not(:empty)) .q-nd{visibility:hidden}
.q-toggle:has([aria-invalid=true]) .q-st{color:var(--bad)}
.q-n{font-family:var(--mono);font-variant-numeric:tabular-nums;color:var(--fg)}
.q-bk{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px;padding:0;list-style:none}
.q-bucket .q-bk li{flex:1 1 4.5rem;min-width:0;margin:0;padding:8px 12px;background:var(--bg);border:1px solid var(--line);border-radius:10px;font:600 12px/1.3 var(--ui);letter-spacing:.04em;text-transform:uppercase;color:var(--fg2);overflow-wrap:anywhere}
.q-bk .q-n{display:block;font-size:1.5rem;line-height:1.2;font-weight:600;letter-spacing:0}
.q-items{display:flex;flex-direction:column;gap:12px;margin:0;padding:0;list-style:none}
.q-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 16px;align-items:center}
.q-bucket .q-items>li{margin:0;min-height:44px}
.q-bucket .q-items>li::before{top:10px}
.q-il{display:flex;align-items:center;min-height:44px;font:15px/1.45 var(--ui);overflow-wrap:anywhere}
.q-seg{display:flex;flex-wrap:wrap;gap:6px}
.q-seg label{display:flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border:1px solid var(--line);border-radius:999px;background:var(--bg);font:14px/1.2 var(--ui);cursor:pointer;transition:background-color .12s,border-color .12s}
.q-seg label:has(input:checked){border-color:var(--accent);background:var(--accent-tint)}
.q-seg input{flex:none;width:16px;height:16px;margin:0;accent-color:var(--accent)}
.q-tpl{margin:0}
.q-tpl pre.code{background:var(--bg)}
.q-cnt{margin:8px 0 0;font:14px/1.5 var(--ui);color:var(--fg2)}
.q-preset{display:grid}
.q-preset>*{grid-area:1/1}
.q-pre{align-self:start;justify-self:start;min-height:44px;padding:0 16px;font:600 14px/1 var(--ui);color:var(--fg);background:var(--surface);border:1px solid var(--accent-line);border-radius:8px;cursor:pointer}
.q-pre:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.q-pv{display:flex;align-items:center;min-height:44px;font:14px/1.5 var(--ui);color:var(--fg2);overflow-wrap:anywhere}
.q-pv[hidden]{display:flex!important;visibility:hidden}
@media (max-width:30em){.q-item{grid-template-columns:minmax(0,1fr)}}
@media (prefers-reduced-motion:reduce){.q-seg label{transition:none}}
`;

/**
 * The rules of a dashboard page (`<main class="doc dash">`, D80), added to the stylesheet of such a page only, so every other page's
 * sheet is unchanged. A `grid` keeps as many columns as it names while each cell is at least 420px wide (the gap is 16px); below
 * that it has as many as fit, down to one, so a cell is never narrower than a chart needs. The cap is the cell width of the
 * written count: `max(420px, (100% - gaps) / --cols)` is a track floor that is the share itself when the share is 420px or more,
 * so no more than `--cols` tracks fit. `min(420px, 100%)` lets a container narrower than 420px hold one track.
 */
const DASH_RULES = `.doc.dash .lgrid{grid-template-columns:repeat(auto-fit,minmax(max(min(420px,100%),calc((100% - 16px * (var(--cols) - 1)) / var(--cols))),1fr))}
`;

/**
 * The decision card's rules (spec §4.20), added only to a page that holds a decision, so every other page keeps its bytes. No new tokens:
 * the status chip is the existing `.pill` (`good`, `warn`, and `neutral` for deferred, the grey: the base `.pill`, `--fg2` on `--info-bg`, as the `.t-neutral` edge tone reads it), the date is the existing
 * `.chip`. The list rules are prefixed `.decision` to outrank the prose layout's `.prose li+li`. Nothing here is the only carrier of a
 * state: the status and each verdict are words in the markup, and a rejected label is struck through as well as coloured.
 */
const DECISIONS = `/* decision blocks */
.decision{display:flex;flex-direction:column;gap:10px;min-width:0;padding:16px 18px;background:var(--surface);border:1px solid var(--line);border-radius:12px;font:15px/1.5 var(--ui);color:var(--fg)}
.decision>*{margin:0}
.dc-h{display:flex;flex-direction:column;gap:8px}
.dc-h>*{margin:0}
.dc-q{font:600 1.18rem/1.3 var(--head);text-wrap:balance;overflow-wrap:anywhere}
.dc-s{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
.dc-s .chip{min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}
.dc-l{margin-top:4px;font:700 11px/1.3 var(--ui);letter-spacing:.09em;text-transform:uppercase;color:var(--fg2)}
.decision ul.dc-opts,.decision ul.dc-qa{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.decision .dc-opts>li,.decision .dc-qa>li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;min-width:0;margin:0;padding:10px 12px;background:var(--bg);border:1px solid var(--line);border-radius:8px}
.decision .dc-opts>li.chosen{border-color:var(--good);box-shadow:inset 4px 0 0 var(--good)}
.dc-ol,.dc-qt{min-width:0;font-weight:600;overflow-wrap:anywhere}
.dc-opts>li.rejected .dc-ol{color:var(--fg2);text-decoration:line-through;text-decoration-thickness:1.5px}
.dc-w,.dc-a{flex:1 1 100%;min-width:0;font-size:14px;color:var(--fg2);overflow-wrap:anywhere}
.dc-al{font:700 11px/1.3 var(--ui);letter-spacing:.09em;text-transform:uppercase;margin-right:4px}
.decision .dc-roles{display:flex;flex-wrap:wrap;gap:6px 20px;margin:2px 0 0;padding-top:12px;border-top:1px solid var(--line)}
.dc-roles>div{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 6px;min-width:0}
.dc-roles dt{font:700 11px/1.3 var(--ui);letter-spacing:.09em;text-transform:uppercase;color:var(--fg2)}
.dc-roles dd{margin:0;min-width:0;font-weight:600;overflow-wrap:anywhere}
@media (max-width:560px){.decision{padding:14px 16px}}
@media print{.decision{break-inside:avoid}}
`;

/**
 * The rules of a `chart donut` and of a kpi sparkline (D89), added only to a page that draws one. The ring is 160px, or 200px on a
 * phone, and the legend sits beside it when the figure is wide enough for both and under it when not. A tile with a sparkline sets its
 * value in a box of its own that takes the room the sparkline leaves, so the value is sized to that and never runs under the drawing;
 * a value too long to stay readable beside it puts the drawing on the next line.
 */
const SHAPES = `/* donut and sparkline */
.donut{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:12px 28px;min-width:0}
.chart.dn{flex:none;width:160px;height:160px}
.dn-lg{flex:1 1 220px;min-width:0;max-width:24rem;display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:baseline;gap:6px 10px;font-size:14px;line-height:1.35;color:var(--fg2)}
.dn-r{display:contents}
.dn-lg i{width:10px;height:10px;border-radius:2px;background:currentColor;align-self:center;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.dn-n{min-width:0;color:var(--fg);overflow-wrap:anywhere}
.dn-v,.dn-sh{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.dn-sh{min-width:3.6em;font-weight:600;color:var(--fg)}
.chart .dn-s{stroke:none}
.chart .dn-t{font:600 22px var(--head);fill:var(--fg);font-variant-numeric:tabular-nums lining-nums}
.chart .dn-t1{font-size:18px} .chart .dn-t2{font-size:15px} .chart .dn-t3{font-size:12px}
.chart .dn-k{font-size:12px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;fill:var(--fg2)}
.chart .dn-track{stroke:var(--line);stroke-width:28}
@media (max-width:560px){.chart.dn{width:200px;height:200px} .donut{gap:12px} .dn-lg{flex-basis:100%}}
.kr{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;min-width:0}
.kvw{flex:1 1 min(calc(var(--kvn,1) * .67rem),9rem);min-width:0;container-type:inline-size}
.kvw>.kv{display:block}
.spark{flex:none;width:64px;height:20px;overflow:visible}
.spark .sp-l{fill:none;stroke:var(--accent);stroke-width:1.5;stroke-linejoin:round;stroke-linecap:round}
.spark .sp-d{fill:var(--accent)}
.kpi.hero .kr{align-self:stretch;flex-direction:column;gap:6px}
.kpi.hero .kvw{flex:none;width:100%}
`;

/** A table on a phone, or in a card as narrow as one: tighter cells, and a stacked table's rows as small cards. */
const NARROW_TABLE = `  table.lt{font-size:13px} table.lt th,table.lt td{padding:8px 7px}
  table.lt thead th{font-size:10.5px;letter-spacing:.04em;white-space:normal;vertical-align:bottom}
  table.lt tbody th{min-width:0}
  table.lt.tight{font-size:12px} table.lt.tight th,table.lt.tight td{padding:7px 5px} table.lt.tight thead th{font-size:10px;letter-spacing:.02em}
  table.lt.stack td:empty{display:none}
  .tbl.stack{background:none;border:0;border-radius:0;overflow:visible}
  table.stack,table.stack tbody,table.stack caption{display:block}
  table.stack caption{padding:0 0 8px;border:0}
  table.stack thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  table.stack tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:14px;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:0 14px 10px;margin-bottom:8px}
  table.stack tr:last-child{margin-bottom:0}
  table.stack tr.hl{background:var(--hl-bg);box-shadow:inset 3px 0 0 var(--hl-edge)}
  table.stack tr.hl>:first-child{box-shadow:none}
  table.lt.stack tbody th{grid-column:1/-1;display:block;text-align:start;font-size:14.5px;padding:10px 0 8px;border-bottom:1px solid var(--line);position:static;background:none;white-space:normal}
  table.lt.stack td{display:block;padding:8px 0 0;border:0;text-align:start;white-space:normal;min-width:0;background:none;font-size:14px}
  table.lt.stack td.w{grid-column:1/-1}
  table.stack.trio tr{grid-template-columns:repeat(3,minmax(0,1fr));column-gap:10px}
  table.stack td::before{content:attr(data-label);display:block;font:600 10.5px/1.3 var(--ui);letter-spacing:.05em;text-transform:uppercase;color:var(--fg2);margin-bottom:2px}`;

/**
 * The contents bar (D70), added only to a page that has one. It spans the page and holds its links to the text column, so a wide figure
 * scrolls under all of it. Sticky, it is one line of a known height, which anchors clear; on a phone it is always the static strip.
 */
const BAR = `/* contents bar */
.doc>.bar{position:relative;grid-column:1/-1;display:grid;grid-template-columns:subgrid;background:var(--bg);border-block-end:1px solid var(--line);font:500 14px/1.4 var(--ui)}
.bar>ul{grid-column:2;min-width:0;display:flex;flex-wrap:wrap;gap:0 18px;margin:0;padding:0;list-style:none}
.bar li,.prose .bar li{margin:0}
.bar a{display:flex;align-items:center;min-height:40px;color:var(--fg2);text-decoration:none} .bar a:hover{color:var(--accent);text-decoration:underline}
.bar .skip{position:absolute;inset:0 auto auto 0;z-index:1;padding:0 14px;background:var(--bg);color:var(--accent)}
.bar .skip:not(:focus){width:1px;height:1px;min-height:0;padding:0;overflow:hidden;clip-path:inset(50%)}
#contents-end{position:absolute;bottom:0}
.mast+.bar{margin-top:0}
.bar+h2,.prose .bar+h2{border-top:0;padding-top:0;margin-top:12px} .bar+h2::before{display:none}
@media (max-width:560px){.bar a{min-height:36px}}
@media (min-width:561px){.doc>.bar.sticky{position:sticky;top:0;z-index:2} html:has(.bar.sticky){scroll-padding-top:56px}}
@media print{.bar{display:none!important}}
`;

/** A page in a language written from right to left. Drawings and code keep their own direction: their words still read right to left. */
const RIGHT_TO_LEFT = `/* right to left */
body{direction:rtl}
.chart,.dg,.spark,pre.code,code{direction:ltr} pre.code{text-align:left}
/* a value is read in its own direction, so its sign and unit stay on their side of the number */
.kv,.kd{unicode-bidi:plaintext;text-align:right} td.n{unicode-bidi:plaintext;text-align:left}
`;

/**
 * The page stylesheet. `tokens` is an operator's validated brand theme (`--theme`, D80): its palette and chart colours replace the
 * house ones in both themes, and the page's own `accent` is not used (the caller leaves it out).
 */
export function css(opts: {
  accent?: string;
  theme?: string;
  /** A dashboard page (`layoutClass`, `@width wide` included): the 64rem column and the dashboard rules. */
  dash?: boolean;
  controls?: boolean;
  editors?: boolean;
  /** A page that holds a decision block: the card's rules. */
  decisions?: boolean;
  /** A page that highlights or numbers a code fence: the syntax colours and the code rules. */
  code?: boolean;
  /** A page that holds a `chart donut` or a kpi with a sparkline (D89): their rules. */
  shapes?: boolean;
  /** A page with a contents bar (D70): its rules. */
  bar?: boolean;
  /** The page's `@fonts` and `@palette` (D74). A name that is not one of theirs is the default, as the parser's warning says. */
  fonts?: string;
  palette?: string;
  /** The page's language is written from right to left. */
  rtl?: boolean;
  tokens?: ThemeTokens;
}): string {
  // Only a hex color that passes AA text contrast reaches the stylesheet (D49, D77); the parser warns on the rest.
  const picked = usableAccent(opts.accent, opts.theme, opts.palette);
  const accent = picked ? `--accent:${picked};--accent-ink:${picked};` : '';
  const palette = pick(PALETTES, opts.palette, 'paper');
  const face = pick(PAIRINGS, opts.fonts, 'editorial');
  const set = opts.tokens
    ? brandTokens(opts.tokens)
    : { light: tokens('light', palette.light), dark: tokens('dark', palette.dark), syntaxLight: SYNTAX_LIGHT, syntaxDark: SYNTAX_DARK };
  const LIGHT = opts.code ? set.light + set.syntaxLight : set.light;
  const DARK = opts.code ? set.dark + set.syntaxDark : set.dark;
  const forced =
    opts.theme === 'dark'
      ? `:root{${DARK}}`
      : opts.theme === 'light'
        ? `:root{${LIGHT}}`
        : `:root{${LIGHT}}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){${DARK}}}
:root[data-theme="dark"]{${DARK}}`;
  // Paper is white whatever the device or `@theme` says, so print takes the light tokens (`:root:root` ties the dark rules
  // above on specificity and comes after them). The page's accent goes with them unless it was checked against the dark theme
  // only (`@theme dark`), where the house accent prints.
  const PRINT = `:root:root{${LIGHT}${opts.theme === 'dark' ? '' : accent}}
body{background:#fff} .chart-narrow{display:none!important} .chart-wide{display:block!important} details.data{display:none}
figure.viz,.kpi,.card,.note,blockquote,tr{break-inside:avoid} h1,h2,h3,h4{break-after:avoid}
pre.code code{white-space:pre-wrap;overflow-wrap:anywhere}
.scroll{overflow:visible} td:not(.n){white-space:normal;overflow-wrap:anywhere}
.legend i,.pill,.pill::before,.kbar,.kbar>i,.bl-b,.cb i,.cb i::before,.cb b,.heat-legend i,table.lt td,.box-c,ol.steps>li>.n,ul.marks>li::before{-webkit-print-color-adjust:exact;print-color-adjust:exact}
table.lt{font-size:12px} table.lt th,table.lt td,table.lt.tight th,table.lt.tight td{padding-inline:6px} table.lt tbody th{min-width:0}
details:not(.data)::details-content{content-visibility:visible;block-size:auto}`;
  const col = opts.dash ? '64rem' : '46rem';
  return `${forced}
:root{${accent}
  --head:${face.head};--body:${face.body};--prose:${face.prose};
  --ui:${SYSTEM};
  --mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-padding-top:12px}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 var(--body);
  padding:0 max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left))}
.doc{--col:${col};display:grid;grid-template-columns:minmax(0,1fr) min(var(--col),100%) minmax(0,1fr);row-gap:16px;padding:48px 0 80px}
/* no weight of its own, so the margins headings ask for below hold */
:where(.doc)>*{margin:0}
.doc>*{grid-column:2;min-width:0}
.doc>.wide{grid-column:1/-1;width:100%;max-width:64rem;justify-self:center}
h1,h2,h3,h4{font-family:var(--head);line-height:1.18;text-wrap:balance;margin:0;font-weight:600;color:var(--fg)}
h1{font-size:2.5rem;letter-spacing:-.015em;line-height:1.1}
h2{font-size:1.5rem;margin-top:28px;padding-top:18px;border-top:1px solid var(--line);position:relative}
h2::before{content:"";position:absolute;top:-1px;inset-inline-start:0;width:40px;height:3px;background:var(--accent)}
h1+h2,.mast+h2{border-top:0;padding-top:0;margin-top:12px}
h1+h2::before,.mast+h2::before{display:none}
h3{font-size:1.18rem;margin-top:10px}
:is(h2,h3,h4):target{color:var(--accent-ink)}
h4{font-size:1rem;margin-top:4px}
.mast{display:flex;flex-direction:column;gap:10px;padding-bottom:6px}
.mast+*{margin-top:8px}
.subtitle{font-size:1.2rem;line-height:1.45;color:var(--fg2);margin:0;text-wrap:balance}
.byline{font-size:14px;line-height:1.5;color:var(--fg2);margin:2px 0 0}
.by-n{color:var(--fg);font-weight:500}
.by-s{color:var(--muted)} .byline time{white-space:nowrap}
.facts{display:flex;flex-wrap:wrap;gap:6px 24px;margin:2px 0 0;font:14px/1.5 var(--ui);color:var(--fg)}
.facts>div{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 8px;min-width:0}
.facts dt{font:600 11.5px/1.5 var(--ui);letter-spacing:.07em;text-transform:uppercase;color:var(--muted)}
.facts dd{margin:0;min-width:0;overflow-wrap:anywhere} .facts time{white-space:nowrap}
.lead{font-size:1.15rem;line-height:1.6;color:var(--fg2)}
p{text-wrap:pretty;orphans:2;widows:2}
ul,ol{padding-inline-start:1.4em} li+li{margin-top:5px} li::marker{color:var(--muted)}
ul.tasks{list-style:none;padding-inline-start:0}
li.t{display:grid;grid-template-columns:14px minmax(0,1fr);column-gap:10px;align-items:baseline}
li.t>.sub{grid-column:2}
ul.tasks>li:not(.t){padding-inline-start:24px}
.box-c{flex:none;display:inline-block;width:14px;height:14px;border:1px solid var(--line2);border-radius:3px;transform:translateY(2px);position:relative;background:var(--surface)}
.box-c.on{background:var(--accent);border-color:var(--accent)}
.box-c.on::after{content:"";position:absolute;left:4px;top:1px;width:4px;height:8px;border:solid var(--surface);border-width:0 2px 2px 0;transform:rotate(45deg)}
.box-c.on+span{color:var(--fg2)}
ul.marks{list-style:none;padding-inline-start:0}
ul.marks>li{position:relative;padding-inline-start:26px}
ul.marks>li.yes::before,ul.marks>li.no::before{position:absolute;inset-inline-start:0;top:.2em;width:17px;height:17px;border-radius:50%;font:700 11px/17px var(--ui);text-align:center}
ul.marks>li.yes::before{content:"✓";color:var(--good);background:var(--good-bg)}
ul.marks>li.no::before{content:"✕";color:var(--bad);background:var(--bad-bg);font-size:10px}
ul.marks>li:not(.yes):not(.no)::before{content:"";position:absolute;inset-inline-start:6px;top:.62em;width:5px;height:5px;border-radius:50%;background:var(--muted)}
ul.sub,ol.sub{margin:6px 0 2px}
ul.sub>li+li{margin-top:3px}
ul.sub{list-style:none;padding-inline-start:18px}
ul.sub>li{position:relative}
ul.sub>li::before{content:"";position:absolute;inset-inline-start:-14px;top:.78em;width:7px;height:1.5px;background:var(--muted)}
ul.sub.tasks{padding-inline-start:0} ul.sub.tasks>li::before{display:none}
a{color:var(--accent);text-underline-offset:2px} a:focus-visible,[tabindex]:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:2px}
code{font:.88em var(--mono);background:var(--surface);border:1px solid var(--line);border-radius:4px;padding:.05em .3em;overflow-wrap:anywhere}
hr{border:0;border-top:1px solid var(--line);width:100%;margin:8px 0}
blockquote{position:relative;padding:4px 0;padding-inline-start:44px;color:var(--fg)}
blockquote::before{content:"\\201C";position:absolute;inset-inline-start:0;top:-4px;font:700 3.6rem/1 var(--head);color:var(--accent)}
blockquote p{margin:0;font:italic 1.3rem/1.45 var(--head);text-wrap:pretty}
blockquote cite{display:block;font:600 13px/1.4 var(--ui);font-style:normal;color:var(--fg2);margin-top:10px;letter-spacing:.01em}
.note{background:var(--accent-tint);border:1px solid var(--accent-line);border-inline-start:3px solid var(--accent);border-radius:8px;padding:12px 16px}
.note b.nl{display:block;font:700 11px/1.4 var(--ui);letter-spacing:.09em;text-transform:uppercase;color:var(--accent-ink);margin-bottom:3px}
.note .nt{display:block;font-weight:650;margin-bottom:2px}
.note.warn{background:var(--warn-bg);border-color:var(--warn-line);border-inline-start-color:var(--warn)}
.note.warn b.nl{color:var(--warn)}
.note.danger{background:var(--bad-bg);border-color:var(--bad-line);border-inline-start-color:var(--bad)}
.note.danger b.nl{color:var(--bad)}
.note.good{background:var(--good-bg);border-color:color-mix(in srgb,var(--good) 35%,var(--surface));border-inline-start-color:var(--good)}
.note.good b.nl{color:var(--good)}
.pill{display:inline-block;font-size:12.5px;font-weight:600;line-height:1.4;padding-block:1px;padding-inline:18px 8px;border-radius:999px;position:relative;white-space:nowrap;background:var(--info-bg);color:var(--fg2)}
.pill::before{content:"";position:absolute;inset-inline-start:7px;top:50%;width:6px;height:6px;margin-top:-3px;border-radius:50%;background:currentColor}
.pill.good{background:var(--good-bg);color:var(--good)} .pill.warn{background:var(--warn-bg);color:var(--warn)} .pill.bad{background:var(--bad-bg);color:var(--bad)}
.pill.info{background:var(--accent-tint);color:var(--accent-ink)}
.pill strong{font-weight:inherit}
ol{list-style:none;padding-inline-start:0;counter-reset:step}
ol>li{counter-increment:step;position:relative;padding-inline-start:38px;min-height:24px}
ol>li::before{content:counter(step);position:absolute;inset-inline-start:0;top:1px;width:24px;height:24px;border-radius:50%;border:1px solid var(--line2);font:600 12px/22px var(--mono);text-align:center;color:var(--fg2);background:var(--surface)}
ol>li+li{margin-top:10px}
ol.sub{counter-reset:sub;margin-top:8px}
ol.sub>li{counter-increment:sub;padding-inline-start:34px;min-height:0}
ol.sub>li+li{margin-top:4px}
ol.sub>li::before{content:counter(step) "." counter(sub);width:auto;height:auto;border:0;border-radius:0;background:none;font:500 12.5px/1.3 var(--mono);top:.25em;text-align:start;color:var(--muted)}
ol.sub.alpha>li::before{content:counter(sub,lower-alpha) "."}
ol.sub.tasks>li{padding-inline-start:0} ol.sub.tasks>li::before{display:none}
pre.code{position:relative;background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:14px 16px;overflow-x:auto;margin:0}
pre.code[data-lang]{padding-top:32px}
pre.code[data-lang]::before{content:attr(data-lang);position:absolute;top:10px;left:16px;font:600 10.5px/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
pre.code code{background:none;border:0;padding:0;font-size:13px;line-height:1.6;white-space:pre;overflow-wrap:normal}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr));gap:12px}
.kpi{display:flex;flex-direction:column;gap:5px;padding:14px 16px 15px;background:var(--surface);border:1px solid var(--line);border-radius:10px;min-width:0}
.kl{font:600 11.5px/1.35 var(--ui);letter-spacing:.07em;text-transform:uppercase;color:var(--fg2)}
.kv{font:600 2.1rem/1.08 var(--head);font-variant-numeric:tabular-nums lining-nums;letter-spacing:-.01em;overflow-wrap:anywhere;color:var(--fg)}
.kv.good{color:var(--good)} .kv.bad{color:var(--bad)}
.kd{font:600 13px/1.3 var(--ui);font-variant-numeric:tabular-nums;color:var(--fg2);align-self:flex-start}
.kd.good{color:var(--good)} .kd.bad{color:var(--bad)}
.kn{font-size:13px;line-height:1.4;color:var(--fg2)}
.kpis.solo{display:block}
.kpi.hero{align-items:center;text-align:center;gap:8px;padding:36px 24px 34px;border-radius:14px}
.kpi.hero .kl{font-size:13px;letter-spacing:.1em}
.kpi.hero .kv{font-size:clamp(4rem,13vw,7rem);line-height:.95;letter-spacing:-.03em;margin:6px 0 4px}
.kpi.hero .kd{align-self:center;font-size:15px;padding:3px 10px;border-radius:999px;background:var(--info-bg)}
.kpi.hero .kd.good{background:var(--good-bg)} .kpi.hero .kd.bad{background:var(--bad-bg)}
.kpi.hero .kn{font-size:15px;max-width:36rem}
.card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:18px 20px;min-width:0;display:flex;flex-direction:column;gap:10px}
.card>*{margin:0}
.card>h2,.card>h3,.card>h4{border:0;padding:0;margin:0;font-size:1.12rem;line-height:1.3}
.card>h2::before{display:none}
.cards{display:grid;gap:14px;align-items:stretch}
.cards.n2{grid-template-columns:repeat(2,minmax(0,1fr))}
.cards.n3{grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))}
.cl{font:700 11px/1.3 var(--ui);letter-spacing:.09em;text-transform:uppercase;color:var(--fg2);margin-top:4px}
.cl.yes{color:var(--good)} .cl.no{color:var(--bad)}
.card.pc{border-top:3px solid var(--good)} .card.pc.no{border-top-color:var(--bad)}
.card.pc>:first-child{color:var(--good)} .card.pc.no>:first-child{color:var(--bad)}
.faqs{display:flex;flex-direction:column;gap:12px;margin-top:4px}
.card.faq{padding:18px 22px 20px;gap:8px}
.card.faq>h2,.card.faq>h3{font-size:1.15rem}
.card .note{padding:10px 14px}
.card.set ul.marks>li.yes,.card.set ul.marks>li.no{padding:8px 12px;padding-inline-start:38px;border-radius:7px;background:var(--good-bg)}
.card.set ul.marks>li.no{background:var(--bad-bg)}
.card.set ul.marks>li.yes::before,.card.set ul.marks>li.no::before{inset-inline-start:12px;top:calc(8px + .2em);background:var(--surface)}
.card.set ul.marks>li+li{margin-top:6px}
.prose{font:1.125rem/1.72 var(--prose);--col:37rem}
.prose h2{font-size:1.55rem;margin-top:36px;padding-top:0;border-top:0}
.prose h2::before{display:none}
.prose h3{font-size:1.22rem;margin-top:20px}
.prose h2+*,.prose h3+*{margin-top:-4px}
.prose .byline,.prose .subtitle{font-family:var(--body)}
.prose .mast{padding-bottom:22px;margin-bottom:8px;border-bottom:1px solid var(--line)}
.prose .mast+h2{margin-top:20px}
.prose .lead{font-size:1.32rem;line-height:1.55;color:var(--fg)}
.prose blockquote{margin:16px 0;padding:22px 0 20px;border-top:2px solid var(--fg);border-bottom:1px solid var(--line)}
.prose blockquote::before{position:static;display:block;height:.5em;margin-bottom:2px;font-size:4.2rem;line-height:1}
.prose blockquote p{font-size:1.6rem;line-height:1.32;letter-spacing:-.005em}
.prose .note{font-family:var(--body);font-size:1rem;line-height:1.6}
.prose li+li{margin-top:8px}
.prose ol>li::before{top:4px}
@media (max-width:560px){
  .mast{gap:8px} .subtitle{font-size:1.08rem} .doc>h2{margin-top:20px;padding-top:14px}
  .cards.n2{grid-template-columns:minmax(0,1fr)} .card{padding:14px 16px;gap:8px} .cards,.faqs{gap:10px}
  blockquote{padding-left:36px} blockquote::before{font-size:3rem}
  .kpis:not(.solo){grid-template-columns:repeat(2,minmax(0,1fr))} .kpis>.kpi:last-child:nth-child(odd){grid-column:1/-1}
  .kpi{padding:12px 14px} .kpi.hero{padding:28px 18px 26px}
  .lead{font-size:1.06rem} pre.code code{white-space:pre-wrap;overflow-wrap:anywhere}
  .prose{font-size:1.0625rem} .prose .lead{font-size:1.2rem} .prose blockquote{padding-inline-start:0} .prose blockquote p{font-size:1.35rem}}
.viz{display:flex;flex-direction:column;gap:8px;min-width:0;margin:0}
.chart-fig,.dg-fig{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:16px}
@media (max-width:560px){.chart-fig,.dg-fig{padding:12px 8px}}
figcaption{font:600 14px/1.35 var(--ui);color:var(--fg);text-wrap:balance}
.scroll{overflow-x:auto;min-width:0;-webkit-overflow-scrolling:touch}
.chart{display:block;width:100%;height:auto;overflow:visible}
.chart-narrow{display:none}
@media (max-width:560px){.chart-wide{display:none}.chart-narrow{display:block}}
.chart .grid{stroke:var(--line);stroke-width:1;shape-rendering:crispEdges}
.chart .grid.zero{stroke:var(--line2)}
.chart text{font-family:var(--ui);font-size:12px;fill:var(--muted)}
.chart .cat,.chart .end{fill:var(--fg2)}
.chart .val{fill:var(--fg);font-variant-numeric:tabular-nums;paint-order:stroke;stroke:var(--surface);stroke-width:3px;stroke-linejoin:round}
.chart .line{stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.chart .ln2{stroke-dasharray:7 4}.chart .ln3{stroke-dasharray:1.5 4.5}.chart .ln4{stroke-dasharray:10 4 1.5 4}
.chart .area{opacity:.16}
.chart .dot{stroke:var(--surface);stroke-width:2}
.chart .pt{stroke:var(--surface);stroke-width:1.5}
.chart .target{stroke:var(--fg2);stroke-width:1.25;stroke-dasharray:5 4}
.chart .target-l{fill:var(--fg2);font-size:12px;font-weight:600;paint-order:stroke;stroke:var(--surface);stroke-width:4px}
.chart .hit{fill:transparent}
.chart .hit:hover{fill:var(--fg);fill-opacity:.08}
.c1{color:var(--c1)}.c2{color:var(--c2)}.c3{color:var(--c3)}.c4{color:var(--c4)}.c5{color:var(--c5)}.c6{color:var(--c6)}.c7{color:var(--c7)}.c8{color:var(--c8)}.cm{color:var(--cm)}
.legend{display:flex;gap:4px 16px;flex-wrap:wrap;font-size:13px;color:var(--fg2)}
.legend span{display:inline-flex;align-items:center;gap:6px}
.legend i{width:10px;height:10px;border-radius:2px;background:currentColor}
.legend i:is(.ln2,.ln3,.ln4){width:22px;height:3px;border-radius:0}
.legend i.ln2{background:repeating-linear-gradient(90deg,currentColor 0 6px,transparent 6px 8px)}
.legend i.ln3{background:repeating-linear-gradient(90deg,currentColor 0 2px,transparent 2px 5px)}
.legend i.ln4{background:repeating-linear-gradient(90deg,currentColor 0 7px,transparent 7px 9px,currentColor 9px 11px,transparent 11px 13px)}
details.data summary{cursor:pointer;font:12px var(--mono);color:var(--muted);width:max-content}
details.data table{margin-top:8px}
table{font-family:var(--ui);border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}
caption{text-align:start;font:600 14px/1.35 var(--ui);color:var(--fg);padding-bottom:8px}
th{text-align:start;font-weight:600;color:var(--fg2);font-size:12px;letter-spacing:.04em;text-transform:uppercase;border-bottom:1px solid var(--fg2);padding:6px 0;padding-inline-end:12px}
tbody th{text-transform:none;letter-spacing:0;font-size:14px;color:var(--fg);border-bottom:1px solid var(--line);font-weight:500}
td{border-bottom:1px solid var(--line);padding:8px 0;padding-inline-end:12px;vertical-align:top}
td.n,th.n{text-align:end;white-space:nowrap} td.nw{white-space:nowrap}
td:last-child,th:last-child{padding-inline-end:0}
.tbl{background:var(--surface);border:1px solid var(--line);border-radius:10px}
table.lt caption{padding:12px 16px 10px;border-bottom:1px solid var(--line)}
table.lt th,table.lt td{padding:10px 14px;vertical-align:middle}
table.lt thead th{background:var(--info-bg);border-bottom:1px solid var(--line);padding-top:9px;padding-bottom:9px;font-size:11.5px;letter-spacing:.06em}
table.lt tbody tr:last-child>*{border-bottom:0}
table.lt tbody th{font-weight:600;white-space:normal;min-width:7rem}
table.lt.rh tbody th,table.lt.rh thead th:first-child{position:sticky;inset-inline-start:0;z-index:1;background:var(--hl-bg,var(--surface))}
table.lt.rh thead th:first-child{background:var(--info-bg)}
table.lt tr.hl>*{background:var(--hl-bg)}
table.lt tr.hl>:first-child{box-shadow:inset 3px 0 0 var(--hl-edge)}
table.lt tr.hl.pick{--hl-bg:var(--accent-tint);--hl-edge:var(--accent)}
table.lt tr.hl.pick strong{color:var(--accent-ink)}
table.lt tr.hl.bad{--hl-bg:var(--bad-bg);--hl-edge:var(--bad)}
table.lt tr.hl.warn{--hl-bg:var(--warn-bg);--hl-edge:var(--warn)}
@media (max-width:520px){
${NARROW_TABLE}
}
.lgrid{display:grid;gap:16px;grid-template-columns:repeat(var(--cols),minmax(0,1fr));align-items:start}
@media (max-width:720px){.lgrid{grid-template-columns:minmax(0,1fr)}}
.lgrid>*{margin:0;min-width:0}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
img{max-width:100%;height:auto;border-radius:6px;display:block}
figure.img{margin:0;display:flex;flex-direction:column;gap:8px}
figure.img figcaption{font:14px/1.4 var(--ui);color:var(--muted)}
.img-blocked{border:1px dashed var(--line2);border-radius:6px;padding:16px;color:var(--muted);font-size:14px}
.dg-fig .scroll{padding-bottom:4px}
.dg-fig{justify-self:center;width:100%;max-width:min(var(--w),100%)}
.doc>.wide.dg-fig{max-width:min(var(--w),64rem)}
@media (max-width:560px){.dg-fig,.doc>.wide.dg-fig{max-width:min(var(--wv,var(--w)),100%)}}
.dg-wrap{margin:0 auto;min-width:var(--minw)}
.dg-v{display:none;max-width:var(--wv);margin:0 auto}
@media (max-width:560px){.dg-h{display:none}.dg-v{display:block}.dg-wrap{min-width:var(--minwv,var(--minw))}}
.dg{display:block;width:100%;height:auto}
.dg text{font-family:var(--ui)}
.dg .grp{fill:none;stroke:var(--line2);stroke-width:1;stroke-dasharray:4 3}
.dg .glabel{font:600 11px var(--ui);fill:var(--muted)}
.dg .edge{fill:none;stroke:var(--muted);stroke-width:1.25}
.dg .edge.dash{stroke-dasharray:5 4}
.dg .edge.hot{stroke:var(--accent);stroke-width:1.5}
.dg .ah{fill:var(--muted)}
.dg .lmask{fill:var(--surface)}
.dg .elabel{font:500 11px var(--ui);fill:var(--fg2)}
.dg .box{fill:var(--surface);stroke:var(--line2);stroke-width:1}
.dg .name{font-size:13px;font-weight:600;fill:var(--fg)}
.dg .sub{font:10px var(--mono);fill:var(--muted)}
.dg .tag{fill:none;stroke:var(--line2);stroke-width:1}
.dg .tagt{font:600 9px var(--mono);letter-spacing:.06em;fill:var(--muted)}
.dg .node.focus .box{fill:var(--accent-tint);stroke:var(--accent);stroke-width:1.5}
.dg .node.focus .tag{stroke:var(--accent)} .dg .node.focus .tagt{fill:var(--accent)}
.dg .node.k-ext .box,.dg .node.k-external .box{stroke-dasharray:4 3}
.dg .node.k-user .box,.dg .node.k-client .box,.dg .node.k-actor .box{fill:var(--bg)}
.dg .life{stroke:var(--line2);stroke-width:1;stroke-dasharray:2 4}
.dg .seqn{font:10px var(--mono);fill:var(--muted)}
.dg .note-box{fill:var(--warn-bg);stroke:var(--warn-line);stroke-width:1}
.dg .note-t{font-size:11px;fill:var(--fg)}
@media (max-width:560px){h1{font-size:1.9rem} h2{font-size:1.3rem} .doc{padding-top:24px} .kv{font-size:1.6rem}}
@media print{${PRINT}}
/* stream-a: chart event markers */
.chart .mk-rule{stroke:var(--muted);stroke-width:1;shape-rendering:crispEdges}
.chart .mk-pole{stroke:var(--fg2);stroke-width:2}
.chart .mk-dot{fill:var(--muted)}
.chart .mk-band{fill:var(--fg);fill-opacity:.05}
.chart .mk-flag{fill:var(--info-bg);stroke:var(--line2);stroke-width:1}
.chart .mk-t{fill:var(--fg);font-size:12px;font-weight:600}
.chart .mk-hit{fill:transparent}
.chart .tick.mk-x{fill:var(--fg);font-weight:600}
/* end stream-a */
/* stream-b */
.dg .node.dec .box{fill:var(--warn-bg);stroke:color-mix(in srgb,var(--warn) 55%,var(--surface));stroke-width:1.25}
.dg .node.dec.focus .box{fill:var(--accent-tint);stroke:var(--accent);stroke-width:1.5}
.dg .elabel.ans{font-weight:700}
.dg .fr{fill:none;stroke:var(--muted);stroke-width:1}
.dg .fr-tag{fill:var(--fg2)}
.dg .fr-k{font:700 9px var(--mono);letter-spacing:.06em;fill:var(--surface)}
.dg .fr-e{font:700 9px var(--mono);letter-spacing:.06em;fill:var(--fg2)}
.dg .fr-t{font:500 11px var(--ui);fill:var(--fg)}
.dg .fr-div{stroke:var(--muted);stroke-width:1;stroke-dasharray:5 4}
/* /stream-b */
/* stream 3.1 */
.by-r{color:var(--muted)}code{white-space:nowrap}code.brk{white-space:normal}
th{white-space:normal;hyphens:manual}
thead th.n{white-space:normal}
.lgrid>*{overflow-wrap:anywhere}
.lgrid>*,.lgrid>*>*{max-width:100%}
.kpi{container-type:inline-size}
.kv{white-space:nowrap;overflow-wrap:normal}
.kpi .kv{font-size:min(2.1rem,calc(100cqw / var(--kvn,1) * 1.5))}
.kpi.hero .kv{font-size:min(clamp(4rem,13vw,7rem),calc(var(--col) / var(--kvn,1) * 1.55))}
@media (max-width:560px){
  .kpi .kv{font-size:min(1.6rem,calc(100cqw / var(--kvn,1) * 1.5))}
  .kpi.hero .kv{font-size:min(clamp(4rem,13vw,7rem),calc(100vw / var(--kvn,1) * 1.3))}
}
@supports (width:1cqw){
  .kpi.hero .kv{font-size:min(clamp(4rem,13vw,7rem),calc(100cqw / var(--kvn,1) * 1.5))}
  @media (max-width:560px){.kpi.hero .kv{font-size:min(clamp(4rem,13vw,7rem),calc(100cqw / var(--kvn,1) * 1.5))}}
}
.kv.long{white-space:normal;overflow-wrap:anywhere;font-size:1.45rem;line-height:1.2}
.kpi.hero .kv.words{font-size:min(4.5rem,calc(100cqw / var(--kvn,1) * 1.5));letter-spacing:-.02em}
.kpi.hero .kv.long{font-size:2.4rem}
@media (max-width:560px){.kv.long{font-size:1.25rem}.kpi.hero .kv.long{font-size:1.9rem}}
/* end stream 3.1 */
/* stream 3.2 */
.chart .ybreak{stroke:var(--fg2);stroke-width:1.5;stroke-linecap:round}
@media (min-width:721px){.chart-cell~.chart-narrow{display:none}}
@media (max-width:720px){.chart-wide.chart-cell{display:none}.chart-cell~.chart-narrow{display:block}}
.barlist{container-type:inline-size;display:flex;flex-direction:column;gap:14px}
.bl{display:flex;flex-wrap:wrap;align-items:center;column-gap:10px;row-gap:5px;min-width:0}
.bl-l{flex:0 0 100%;font-size:15px;line-height:1.3;color:var(--fg);overflow-wrap:anywhere}
.bl-b{flex:0 0 auto;width:calc(var(--w) * .62);min-width:3px;height:14px;border-radius:0 4px 4px 0;background:var(--c1)}
.bl-v{flex:none;font-size:15px;line-height:1.3;font-variant-numeric:tabular-nums;font-weight:600;color:var(--fg);white-space:nowrap}
@container (min-width:400px){.bl-b{width:calc(var(--w) * .74)}}
@container (min-width:560px){.bl-b{width:calc(var(--w) * .82)}}
.barlist.focus .bl:not(.on) .bl-b{background:var(--cm)}
.barlist.focus .bl:not(.on) .bl-l,.barlist.focus .bl:not(.on) .bl-v{color:var(--muted);font-weight:400}
.barlist.focus .bl.on .bl-l{font-weight:600}
/* end stream 3.2 */
/* stream 3.3 */
.dg-v[data-flow] .dg .sub,.dg-v[data-flow] .dg .tagt,.dg-v[data-flow] .dg .elabel,.dg-v[data-flow] .dg .glabel{font-size:12px}
.dg .edge.blocked{stroke:var(--bad);stroke-dasharray:5 4}
.dg .elabel.blocked{fill:var(--bad);font-weight:700}
.dg .blk circle{fill:var(--surface);stroke:var(--bad);stroke-width:1.5}
.dg .blk path{fill:none;stroke:var(--bad);stroke-width:1.5;stroke-linecap:round}
/* the flow legend: the div after the drawing (selected by position, since the class name is searched for in the markup) */
.dg-fig>.scroll+div{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.dg-fig>.scroll+div .tag{font:600 11px var(--mono);letter-spacing:.06em;color:var(--fg2);border:1px solid var(--line2);border-radius:2px;padding:1px 6px}
/* a flow too wide to draw legibly on a phone: the edge list (groups as uncounted frame rows) */
.flowlist>li.blocked::after{content:" (blocked)";color:var(--bad);font-weight:600;font-size:14px}
/* end stream 3.3 */
/* stream 3.4 */
.dg.seq .elabel{font-size:12px}
.dg .pfr{fill:none;stroke:var(--muted);stroke-width:1}
.dg .pfr-tag{fill:var(--fg2)}
.dg .pfr-k{font:700 12px var(--mono);letter-spacing:.06em;text-transform:uppercase;fill:var(--surface)}
.dg .pfr-e{font:700 12px var(--mono);letter-spacing:.06em;text-transform:uppercase;fill:var(--fg2)}
.dg .pfr-t{font:500 12px var(--ui);fill:var(--fg)}
.dg .pfr-div{stroke:var(--muted);stroke-width:1;stroke-dasharray:5 4}
.dg-v .dg.seq :is(.elabel,.seqn,.tagt,.sub,.note-t){font-size:12px}
.dg-v .dg.seq .name{font-size:13px}
.seqlist{counter-reset:sq;margin:0;font:15px/1.45 var(--ui);color:var(--fg)}
.seqlist>li{counter-increment:sq;margin:0;min-height:0;padding:7px 0;padding-inline-start:38px;overflow-wrap:anywhere}
.seqlist>li::before{content:counter(sq);top:7px;width:26px;height:26px;font:600 14px/24px var(--mono)}
.seqlist b{font-weight:600}
.seqlist>li.reply{color:var(--fg2)}
.seqlist>li.reply::after{content:" (reply)";color:var(--muted);font-size:14px}
.seqlist>li.in{margin-inline-start:4px;padding-inline-start:46px;border-inline-start:3px solid var(--muted)}
.seqlist>li.in::before{inset-inline-start:9px}
.seqlist>li.frame,.seqlist>li.note{counter-increment:none}
.seqlist>li.frame::before,.seqlist>li.note::before{display:none}
.seqlist>li.frame{margin:8px 0 2px;padding:6px 10px;border-inline-start:3px solid var(--muted);background:var(--surface);font-weight:600;font-size:14px;line-height:1.4;letter-spacing:.02em}
.seqlist>li.note{margin:6px 0;margin-inline-start:38px;padding:6px 10px;font-size:14px;line-height:1.4;background:var(--warn-bg);border:1px solid var(--warn-line);border-radius:4px}
/* end stream 3.4 */
/* stream v04-3 */
.dg-h .dg.seq .tagt,.dg-h .dg.seq .fr-k,.dg-h .dg.seq .fr-e{font-size:10px}
.dg-h .dg.seq .seqn{font-size:11px}
.dg-h .dg.seq :is(.note-t,.fr-t){font-size:12px}
.dg-fig>.scroll+.dg-key{display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}
.dgk{display:inline-flex;align-items:center;gap:7px;font:12px/1.3 var(--ui);color:var(--fg2)}
.dgk-sw{flex:none;display:block;overflow:visible}
.dgk-sw .box{fill:var(--surface);stroke:var(--line2);stroke-width:1}
.dgk-sw .k-ext .box,.dgk-sw .k-external .box{stroke-dasharray:4 3}
.dgk-sw .k-user .box,.dgk-sw .k-client .box,.dgk-sw .k-actor .box{fill:var(--bg)}
.dgk-sw .dec .box{fill:var(--warn-bg);stroke:color-mix(in srgb,var(--warn) 55%,var(--surface));stroke-width:1.25;stroke-linejoin:round}
.dgk-sw .focus .box{fill:var(--accent-tint);stroke:var(--accent);stroke-width:1.5}
.dgk-sw .grp{fill:none;stroke:var(--line2);stroke-width:1;stroke-dasharray:4 3}
.dgk-sw .edge{fill:none;stroke:var(--muted);stroke-width:1.25}
.dgk-sw .edge.dash{stroke-dasharray:5 4}
.dgk-sw .edge.blocked{stroke:var(--bad);stroke-dasharray:5 4}
.dgk-sw .ah{fill:var(--muted)}
.dgk-sw .blk circle{fill:var(--surface);stroke:var(--bad);stroke-width:1.5}
.dgk-sw .blk path{fill:none;stroke:var(--bad);stroke-width:1.5;stroke-linecap:round}
/* end stream v04-3 */
/* stream 5.1 */
table.lt td[class*=" h"],table.lt td.h1,table.lt td.h2,table.lt td.h3,table.lt td.h4,table.lt td.h5{color:var(--fg)}
table.lt td.h1{background:var(--h1)} table.lt td.h2{background:var(--h2)} table.lt td.h3{background:var(--h3)} table.lt td.h4{background:var(--h4)} table.lt td.h5{background:var(--h5)}
table.lt.stack td.h1,table.lt.stack td.h2,table.lt.stack td.h3,table.lt.stack td.h4,table.lt.stack td.h5{padding:8px 8px;margin-top:8px;border-radius:6px}
table.lt.stack td.h1{background:var(--h1)} table.lt.stack td.h2{background:var(--h2)} table.lt.stack td.h3{background:var(--h3)} table.lt.stack td.h4{background:var(--h4)} table.lt.stack td.h5{background:var(--h5)}
.heat-legend{display:flex;align-items:center;gap:0;margin:6px 0 0;font:12px/1.4 var(--ui);color:var(--muted)}
.heat-legend i{display:block;width:22px;height:10px}
.heat-legend i:first-child{border-radius:3px 0 0 3px} .heat-legend i:nth-child(5){border-radius:0 3px 3px 0;margin-inline-end:8px}
.heat-legend .h1{background:var(--h1)} .heat-legend .h2{background:var(--h2)} .heat-legend .h3{background:var(--h3)} .heat-legend .h4{background:var(--h4)} .heat-legend .h5{background:var(--h5)}
.cb{position:relative;text-align:right;font-variant-numeric:tabular-nums}
.cb:not(.tgt){display:grid;grid-template-columns:minmax(1.5rem,1fr) minmax(var(--nw,2ch),max-content);gap:10px;align-items:center;min-width:6rem}
.cb:not(.tgt)>i{height:8px;border-radius:4px;background:var(--line);overflow:hidden}
.cb:not(.tgt)>i::before{content:"";display:block;height:100%;width:var(--p);background:var(--accent);border-radius:4px}
table.lt.tight .cb:not(.tgt){min-width:4.5rem}
table.lt:not(.stack) tr.tot>*{font-weight:650;color:var(--fg);border-top:1px solid var(--fg2)}
table.lt.stack td .cb{min-width:0}
table.lt th.pick,table.lt td.pick:not(.h1):not(.h2):not(.h3):not(.h4):not(.h5){background:var(--accent-tint)}
table.lt th.pick{color:var(--accent-ink);box-shadow:inset 0 3px 0 var(--accent)}
table.lt.stack td.pick{padding:8px 8px;border-radius:6px}
.tblx{display:flex;flex-direction:column;gap:8px;min-width:0}
.tlwrap{min-width:0}
.tl-unit{margin:0 0 8px;font:12px/1.4 var(--mono);color:var(--muted)}
.tl-cap{margin:0 0 8px;font:600 14px/1.4 var(--ui);color:var(--fg2)}
ol.timeline{list-style:none;margin:0;padding:0;padding-inline-start:22px;position:relative}
ol.timeline::before{content:"";position:absolute;inset-inline-start:5px;top:10px;bottom:10px;width:2px;background:var(--line2)}
ol.timeline>li{position:relative;display:grid;grid-template-columns:minmax(4.5rem,max-content) minmax(0,1fr);column-gap:16px;align-items:baseline;padding:7px 0}
ol.timeline>li::before{content:"";position:absolute;inset-inline-start:-22px;top:14px;width:12px;height:12px;box-sizing:border-box;border-radius:50%;background:var(--surface);border:2px solid var(--muted)}
ol.timeline>li.em::before{background:var(--accent);border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-tint)}
ol.timeline time{font:600 13.5px/1.5 var(--mono);color:var(--fg2);white-space:nowrap}
ol.timeline>li.em time{color:var(--accent-ink)}
ol.timeline span{min-width:0;overflow-wrap:anywhere}
@media (max-width:520px){
  ol.timeline>li{grid-template-columns:minmax(0,1fr);row-gap:1px;padding:6px 0}
}
/* end stream 5.1 */
/* stream 5.2 */
.card.rec{border-inline-start:4px solid var(--accent);gap:8px}
.card.rec>p{font-size:1rem;line-height:1.6}
.card.rec>.note{background:none;border:0;border-radius:0;padding:0}
.card.rec>.note b.nl{display:none}
.card.rec>.rec-t{font-size:1.12rem;line-height:1.4;color:var(--fg)}
.card.rec>.rec-t strong{font-weight:700}
ol.steps.cards{display:flex;flex-direction:column;gap:12px;padding:0}
ol.steps.cards>li{display:grid;grid-template-columns:32px minmax(0,1fr);column-gap:14px;row-gap:6px;align-items:start;margin:0;min-height:0;padding:16px 20px;background:var(--surface);border:1px solid var(--line);border-radius:12px}
ol.steps.cards>li::before{display:none}
ol.steps.cards>li>.n{grid-row:1/span 2;width:32px;height:32px;border-radius:50%;background:var(--accent);color:var(--bg);font:700 14px/32px var(--mono);text-align:center}
ol.steps.cards>li>b{grid-column:2;font-size:1.05rem;line-height:1.35;color:var(--fg);padding-top:3px}
ol.steps.cards>li>div{grid-column:2;min-width:0;color:var(--fg2)}
ol.steps.cards>li>div>ul.sub,ol.steps.cards>li>div>ol.sub{margin:8px 0 0}
@media (max-width:560px){
  ol.steps.cards>li{grid-template-columns:28px minmax(0,1fr);column-gap:10px;padding:12px 14px}
  ol.steps.cards>li>.n{width:28px;height:28px;font-size:13px;line-height:28px}
}
/* end stream 5.2 */
/* stream v04-1 */
.s-good{color:var(--good)}.s-warn{color:var(--warn)}.s-bad{color:var(--bad)}.s-none{color:var(--muted)}
.chart .hatch-s{fill:var(--surface)}
.chart .hatch{pointer-events:none}
.legend i.hatch-k{background:repeating-linear-gradient(135deg,var(--fg2) 0 2px,transparent 2px 4px);box-shadow:inset 0 0 0 1px var(--fg2)}
.chart .rg-band{stroke:var(--muted);stroke-width:1;stroke-dasharray:2 3}
.chart .rg-band-l{fill:var(--fg2);font-weight:600;paint-order:stroke;stroke:var(--surface);stroke-width:4px}
.chart .rg-at{fill:var(--fg);stroke:var(--surface);stroke-width:2}
.legend i.rg-at-k{border-radius:50%;background:var(--fg)}
/* end stream v04-1 */
/* stream v04-2 */
.chip{display:inline-block;font-size:12.5px;font-weight:600;line-height:1.4;padding:1px 8px;border-radius:999px;white-space:nowrap;background:var(--info-bg);color:var(--fg);border:1px solid var(--line2);font-variant-numeric:tabular-nums}
.chip strong{font-weight:inherit}
.kn>.chip,.kn>.pill{vertical-align:baseline}
.cards.lcards{grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:16px}
@media (max-width:720px){.cards.lcards{grid-template-columns:minmax(0,1fr)}}
.card.lc{container:lcard/inline-size}
.card.lc>.kpis{grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr))}
.card.lc>*{max-width:100%}
.card.lc{overflow-wrap:anywhere}
.card.lc.rec{border-inline-start:4px solid var(--accent)}
.card.lc.rec>.note{background:var(--accent-tint);border:1px solid var(--accent-line);border-inline-start:3px solid var(--accent);border-radius:8px;padding:10px 14px}
.card.lc.rec>.note.warn{background:var(--warn-bg);border-color:var(--warn-line);border-inline-start-color:var(--warn)}
.card.lc.rec>.note.danger{background:var(--bad-bg);border-color:var(--bad-line);border-inline-start-color:var(--bad)}
.card.lc.rec>.note.good{background:var(--good-bg);border-color:color-mix(in srgb,var(--good) 35%,var(--surface));border-inline-start-color:var(--good)}
.card.lc.rec>.note b.nl{display:block}
.kbar{display:block;align-self:stretch;height:8px;border-radius:999px;background:var(--line);overflow:hidden;margin:2px 0}
.kbar>i{display:block;height:100%;border-radius:999px;background:var(--accent)}
.kbar.good>i{background:var(--good)} .kbar.bad>i{background:var(--bad)} .kbar.neutral>i{background:var(--fg2)}
.kpi.hero .kbar{width:100%;max-width:24rem;align-self:center;height:10px}
.cb.tgt{display:block;min-width:5rem;padding:2px 8px 13px;isolation:isolate}
.cb.tgt::before{content:"";position:absolute;z-index:-1;left:0;right:0;bottom:3px;height:6px;border-radius:3px;background:var(--line)}
.cb.tgt>i{position:absolute;z-index:-1;left:0;bottom:3px;height:6px;width:var(--p);background:var(--accent);border-radius:3px}
.cb>b.tg{position:absolute;z-index:-1;bottom:0;height:12px;left:var(--t);width:2px;margin-left:-1px;background:var(--fg);border-radius:1px}
table.lt.stack td .cb.tgt{padding:3px 0 13px;text-align:left}
ol.steps.sx>li>.st{grid-column:2;display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding-top:3px;color:var(--fg)}
ol.steps.sx>li>.st>b{font-size:1.05rem;line-height:1.35}
ol.steps.sx>li>.sn{grid-column:2;min-width:0;color:var(--fg2);overflow-wrap:anywhere}
@container lcard (max-width:520px){
${NARROW_TABLE}
}
/* end stream v04-2 */
/* edge tones (D80): a tone sets two custom properties, and the line, arrowhead, label chip and cross of a toned edge read them */
.t-good{--tn:var(--good);--tf:var(--good-bg)}
.t-bad{--tn:var(--bad);--tf:var(--bad-bg)}
.t-warn{--tn:var(--warn);--tf:var(--warn-bg)}
.t-info{--tn:var(--accent-ink);--tf:var(--accent-tint)}
.t-neutral{--tn:var(--fg2);--tf:var(--info-bg)}
:is(.dg,.dgk-sw) .edge.tn{stroke:var(--tn)}
:is(.dg,.dgk-sw) .ah.tn{fill:var(--tn)}
.dg .blk.tn :is(circle,path){stroke:var(--tn)}
.dg .lmask.tn{fill:var(--tf);stroke:color-mix(in srgb,var(--tn) 40%,var(--tf));stroke-width:1;rx:4px}
.dg .elabel.tn{fill:var(--tn);font-weight:500}
.dg .elabel.ans.tn{font-weight:700}
.et.tn{color:var(--tn);background:var(--tf);border-radius:4px;padding:0 6px;font-weight:600;font-size:14px}
.dgk-t{min-width:0;overflow-wrap:anywhere}
/* a reader's own colours: a figure keeps its card and its ink together, so neither is left on the other's ground */
@media (forced-colors:active){.viz,.kpi,.tbl{forced-color-adjust:none}}
${opts.rtl ? RIGHT_TO_LEFT : ''}${opts.bar ? BAR : ''}${opts.controls ? CONTROLS : ''}${opts.controls && opts.editors ? EDITORS : ''}${opts.dash ? DASH_RULES : ''}${opts.decisions ? DECISIONS : ''}${opts.code ? CODE : ''}${opts.shapes ? SHAPES : ''}`;
}

/**
 * The rules of a page of tabs (spec §4.21, D85), for `count` panels, added only to such a page. A panel shows when it is the fragment's
 * target or holds it, and the first shows when nothing is targeted; the tab of the panel shown is marked. Every rule names a panel by
 * its index (`p1`, `tl1`), never by its id, so no label reaches the stylesheet. A browser without `:has()` skips the whole block and
 * shows every panel, with the bar as a list of links; print shows every panel too, each from a new page.
 */
export function tabsCss(count: number): string {
  const shown = (n: number): string => `.tabs:has(.p${n}:target,.p${n} :target)`;
  const none = '.tabs:not(:has(.part:target,.part :target))';
  const marks = Array.from({ length: count }, (_, i) => `${shown(i + 1)} .tl${i + 1}`);
  return `
/* tabs (D85) */
:root{scroll-padding-top:64px}
.doc>.part{grid-column:1/-1;padding:8px 0 0}
.doc.part{--col:46rem} .doc.part.dash{--col:64rem} .doc.part.prose{--col:37rem}
/* a panel's headings sit one level down (an h2 title, then h3 for ##), and look as they do on the part's own page */
.part>.mast h2{font-size:2rem;border-top:0;padding-top:0;margin-top:0} .part>.mast h2::before{display:none}
.part>h3{font-size:1.5rem;margin-top:28px;padding-top:18px;border-top:1px solid var(--line);position:relative}
.part>h3::before{content:"";position:absolute;top:-1px;inset-inline-start:0;width:40px;height:3px;background:var(--accent)}
.part>.mast+h3{border-top:0;padding-top:0;margin-top:12px} .part>.mast+h3::before{display:none}
.part>h4{font-size:1.18rem;margin-top:10px}
.part h5{font-family:var(--head);font-size:1rem;line-height:1.18;text-wrap:balance;margin:4px 0 0;font-weight:600;color:var(--fg)}
.part .card>h5{margin:0;font-size:1.12rem;line-height:1.3} .part .card.faq>h4{font-size:1.15rem}
.part.prose>h3{font-size:1.55rem;margin-top:36px;padding-top:0;border-top:0} .part.prose>h3::before{display:none}
.part.prose>h4{font-size:1.22rem;margin-top:20px} .part.prose>.mast+h3{margin-top:20px}
.part.prose>h3+*,.part.prose>h4+*{margin-top:-4px}
@media (max-width:560px){.part>.mast h2{font-size:1.6rem} .part>h3{font-size:1.3rem;margin-top:20px;padding-top:14px}}
.tabbar{position:sticky;top:0;z-index:2;display:flex;gap:2px;overflow-x:auto;background:var(--bg);border-bottom:1px solid var(--line);margin-top:8px}
.tabbar a{flex:none;display:flex;align-items:center;min-height:44px;padding:0 14px;color:var(--fg2);text-decoration:none;border-bottom:3px solid transparent;font:500 15px/1.3 var(--ui);white-space:nowrap}
.tabbar a:hover{color:var(--fg)} .tabbar a:focus-visible{outline-offset:-2px}
.tabref{font:14px/1.5 var(--ui);color:var(--fg2)}
@supports selector(:has(*)){
.part{display:none}
.part:target,.part:has(:target),${none}>.p1{display:grid}
${none} .tl1,${marks.join(',')}{color:var(--fg);border-bottom-color:var(--accent)}
}
@media print{.tabbar{display:none} .doc>.part{display:grid!important} .doc>.part+.part{break-before:page}}
`;
}
