import type {
  Block,
  ChartBlock,
  CodeBlock,
  LedeDocument,
  TableBlock,
  DataSet,
  DiagramBlock,
  KpiBlock,
  ListBlock,
  ListItem,
  HeadingBlock,
  CardItem,
  CardsBlock,
  GridBlock,
  StepsBlock,
  Kpi,
  QuestionBlock,
  PresetBlock,
  ExportBlock,
  TabPart,
} from '@lede-lang/core';
import {
  browserUrl,
  dataSet,
  isRtl,
  LANG_TAG,
  FIELD_KINDS,
  factEntries,
  factName,
  httpsUrl,
  ISO_DATE,
  missingColumns,
  fieldsOf,
  imageSrcKind,
  bareCell,
  cellNum,
  num,
  NOTE_KINDS,
  parse,
  walkBlocks,
  readStatus,
  statusKey,
  type ParseOptions,
  type StatusTone,
  type ThemeTokens,
} from '@lede-lang/core';
import sanitizeHtml from 'sanitize-html';
import { DASH_W, renderChart, sparkSvg } from './chart.ts';
import { renderFlow } from './diagram.ts';
import { renderSequence } from './sequence.ts';
import { decisionHtml } from './decision.ts';
import { blankAnswers, serializeExport, type Value } from './export.ts';
import { codeHtml, highlights } from './highlight.ts';
import {
  askHtml,
  bucketHtml,
  chooseHtml,
  confirmHtml,
  exportHtml,
  paramHtml,
  presetHtml,
  templateHtml,
  toggleHtml,
  usesEditors,
} from './question.ts';
import { SCRIPT_SRC, shellScripts } from './shell.ts';
import { prefixIds, renderTabs, tabPlaceholder } from './tabs.ts';
import { css } from './theme.ts';
import { esc, fmtCell, freeId, inline, maxOf, plain, slug, textWidth } from './util.ts';

export interface RenderOptions {
  /** Pass `html:` blocks through untouched. Default false: they are sanitized to a safe allowlist. */
  unsafeHtml?: boolean;
  /** Allow images from http(s) URLs. Default false: no remote fetches. */
  allowRemote?: boolean;
  /** Emit only the <main> body, no page shell. */
  fragment?: boolean;
  /**
   * Emit what the Claude Artifact tool wraps in a page of its own: `<title>`, `<style>` and `<main>`, with no doctype, html, head
   * or body, and no meta tags or content security policy (the host sets them). The style and the main are the full page's, byte for byte.
   */
  artifact?: boolean;
  /**
   * Add the interaction shell (spec §7, D63): one data block and the fixed runtime, named by its hash in the page policy. Acts
   * only on a page with a question and an `export`, and not on a `fragment`. Refused together with `unsafeHtml`.
   */
  shell?: boolean;
  /**
   * An operator's brand theme, as `parseTheme` in `@lede-lang/core` returns it (`--theme`, D80): its palette and chart colours replace the
   * house ones in the stylesheet, light and dark, and the page's `@accent` is ignored (the parser's `themed` option says so in a warning).
   * The `<style>` is the same in the full page and under `artifact`. Without it the page is the house page, byte for byte.
   */
  theme?: ThemeTokens;
  /**
   * The parts of a page of tabs (spec §4.21, D85), as `resolveTabs` in `@lede-lang/core` returns them for `doc`, the manifest: the page
   * is the manifest's masthead and lead, a bar of links, and one panel per part. Without it a `tab` line draws as a placeholder.
   * The shell is not added to a page of tabs.
   */
  parts?: readonly TabPart[];
}

const WIDE = new Set(['grid', 'diagram']);

export async function render(doc: LedeDocument, opts: RenderOptions = {}): Promise<string> {
  if (opts.shell && opts.unsafeHtml)
    throw new Error('shell cannot be combined with unsafeHtml: raw html could plant its own controls and data block');
  if (opts.parts) return renderTabs(doc, opts.parts, opts);
  const { fields, exports, presets, decisions, code, shapes } = pageParts(doc.blocks);
  const shell = !!opts.shell && !opts.fragment && fields.length > 0 && exports.length > 0;
  const ctx = new Ctx(doc, { ...opts, shell }, fields);
  const mh = masthead(doc, ctx);
  const { body, layout, bar } = await renderMain(doc, ctx, mh);
  const title = mh.title;
  // The header, when there is one, is the first child.
  body.splice(mh.header ? 1 : 0, 0, bar);
  const main = mainElement(body, layout);
  if (opts.fragment) return main;
  const style = `<style>${styleOf(doc.meta, {
    controls: fields.length > 0 || exports.length > 0,
    editors: usesEditors(fields, presets),
    dash: layout === 'dashboard',
    decisions,
    code,
    shapes,
    bar: bar !== '',
    theme: opts.theme,
  })}</style>`;
  const scripts = shell ? `${shellScripts(ctx.page, fields, exports, presets)}\n` : '';
  return pageHtml(doc, title, style, main, scripts, opts, shell);
}

/** The page around a rendered `<main>`: the Artifact form, or the full page with its head, policy and tags. */
export function pageHtml(
  doc: LedeDocument,
  title: string,
  style: string,
  main: string,
  scripts: string,
  opts: RenderOptions,
  shell: boolean,
): string {
  if (opts.artifact) return `<title>${esc(title)}</title>\n${style}\n${main}\n${scripts}`;
  const desc = (doc.meta.description ? `\n<meta name="description" content="${esc(doc.meta.description)}">` : '') + headTags(doc, title);
  const lang = pageLang(doc.meta);
  return `<!doctype html>
<html lang="${lang}"${isRtl(lang) ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${opts.allowRemote ? "'self' data: https:" : "'self' data:"}; base-uri 'none'; form-action 'none'${shell ? `; ${SCRIPT_SRC}` : ''}">
<meta name="generator" content="lede 0.1">
<title>${esc(title)}</title>${desc}
${style}
</head>
<body>
${main}
${scripts}</body>
</html>
`;
}

/**
 * The tags that describe the page to whoever is handed its URL (D70, D80), one per line after the description: `og:title`, `og:type`,
 * and from the meta keys `og:description`, `author`, `article:published_time` (an ISO `@date`), `og:image` with `twitter:card` (an `https:`
 * `@image`), `<link rel="canonical">` (an `https:` `@canonical`), then a `lede:NAME` tag for each `@meta` fact. Every value is escaped
 * and a URL is its normalised `https:` form. Full pages only: `--artifact` and `fragment` output have no head. The browser fetches none
 * of it.
 */
function headTags(doc: LedeDocument, title: string): string {
  const m = doc.meta;
  const tags = [`<meta property="og:title" content="${esc(title)}">`, '<meta property="og:type" content="article">'];
  if (m.description) tags.push(`<meta property="og:description" content="${esc(m.description)}">`);
  const author = authorName(m.author);
  if (author) tags.push(`<meta name="author" content="${esc(author)}">`);
  if (ISO_DATE.test(m.date ?? '')) tags.push(`<meta property="article:published_time" content="${m.date}">`);
  const image = httpsUrl(m.image ?? '');
  if (image) tags.push(`<meta property="og:image" content="${esc(image)}">`, '<meta name="twitter:card" content="summary_large_image">');
  const canonical = httpsUrl(m.canonical ?? '');
  if (canonical) tags.push(`<link rel="canonical" href="${esc(canonical)}">`);
  for (const [key, value] of factEntries(m)) {
    const name = factName(key);
    if (name) tags.push(`<meta name="lede:${name}" content="${esc(plain(value))}">`);
  }
  return tags.map((t) => `\n${t}`).join('');
}

/**
 * The most cells a dashboard grid row holds: n cells of at least 420px with 16px gaps fit the 1024px column while
 * 420n + 16(n - 1) <= 1024 (theme.ts `DASH_RULES`), which is 2.
 */
const DASH_GRID_COLS = Math.floor((1024 + 16) / (420 + 16));

/** `@width wide`. */
export const isWide = (meta: Record<string, string>): boolean => meta.width === 'wide';

/** What a page draws that adds rules to its stylesheet (`styleOf`). */
export interface StyleFeatures {
  /** The page has a question field or an `export`, which add their own rules. */
  controls?: boolean;
  /** It draws an editor word (`param`, `toggle`, `bucket`, `template` or `preset`), which adds more (`usesEditors`). */
  editors?: boolean;
  /** The page is a dashboard (`layoutClass`), which takes the 64rem column and the dashboard rules (D80). */
  dash?: boolean;
  /** It holds a decision block (spec §4.20), which adds the card's rules. */
  decisions?: boolean;
  /** It holds a code fence that is highlighted or numbered (spec §4.9), which adds the syntax colours and the code rules. */
  code?: boolean;
  /** It holds a `chart donut` or a kpi with a `spark=` field (D89), which add their rules. */
  shapes?: boolean;
  /** It carries a contents bar (`contentsBar`), which adds its rules. */
  bar?: boolean;
  /** An operator's brand theme (`RenderOptions.theme`): it replaces the page's `@accent`. */
  theme?: ThemeTokens | undefined;
}

/** The page's language: `@lang` when it is a language tag, else English. */
const pageLang = (meta: Record<string, string>): string => (LANG_TAG.test(meta.lang ?? '') ? meta.lang : 'en');

/** The page stylesheet for a document's meta and what the page draws. */
export const styleOf = (
  meta: Record<string, string>,
  {
    controls = false,
    editors = false,
    dash = false,
    decisions = false,
    code = false,
    shapes = false,
    bar = false,
    theme,
  }: StyleFeatures = {},
): string =>
  css({
    ...(theme ? { tokens: theme } : { accent: meta.accent, palette: meta.palette }),
    fonts: meta.fonts,
    rtl: isRtl(pageLang(meta)),
    theme: meta.theme,
    dash,
    controls,
    editors,
    decisions,
    code,
    shapes,
    bar,
  });

/** A code block the renderer adds markup to: its language is highlighted, or its lines are numbered. Any other is drawn as plain text. */
const marksCode = (b: CodeBlock): boolean => b.lines === true || highlights(b.lang);

/**
 * A code block (spec §4.9). A long line scrolls sideways, so the block takes focus and has a name (WCAG 2.1.1). A fence that is
 * neither highlighted nor numbered is the escaped text and nothing else, as it was before D84; either way the text of `<code>` is
 * the fence's text.
 */
function codeBlockHtml(b: CodeBlock): string {
  const label = b.lang ? `aria-label="${esc(b.lang)} code" data-lang="${esc(b.lang)}"` : 'aria-label="Code"';
  if (!marksCode(b)) return `<pre class="code" tabindex="0" role="region" ${label}><code>${esc(b.text)}</code></pre>`;
  // The gutter is as wide as the last line's number: two characters, or `g3` to `g6` for three to six digits.
  const digits = Math.min(6, String(b.text.split('\n').length).length);
  const cls = b.lines ? ` nums${digits > 2 ? ` g${digits}` : ''}` : '';
  return `<pre class="code${cls}" tabindex="0" role="region" ${label}><code>${codeHtml(b.text, b.lang, b.lines === true)}</code></pre>`;
}

/**
 * The question fields, `preset` and `export` blocks among `blocks` and the blocks they hold, in source order (as `fieldsOf`,
 * `presetsOf` and `exportsOf` list them), and whether a decision, a highlighted or numbered code fence, a donut or a kpi with a sparkline
 * is among them: everything that adds rules or a script, in one walk.
 */
export function pageParts(blocks: readonly Block[]): {
  fields: QuestionBlock[];
  presets: PresetBlock[];
  exports: ExportBlock[];
  decisions: boolean;
  code: boolean;
  shapes: boolean;
} {
  const fields: QuestionBlock[] = [];
  const presets: PresetBlock[] = [];
  const exports: ExportBlock[] = [];
  let decisions = false;
  let code = false;
  let shapes = false;
  walkBlocks(blocks, (b) => {
    if (Object.hasOwn(FIELD_KINDS, b.type)) fields.push(b as QuestionBlock);
    else if (b.type === 'preset') presets.push(b);
    else if (b.type === 'export') exports.push(b);
    else if (b.type === 'decision') decisions = true;
    else if (b.type === 'code') code ||= marksCode(b);
    else if (b.type === 'chart') shapes ||= b.kind === 'donut';
    else if (b.type === 'kpis') shapes ||= b.items.some((k) => k.spark !== undefined);
  });
  return { fields, presets, exports, decisions, code, shapes };
}

/** A top-level section the contents bar links to: a heading drawn as an `h2` that no card or grouped unit took. */
export interface BarSection {
  /** Its link in the bar, and the room the link takes. Made once: a page still being written draws the bar again at each section. */
  link: string;
  width: number;
}

/** The section `html` opens when it is the heading `b` drawn on its own, or null. The id is read off the markup, so the bar cannot name another. */
export function sectionOf(b: Block, html: string): BarSection | null {
  if (b.type !== 'heading') return null;
  const m = /^<h2 id="([^"]+)"/.exec(html);
  if (!m) return null;
  const text = plain(b.text);
  return { link: `<li><a href="#${m[1]}">${esc(text)}</a></li>`, width: textWidth(text, 14, { bold: true }) + 18 };
}

/** A sticky bar is one line at 561px, the narrowest page it sticks on, less the page's 32px of gutters. */
const BAR_W = 529;
/** The sections from which a page gets a bar unasked, and with `@toc on`; and the most a sticky one holds. */
const BAR_AUTO = 4;
const BAR_ASKED = 2;
const BAR_STICKY_MAX = 10;

/**
 * The contents bar (D70): a link to each top-level section, after the masthead, on a page with four or more (`@toc on`: two or more;
 * `@toc off`: none). It sticks to the top of a page wider than a phone while its links fit one line, and is a wrapped strip otherwise.
 * The first link passes the bar by, for a reader on a keyboard.
 */
export function contentsBar(meta: Record<string, string>, sections: readonly BarSection[]): string {
  if (meta.toc === 'off' || sections.length < (meta.toc === 'on' ? BAR_ASKED : BAR_AUTO)) return '';
  const width = sections.reduce((w, s) => w + s.width, 0);
  const sticky = sections.length <= BAR_STICKY_MAX && width <= BAR_W;
  const items = sections.map((s) => s.link).join('');
  return `<nav class="bar${sticky ? ' sticky' : ''}" aria-label="Contents"><a class="skip" href="#contents-end">Skip contents</a><ul>${items}</ul><span id="contents-end" tabindex="-1"></span></nav>`;
}

/** The class each layout adds to `<main>`. */
export const LAYOUT_CLASS: Record<Layout, string> = { prose: ' prose', dashboard: ' dash', document: '' };

/** `<main>` around the page's top-level children (empty ones left out), with its layout's class (`layoutClass`). */
export const mainElement = (children: string[], layout: Layout): string =>
  `<main class="doc${LAYOUT_CLASS[layout]}">\n${children.filter(Boolean).join('\n')}\n</main>`;

/** A short paragraph straight after the title is the standfirst: its markup, or null when `b` is not one. `first` is the first body block. */
export function standfirst(b: Block, first: Block | undefined, header: string, prose: boolean): string | null {
  if (b.type !== 'paragraph' || b !== first || header === '' || !(prose || plain(b.text).length <= 360)) return null;
  return `<p class="lead">${inline(b.text)}</p>`;
}

/** What `render` decides before the body: the page title, the header, and the blocks left for the body. */
export interface Masthead {
  title: string;
  /** `<header class="mast">…</header>`, or '' when the page has none. */
  header: string;
  /** The blocks after the masthead (a `data` block never reaches the body). */
  rest: Block[];
  /** The `#` heading that opens the page body, when the masthead did not take it. */
  firstH1: Block | undefined;
  sub: string;
  /** The byline and the facts row (`@meta`), which follow the title together. */
  by: string;
}

/**
 * Decides the title, the header (title, subtitle, byline) and the heading shift. `ctx.shift` is set here: an `@title` that
 * no `#` heading repeats becomes the page heading, and the document's own headings move down a level.
 */
export function masthead(doc: LedeDocument, ctx: Ctx): Masthead {
  const blocks = doc.blocks.filter((b) => b.type !== 'data');
  let firstH1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
  // A bare `#` has no text; an empty <title> fails WCAG 2.4.2, so it falls back like a page with no heading at all.
  const title = doc.meta.title || (firstH1 && firstH1.type === 'heading' ? plain(firstH1.text).trim() : '') || 'Untitled';
  const sub = doc.meta.subtitle ? `<p class="subtitle">${inline(doc.meta.subtitle)}</p>` : '';
  const by = byline(doc.meta.author, doc.meta.date) + facts(doc.meta, ctx.status);
  const head: string[] = [];
  let rest = blocks;
  // @title that no `#` heading repeats becomes the page heading, and the document's own
  // headings move down a level so the page keeps one h1.
  if (doc.meta.title && (!firstH1 || (firstH1.type === 'heading' && plain(firstH1.text).trim() !== plain(doc.meta.title).trim()))) {
    head.push(`<h${1 + ctx.base}>${inline(doc.meta.title)}</h${1 + ctx.base}>`, sub, by);
    if (firstH1) ctx.shift = ctx.base + 1;
    firstH1 = undefined;
  } else if (firstH1 && blocks[0] === firstH1) {
    head.push(ctx.blockSync(firstH1, true), sub, by);
    rest = blocks.slice(1);
    firstH1 = undefined;
  } else if (!firstH1) {
    head.push(sub, by);
  }
  const shown = head.filter(Boolean);
  return { title, header: shown.length ? `<header class="mast">${shown.join('')}</header>` : '', rest, firstH1, sub, by };
}

/**
 * The page body as top-level children, in order (the header first), and whether the page is set as prose or as a dashboard
 * (`layoutClass`, which also sets `ctx.layout`). Every block is drawn by `ctx`, in document order, so that ids are numbered in
 * document order. The contents bar comes beside them: it goes after the header, and a page of tabs has none.
 */
export async function renderMain(
  doc: LedeDocument,
  ctx: Ctx,
  mh: Masthead,
): Promise<{ body: string[]; layout: Layout; h1At: number; bar: string }> {
  const { rest, firstH1, sub, by } = mh;
  const body: string[] = [];
  if (mh.header) body.push(mh.header);
  const layout = layoutClass(rest, doc.meta);
  const prose = layout === 'prose';
  ctx.layout = layout;
  // Where the heading that carries the subtitle and byline is in `body` (they follow it as children of their own), or -1.
  let h1At = -1;
  const sections: BarSection[] = [];
  for (const u of plan(rest, prose)) {
    if (u.kind === 'block') {
      const b = u.block;
      // oxlint-disable-next-line eslint/no-await-in-loop -- sequential on purpose: uid() numbers ids in document order
      const html = standfirst(b, rest[0], mh.header, prose) ?? (await ctx.block(b, true));
      body.push(html);
      const entry = sectionOf(b, html);
      if (entry) sections.push(entry);
      if (b === firstH1) {
        h1At = body.length - 1;
        body.push(sub, by);
      }
      // oxlint-disable-next-line eslint/no-await-in-loop -- sequential on purpose: uid() numbers ids in document order
    } else body.push(await ctx.unit(u));
  }
  return { body, layout, h1At, bar: contentsBar(doc.meta, sections) };
}

/** Parse and render in one call. */
export async function compile(src: string, opts: RenderOptions & ParseOptions = {}): Promise<{ html: string; doc: LedeDocument }> {
  const doc = parse(src, { ...opts, themed: opts.themed ?? opts.theme !== undefined });
  return { html: await render(doc, opts), doc };
}

/**
 * The facts row under the byline (D80): a definition list with a term and a value for each `@meta Key | value` line, in order. A value
 * that is a status word is a chip (the page's `@status` words included), an ISO date is a `<time>` as in the byline.
 */
function facts(meta: Record<string, string>, st: Status): string {
  const rows = factEntries(meta).map(([key, value]) => {
    const hit = st(value);
    const text = hit ? pill(hit, value) : ISO_DATE.test(value) ? `<time datetime="${value}">${esc(value)}</time>` : inline(value);
    return `<div><dt>${esc(plain(key))}</dt><dd>${text}</dd></div>`;
  });
  return rows.length ? `<dl class="facts">${rows.join('')}</dl>` : '';
}

/**
 * `@author` as "Name, Role": the name and the role when a comma after some text is followed by more, else the whole value as the
 * name. The byline and the `author` meta tag both read it, so they name the same person.
 */
function authorParts(author: string): { name: string; role: string } {
  const comma = author.indexOf(',');
  const role = comma > 0 ? author.slice(comma + 1).trim() : '';
  return role ? { name: author.slice(0, comma).trim(), role } : { name: author, role: '' };
}

/** The name in `@author`, as the byline shows it (`authorParts`). */
const authorName = (author?: string): string => (author ? authorParts(author).name.trim() : '');

function byline(author?: string, date?: string): string {
  if (!author && !date) return '';
  // "Name, Role": the role follows the name, muted. The comma stays in the markup, so the byline
  // still reads as "Name, Role" as text.
  const parts = author ? authorParts(author) : null;
  const a = parts
    ? parts.role
      ? `<span class="by-n">${esc(parts.name)}</span><span class="by-r">, ${esc(parts.role)}</span>`
      : `<span class="by-n">${esc(parts.name)}</span>`
    : '';
  const d = date ? `<time${ISO_DATE.test(date) ? ` datetime="${date}"` : ''}>${esc(date)}</time>` : '';
  return `<p class="byline">${[a, d].filter(Boolean).join('<span class="by-s" aria-hidden="true"> · </span>')}</p>`;
}

// ---------------------------------------------------------------- page-level inference
// Patterns writers already produce are recognized from the block sequence; there is no syntax
// for them. A page without these patterns renders block by block, as before.

export type Section = { h: HeadingBlock; body: Block[] };
export type Unit =
  | { kind: 'block'; block: Block }
  | { kind: 'faq'; sections: Section[] }
  | { kind: 'proscons'; pro: Section; con: Section }
  | { kind: 'cards'; sections: Section[] }
  | { kind: 'set'; sections: Section[] }
  | { kind: 'rec'; section: Section };

const PROS = /^(pros|advantages|upsides|strengths|benefits|for|do|dos|do's|what went well|went well|what worked)$/i;
const CONS =
  /^(cons|drawbacks|downsides|weaknesses|disadvantages|against|avoid|don't|dont|don'ts|donts|what (did not|didn't) go well|what went wrong|what (did not|didn't) work)$/i;

/**
 * `probe` (the incremental renderer only): set to `open` when the result depends on blocks that have not arrived, that is when a
 * section was asked for at the end of `bs`, or when a section that runs to the end of `bs` has its body read.
 */
export interface Probe {
  open: boolean;
}

function section(bs: Block[], i: number, probe?: Probe): Section | null {
  const h = bs[i];
  if (!h) {
    if (probe) probe.open = true;
    return null;
  }
  if (h.type !== 'heading') return null;
  let j = i + 1;
  while (j < bs.length && !(bs[j].type === 'heading' && (bs[j] as HeadingBlock).level <= h.level)) j++;
  const body = bs.slice(i + 1, j);
  if (!probe || j < bs.length) return { h, body };
  return {
    h,
    get body() {
      probe.open = true;
      return body;
    },
  };
}

const REC = /^(recommendation|decision|verdict|conclusion)s?$/i;

/** A short Recommendation / Decision / Verdict / Conclusion section: at most 4 blocks of text, 600 characters. */
/** `min`: the fewest blocks, 0 for a section still being written (`mayGroup`). */
function recCard(s: Section, min = 1): boolean {
  return (
    s.h.level >= 2 &&
    REC.test(plain(s.h.text).trim()) &&
    s.body.length >= min &&
    s.body.length <= 4 &&
    s.body.every((b) => b.type === 'paragraph' || b.type === 'list' || b.type === 'note') &&
    s.body.reduce((n, b) => n + textLen(b), 0) <= 600
  );
}

const span = (s: Section) => 1 + s.body.length;
const bulletList = (b: Block): b is ListBlock => b.type === 'list' && !b.ordered && b.items.every((i) => i.checked === null);
const boldLabel = (b: Block) => b.type === 'paragraph' && /^\*\*[^*]{1,40}\*\*:?$/.test(b.text.trim());

function plan(bs: Block[], prose = false): Unit[] {
  const out: Unit[] = [];
  for (let i = 0; i < bs.length;) {
    const { unit, n } = planAt(bs, i, prose);
    out.push(unit);
    i += n;
  }
  return out;
}

/** The unit that starts at `bs[i]` and how many blocks it takes. `plan` is this, repeated; nothing before `i` is read. */
export function planAt(bs: Block[], i: number, prose = false, probe?: Probe): { unit: Unit; n: number } {
  const s = section(bs, i, probe);
  if (s) {
    // Recommendation card: checked first, so no set or option-card run below can swallow it.
    if (recCard(s)) return { unit: { kind: 'rec', section: s }, n: span(s) };
    // FAQ: three or more sibling headings that are questions, each with an answer.
    const faq: Section[] = [];
    for (
      let k = i, t = section(bs, k, probe);
      t && t.h.level === s.h.level && /\?\s*$/.test(plain(t.h.text)) && t.body.length > 0 && !t.body.some((b) => b.type === 'heading');
      k += span(t), t = section(bs, k, probe)
    )
      faq.push(t);
    if (faq.length >= 3) return { unit: { kind: 'faq', sections: faq }, n: faq.reduce((n, t) => n + span(t), 0) };
    // Pros / Cons: two sibling headings, each over one bullet list.
    if (s.h.level > 1 && PROS.test(plain(s.h.text).trim())) {
      const t = section(bs, i + span(s), probe);
      if (
        t &&
        t.h.level === s.h.level &&
        CONS.test(plain(t.h.text).trim()) &&
        s.body.length === 1 &&
        bulletList(s.body[0]) &&
        t.body.length === 1 &&
        bulletList(t.body[0])
      )
        return { unit: { kind: 'proscons', pro: s, con: t }, n: span(s) + span(t) };
    }
    // Option cards: two to six sibling h3 sections holding only short bullet lists
    // (optionally under bold labels like **Pros**).
    const cards: Section[] = [];
    for (
      let k = i, c = section(bs, k, probe);
      c && c.h.level === 3 && cards.length < 6 && !recCard(c) && cardable(c);
      k += span(c), c = section(bs, k, probe)
    )
      cards.push(c);
    if (cards.length >= 2) return { unit: { kind: 'cards', sections: cards }, n: cards.reduce((n, c) => n + span(c), 0) };
    // Parallel sections: three or more sibling sections with the same short shape
    // (principles, people, options) read as a set of cards. Not on essays.
    const set: Section[] = [];
    if (!prose && s.h.level > 1 && setable(s)) {
      for (let k = i, c = section(bs, k, probe); c && c.h.level === s.h.level && set.length < 8; k += span(c), c = section(bs, k, probe)) {
        if (recCard(c)) break;
        if (setable(c) && shape(c) === shape(s)) {
          set.push(c);
          continue;
        }
        // The last section may run on into closing blocks (a rule, a quote): take its matching head.
        const head = { h: c.h, body: c.body.slice(0, s.body.length) };
        if (set.length >= 2 && setable(head) && shape(head) === shape(s) && !c.body.some((b) => b.type === 'heading')) set.push(head);
        break;
      }
    }
    if (set.length >= 3) return { unit: { kind: 'set', sections: set }, n: set.reduce((n, c) => n + span(c), 0) };
  }
  return { unit: { kind: 'block', block: bs[i] }, n: 1 };
}

/**
 * Whether the heading at `bs[i]` could still start a grouped unit (a recommendation, FAQ, pros and cons, option cards or a set)
 * once more blocks arrive. Each test is the necessary part of the matching rule in `planAt`, judged on the section as it
 * stands: a bound the section has already passed (too many blocks, too long, a disqualifying block) cannot be undone by
 * more blocks, and a minimum it has not reached yet (an answer, a list) still can. The incremental renderer holds a heading
 * back while this is true and releases it as a plain block as soon as it is false.
 */
export function mayGroup(bs: Block[], i: number, prose = false): boolean {
  const s = section(bs, i);
  if (!s) return false;
  const open = i + span(s) >= bs.length;
  const text = plain(s.h.text);
  const lvl = s.h.level;
  const body = s.body;
  const min = open ? 0 : 1;
  if (recCard(s, min)) return true;
  // FAQ: a question heading over an answer that holds no heading
  if (/\?\s*$/.test(text) && !body.some((b) => b.type === 'heading') && (open || body.length > 0)) return true;
  // pros and cons: a pros heading over one bullet list
  if (lvl > 1 && PROS.test(text.trim()) && body.length <= 1 && body.every(bulletList) && (open || body.length === 1)) return true;
  // option cards: an h3 over short bullet lists
  if (lvl === 3 && cardable(s, open)) return true;
  // set: a short section of text, outside essays
  return !prose && lvl > 1 && setable(s, min);
}

const textLen = (b: Block): number =>
  b.type === 'paragraph' || b.type === 'quote' || b.type === 'note' || b.type === 'heading'
    ? plain(b.text).length
    : b.type === 'list'
      ? b.items.reduce((n, i) => n + plain(i.text).length, 0)
      : 0;
const shape = (s: Section) => s.body.map((b) => (b.type === 'list' ? (b.ordered ? 'ol' : 'ul') : b.type)).join(',');

/** `min`: as `recCard`'s. */
function setable(s: Section, min = 1): boolean {
  return (
    plain(s.h.text).length <= 70 &&
    s.body.length >= min &&
    s.body.length <= 3 &&
    s.body.every((b) => b.type === 'paragraph' || b.type === 'list' || b.type === 'note') &&
    s.body.reduce((n, b) => n + textLen(b), 0) <= 700
  );
}

/** `open`: the section is still being written, so its list may be to come. */
function cardable(s: Section, open = false): boolean {
  if (plain(s.h.text).length > 60) return false;
  if (!s.body.every((b) => bulletList(b) || boldLabel(b)) || !(open || s.body.some(bulletList))) return false;
  const items = s.body.flatMap((b) => (b.type === 'list' ? b.items : []));
  return items.length <= 12 && items.every((i) => plain(i.text).length <= 160);
}

/** Blocks no essay, letter or post holds. */
export const NOT_ESSAY = new Set<string>(['chart', 'table', 'kpis', 'diagram', 'grid', 'html', 'code', 'cards', 'steps']);

/** What the essay test counts: the paragraphs, the characters in them, and the characters in every block. */
export interface ProseTally {
  paras: number;
  pchars: number;
  all: number;
}

/** Add `b` to the tally. */
export function tallyProse(t: ProseTally, b: Block): void {
  const len = textLen(b);
  if (b.type === 'paragraph') {
    t.paras++;
    t.pchars += len;
  }
  t.all += len;
}

/** Mostly paragraphs, long ones: the shape of an essay, letter or post, given the tally of a page that holds no data block. */
export const proseShape = (t: ProseTally): boolean =>
  t.paras >= 4 && t.pchars >= 1200 && t.pchars / Math.max(1, t.all) >= 0.6 && t.pchars / t.paras >= 140;

/** Mostly paragraphs, no data blocks: an essay, letter or post. */
export function isProse(bs: Block[]): boolean {
  if (bs.some((b) => NOT_ESSAY.has(b.type))) return false;
  const t: ProseTally = { paras: 0, pchars: 0, all: 0 };
  for (const b of bs) tallyProse(t, b);
  return proseShape(t);
}

/** How a page is laid out (spec §7, D80): the reading column of an essay, today's column, or the wide column of a dashboard. */
export type Layout = 'prose' | 'document' | 'dashboard';

/** The top-level blocks that make a page something to look at: with one of them, and no section of prose, a page is a dashboard. */
export const DASH = new Set<string>(['kpis', 'chart', 'table', 'diagram', 'cards', 'steps', 'grid']);

/** Whether a section is an essay's: `proseShape` over the blocks from a `#` or `##` heading to the next one (the lead before the first counts as one). */
export function hasProseSection(bs: Block[]): boolean {
  let t: ProseTally = { paras: 0, pchars: 0, all: 0 };
  for (const b of bs) {
    if (b.type === 'heading' && b.level <= 2) {
      if (proseShape(t)) return true;
      t = { paras: 0, pchars: 0, all: 0 };
    }
    tallyProse(t, b);
  }
  return proseShape(t);
}

/**
 * The layout class of the blocks after the masthead, from the blocks and `@width` alone. `@width wide` is a dashboard on any page
 * (and never prose, as before). Otherwise a page of mostly long paragraphs is `prose`; `@width narrow` keeps every other page in today's
 * column; and a page with a top-level kpis, chart, table, diagram, cards, steps or grid and no section of prose is a `dashboard`. Any other `@width`
 * value is ignored, as an unknown `@theme` is.
 */
export function layoutClass(bs: Block[], meta: Record<string, string>): Layout {
  if (isWide(meta)) return 'dashboard';
  if (isProse(bs)) return 'prose';
  if (meta.width === 'narrow') return 'document';
  return bs.some((b) => DASH.has(b.type)) && !hasProseSection(bs) ? 'dashboard' : 'document';
}

// "Pro: x", "**Do:** x", "Avoid: x": a verdict prefix the writer typed on a list item.
const YES = /^(\*\*)?(pros?|do|advantage|upside|strength)(:\*\*|\*\*:|:)\s*/i;
const NO = /^(\*\*)?(cons?|don't|dont|avoid|drawback|downside|weakness)(:\*\*|\*\*:|:)\s*/i;
const verdict = (t: string): 'yes' | 'no' | '' => (YES.test(t) ? 'yes' : NO.test(t) ? 'no' : '');

/** What `rewind` puts back: the id counter and how many heading ids had been taken. */
export interface CtxMark {
  n: number;
  taken: number;
}

/**
 * One page's drawing state: ids are numbered in document order, so a block must be drawn in order. `render()` draws through the
 * async `block`/`unit`. The incremental renderer draws through `blockSync`/`unitSync`, and `mark`/`rewind` let it draw a unit
 * again with the ids that unit had (internal spec, lede-lang/meta).
 */
export class Ctx {
  private n = 0;
  shift = 0;
  /**
   * The heading ids in the order they were taken, and where each was taken. An id is in use when it was taken before the position
   * being drawn (`taken`), so `mark` and `rewind` only move `taken`: nothing is copied, and a rewind can go forward again to a
   * later mark, as the incremental renderer does when it draws a unit again between two units. The entries past `taken` are the
   * ids of what was drawn there before; drawing the same blocks takes the same ids at the same places.
   */
  private readonly idAt: string[] = [];
  private readonly idPos = new Map<string, number>();
  private taken = 0;
  private readonly doc: LedeDocument;
  private readonly opts: RenderOptions;
  picks: string[];
  /**
   * The page's layout (`layoutClass`, D80): `renderMain` sets it from the blocks, the incremental renderer when the page first shows
   * a dashboard. A dashboard sizes what is drawn for the 64rem column: the cards' and grid cells' charts, and a flow diagram's direction.
   */
  layout: Layout = 'document';
  /** The page is a dashboard. */
  get dash(): boolean {
    return this.layout === 'dashboard';
  }
  /**
   * Set by the incremental renderer only. For a diagram `blockSync` meets, returns the markup of a slot to show in its place
   * (a figure of the right height, the drawing comes later) or null to draw it. A flow diagram cannot be drawn by `blockSync`.
   */
  slot: ((b: DiagramBlock, wide: boolean) => string | null) | null = null;
  /**
   * Set by the incremental renderer only, for itself and for the whole-page render it checks the page against: a flow diagram is laid
   * out once while its block reads the same, however often it is drawn. A page drawn once does not pay for the key.
   */
  cacheLayouts = false;
  /**
   * The page's question fields in source order. `render()` passes the finished page's; the incremental renderer passes an array it
   * grows as fields arrive, so an `export` drawn mid-stream lists the fields read so far (internal spec, lede-lang/meta).
   */
  readonly fields: QuestionBlock[];
  /**
   * The page as written, which a `template`'s filled body and an `export`'s template are drawn from: each field's value (spec §3.2),
   * the templates filled. Worked out when read, from the fields as they are then, so it follows a page still being written.
   */
  get written(): Value[] {
    return blankAnswers(this.fields);
  }

  constructor(doc: LedeDocument, opts: RenderOptions, fields: QuestionBlock[] = fieldsOf(doc.blocks)) {
    this.doc = doc;
    this.opts = opts;
    this.picks = picksOf(doc.blocks);
    this.fields = fields;
  }

  /**
   * The page's title for the export: `@title`, else the first `#` heading, else none. Read when an `export` is drawn (and once for
   * the shell's data block), not when the context is made, so it follows a page still being written.
   */
  get page(): string | undefined {
    // The incremental renderer only appends to `doc.blocks`, so the first h1, once found, stays found and a scan never repeats.
    const bs = this.doc.blocks;
    if (bs !== this.h1Blocks) [this.h1Blocks, this.h1Scan, this.h1Text] = [bs, 0, undefined];
    for (; this.h1Text === undefined && this.h1Scan < bs.length; this.h1Scan++) {
      const b = bs[this.h1Scan];
      if (b.type === 'heading' && b.level === 1) this.h1Text = b.text;
    }
    return plain(this.doc.meta.title || (this.h1Text ?? '')).trim() || undefined;
  }
  private h1Blocks: Block[] | null = null;
  private h1Scan = 0;
  private h1Text: string | undefined = undefined;

  /** The page's status lexicon (`@status`, D80). Worked out when read, from the meta as it is then, so it follows a page still being written. */
  get status(): Status {
    const spec = this.doc.meta.status ?? '';
    if (this.statusMemo?.spec !== spec) this.statusMemo = { spec, fn: statusFor(spec) };
    return this.statusMemo.fn;
  }
  private statusMemo: { spec: string; fn: Status } | undefined = undefined;

  /**
   * Put before every id this context writes. A tab's panel (D85) sets it to the panel's id and `--`, so its ids never meet another tab's
   * and do not depend on them.
   */
  idPrefix = '';
  /** Levels every heading moves down, the title included: 1 in a tab's panel, under the page's own `h1` (D85). */
  base = 0;

  uid(prefix: string): string {
    return `${this.idPrefix}${prefix}${++this.n}`;
  }

  mark(): CtxMark {
    return { n: this.n, taken: this.taken };
  }

  rewind(m: CtxMark): void {
    this.n = m.n;
    this.taken = m.taken;
  }

  private idTaken(id: string): boolean {
    const at = this.idPos.get(id);
    return at !== undefined && at < this.taken && this.idAt[at] === id;
  }

  heading(b: HeadingBlock, cls = ''): string {
    const id = freeId(this.idPrefix + slug(b.text), (x) => this.idTaken(x));
    this.idAt[this.taken] = id;
    this.idPos.set(id, this.taken++);
    const lvl = Math.min(4 + this.base, b.level + this.shift);
    return `<h${lvl} id="${id}"${cls ? ` class="${cls}"` : ''}>${inline(b.text)}</h${lvl}>`;
  }

  /** A grouped unit. Only an FAQ answer can hold a flow diagram, which needs the async path. */
  async unit(u: Exclude<Unit, { kind: 'block' }>): Promise<string> {
    if (u.kind === 'faq' && u.sections.some((s) => s.body.some(holdsFlow))) {
      const inner = async (bs: Block[]) => (await Promise.all(bs.map((b) => this.block(b, false)))).join('');
      const cards = await Promise.all(
        u.sections.map(async (s) => `<section class="card faq">${this.heading(s.h)}${await inner(s.body)}</section>`),
      );
      return `<div class="faqs">${cards.join('')}</div>`;
    }
    return this.unitSync(u);
  }

  unitSync(u: Exclude<Unit, { kind: 'block' }>): string {
    const inner = (bs: Block[]) => bs.map((b) => this.blockSync(b, false)).join('');
    if (u.kind === 'faq' || u.kind === 'set') {
      const cls = u.kind === 'faq' ? 'faq' : 'set';
      const cards = u.sections.map((s) => `<section class="card ${cls}">${this.heading(s.h)}${inner(s.body)}</section>`);
      // Short parallel sections sit side by side; longer ones stack like FAQ cards.
      const small = u.kind === 'set' && u.sections.every((s) => s.body.reduce((n, b) => n + textLen(b), 0) <= 240);
      return small ? `<div class="cards n3">${cards.join('')}</div>` : `<div class="faqs">${cards.join('')}</div>`;
    }
    if (u.kind === 'rec') {
      const [first, ...more] = u.section.body;
      const title = first.type === 'paragraph' && /^\*\*\S.*?\*\*/.test(first.text);
      let head: string;
      if (title) {
        const m = /^\*\*[^*]+\*\*/.exec((first as { text: string }).text)!;
        const rest = (first as { text: string }).text.slice(m[0].length).trim();
        head = `<p class="rec-t">${inline(m[0])}</p>${rest ? `<p>${inline(rest)}</p>` : ''}`;
      } else head = inner([first]);
      return `<section class="card rec">${this.heading(u.section.h)}${head}${inner(more)}</section>`;
    }
    if (u.kind === 'proscons') {
      const side = (s: Section, tone: 'yes' | 'no') =>
        `<section class="card pc ${tone}">${this.heading(s.h)}${list(s.body[0] as ListBlock, tone)}</section>`;
      return `<div class="cards n2">${side(u.pro, 'yes')}${side(u.con, 'no')}</div>`;
    }
    const cards = u.sections.map((s) => {
      const parts: string[] = [];
      let label: 'yes' | 'no' | '' = '';
      for (const b of s.body) {
        if (b.type === 'paragraph') {
          const t = plain(b.text).replace(/:$/, '').trim();
          label = PROS.test(t) ? 'yes' : CONS.test(t) ? 'no' : '';
          parts.push(`<p class="cl${label ? ` ${label}` : ''}">${esc(t)}</p>`);
        } else if (b.type === 'list') {
          parts.push(label ? list(b, label) : verdictGroups(b));
          label = '';
        }
      }
      return `<section class="card opt">${this.heading(s.h)}${parts.join('')}</section>`;
    });
    const n = cards.length;
    return `<div class="cards n${n === 4 || n === 2 ? 2 : 3}">${cards.join('')}</div>`;
  }

  /** A block drawn the way `render()` draws it: a flow diagram is laid out (async), and so is a grid that holds one. */
  async block(b: Block, top: boolean): Promise<string> {
    if (b.type === 'diagram' && b.kind !== 'sequence') {
      if (b.nodes.length === 0) return '';
      const svg = await renderFlow(b, this.uid('d'), this.cacheLayouts, this.dash);
      return top ? svg.replace('<figure class="viz dg-fig', '<figure class="viz dg-fig wide') : svg;
    }
    if (b.type === 'grid') {
      const kids = await Promise.all(b.children.map(async (c) => this.gridKid(b, c, (x) => this.block(x, false))));
      return gridHtml(b, kids);
    }
    if (b.type === 'cards') return this.cards(b, top);
    return this.blockSync(b, top);
  }

  /** Every block but a flow diagram, drawn at once. A diagram the `slot` callback claims is a slot; a flow diagram otherwise throws. */
  // oxlint-disable-next-line eslint/consistent-return -- exhaustive over Block
  blockSync(b: Block, top: boolean): string {
    const wide = top && WIDE.has(b.type) ? ' wide' : '';
    switch (b.type) {
      case 'heading':
        return this.heading(b);
      case 'paragraph':
        return `<p>${inline(b.text)}</p>`;
      case 'list':
        return list(b);
      case 'quote':
        return `<blockquote><p>${inline(b.text)}</p>${b.cite ? `<cite>— ${inline(b.cite)}</cite>` : ''}</blockquote>`;
      case 'note': {
        // The kind of a `!` note (D80) is its label and sets its tone, green or blue; `!!` and `!!!` keep theirs whatever the kind says.
        // The parser gives only a `!` note a kind.
        const label = b.kind ? esc(b.kind) : { note: 'Note', warn: 'Warning', danger: 'Critical' }[b.tone];
        const tone = b.kind ? (NOTE_KINDS.get(b.kind.toLowerCase()) ?? 'note') : b.tone;
        // A note that opens with a bold phrase uses it as its title; a plain note's "Note" label adds nothing then, a kind's does.
        const m = /^\*\*([^*]+[.:!?])\*\*\s*/.exec(b.text);
        if (m && m[0].length < b.text.length) {
          const lbl = tone === 'note' ? `<span class="sr">${label}: </span>` : `<b class="nl">${label}</b>`;
          return `<aside class="note ${tone} titled" role="note">${lbl}<strong class="nt">${inline(m[1])}</strong> ${inline(b.text.slice(m[0].length))}</aside>`;
        }
        return `<aside class="note ${tone}" role="note"><b class="nl">${label}</b>${inline(b.text)}</aside>`;
      }
      case 'rule':
        return '<hr>';
      case 'code':
        return codeBlockHtml(b);
      case 'html': {
        const html = this.opts.unsafeHtml ? b.html : sanitize(b.html, { allowRemote: this.opts.allowRemote });
        return this.idPrefix ? prefixIds(html, this.idPrefix) : html;
      }
      case 'tab':
        return tabPlaceholder(b);
      case 'data':
        return '';
      case 'chart': {
        const d = this.dataFor(b);
        if (!d) return '';
        return renderChart(b, d, this.uid('c'), top && this.dash ? { width: DASH_W } : {});
      }
      case 'table': {
        const d = this.dataFor(b);
        return d ? table(b, d, this.status, this.picks) : '';
      }
      case 'cards':
        return this.cardsSync(b, top);
      case 'steps':
        return steps(b, this.status);
      case 'ask':
        return askHtml(b);
      case 'choose':
        return chooseHtml(b, !!this.opts.shell);
      case 'confirm':
        return confirmHtml(b, !!this.opts.shell);
      case 'param':
        return paramHtml(b);
      case 'toggle':
        return toggleHtml(b);
      case 'bucket':
        return bucketHtml(b);
      case 'template':
        return templateHtml(b, String(this.written[this.fields.indexOf(b)]));
      case 'preset':
        return presetHtml(b, !!this.opts.shell, this.fields);
      case 'decision':
        return decisionHtml(b, this.uid('dc'));
      case 'export':
        return exportHtml(b, serializeExport(b.format, this.page, this.fields, this.written), !!this.opts.shell);
      case 'kpis':
        return kpis(b, wide, top, this.status, this.doc);
      case 'image': {
        // Judged as the browser reads the URL, so `/\host` and a leading control character count as remote.
        const kind = imageSrcKind(b.src);
        const cap = b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : '';
        if (kind === 'bad' || (kind === 'remote' && !this.opts.allowRemote)) {
          const why = kind === 'bad' ? 'Image not loaded' : 'Image not loaded (remote images are off)';
          return `<figure class="img"><div class="img-blocked" role="img" aria-label="${esc(b.alt)}">${why}: ${esc(b.alt)}</div>${cap}</figure>`;
        }
        // A data: image is already in the page, so there is nothing to defer (D80).
        const lazy = kind === 'data' ? '' : ' loading="lazy"';
        return `<figure class="img"><img src="${esc(browserUrl(b.src))}" alt="${esc(b.alt)}"${lazy} decoding="async">${cap}</figure>`;
      }
      case 'grid':
        return gridHtml(
          b,
          b.children.map((c) => this.gridKid(b, c, (x) => this.blockSync(x, false))),
        );
      case 'diagram': {
        const slot = this.slot?.(b, wide !== '');
        if (slot != null) {
          this.uid('d');
          return slot;
        }
        if (b.nodes.length === 0) return '';
        if (b.kind !== 'sequence') throw new Error('blockSync cannot draw a flow diagram: use block()');
        const svg = renderSequence(b, this.uid('d'));
        return wide ? svg.replace('<figure class="viz dg-fig', '<figure class="viz dg-fig wide') : svg;
      }
    }
  }

  /**
   * The data a chart or table draws, or undefined when there is nothing it can draw from: no such set, or one that lacks a column
   * the block reads (the set was redefined below the block, which the parser reports as an error). Such a block draws nothing.
   * A range chart is handed its set either way: its drawer falls back to the data table when a column is not there.
   */
  private dataFor(b: ChartBlock | TableBlock): DataSet | undefined {
    const d = dataSet(this.doc, b.data);
    if (b.type === 'chart' && b.kind === 'range') return d;
    return d && missingColumns(b, d).length === 0 ? d : undefined;
  }

  /**
   * A chart in a cell of the 64rem (1024px) grid is drawn at the cell's own width: the grid's gaps are 16px, and the figure's padding and
   * border take 34px from the cell. On a dashboard page a cell is at least 420px wide (theme.ts `DASH_RULES`), so a grid of three or four
   * draws two to a row.
   */
  private gridKid<T>(b: GridBlock, c: Block, other: (c: Block) => T): string | T {
    const cols = this.dash ? Math.min(b.columns, DASH_GRID_COLS) : b.columns;
    const cellWidth = Math.floor((1024 - 16 * (cols - 1)) / cols) - 34;
    const d = c.type === 'chart' && b.columns >= 2 ? this.dataFor(c) : undefined;
    return c.type === 'chart' && d ? renderChart(c, d, this.uid('c'), { cellWidth }) : other(c);
  }

  /**
   * v0.4 `cards`: a grid of titled cards, 2 or 3 to a row by count (4 make a 2x2), one column
   * at 720px and below like `grid`. Three to a row spans the wide column only when a card holds a chart or table. Each card's blocks
   * render as anywhere else, sized to the card: charts get the card's width, tables stack or
   * tighten against it.
   */
  private cardsFrame(b: CardsBlock, top: boolean) {
    const n = b.items.length;
    const cols = n === 1 ? 1 : n === 2 || n === 4 ? 2 : 3;
    // A trio breaks out of the text column only when a card holds a chart or table that needs the room;
    // cards of prose and bullets stay in the column (D38).
    const needsRoom = b.items.some((c) => c.blocks.some((k) => k.type === 'chart' || k.type === 'table'));
    const wide = top && cols >= 3 && needsRoom;
    const box = wide || this.dash ? 1024 : 736;
    // Card padding and border take 42px; a chart figure's own padding and border take 34px.
    const inner = Math.floor((box - 16 * (cols - 1)) / cols) - 42;
    // A phone card is 400 - 32 (page gutter) - 34 (card padding, border) wide.
    const fit = Math.min(inner, 334);
    return { cols, wide, inner, fit };
  }

  private cardKid<T>(k: Block, f: { inner: number; fit: number }, other: (k: Block) => T): string | T {
    if (k.type === 'chart') {
      const d = this.dataFor(k);
      return d ? renderChart(k, d, this.uid('c'), { cellWidth: f.inner - 34 }) : '';
    }
    if (k.type === 'table') {
      const d = this.dataFor(k);
      return d ? table(k, d, this.status, this.picks, f.fit) : '';
    }
    return other(k);
  }

  /** A card's title. Taken before its children are drawn, so its id is numbered in page order on the async path too. */
  private cardHead(c: CardItem): string {
    return this.heading({ type: 'heading', level: 3, text: c.title, line: c.line });
  }

  private cardHtml(c: CardItem, h: string, kids: string[]): string {
    const rec = /recommended/i.test(plain(c.title)) ? ' rec' : '';
    return `<section class="card lc${rec}">${h}${kids.join('')}</section>`;
  }

  async cards(b: CardsBlock, top: boolean): Promise<string> {
    if (!b.items.length) return '';
    const f = this.cardsFrame(b, top);
    const cards = await Promise.all(
      b.items.map(async (c) => {
        const h = this.cardHead(c);
        const kids = await Promise.all(c.blocks.map(async (k) => this.cardKid(k, f, (x) => this.block(x, false))));
        return this.cardHtml(c, h, kids);
      }),
    );
    return cardsHtml(f, cards);
  }

  cardsSync(b: CardsBlock, top: boolean): string {
    if (!b.items.length) return '';
    const f = this.cardsFrame(b, top);
    const cards = b.items.map((c) => {
      const h = this.cardHead(c);
      return this.cardHtml(
        c,
        h,
        c.blocks.map((k) => this.cardKid(k, f, (x) => this.blockSync(x, false))),
      );
    });
    return cardsHtml(f, cards);
  }
}

function cardsHtml(f: { wide: boolean; cols: number }, cards: string[]): string {
  return `<div class="cards lcards${f.wide ? ' wide' : ''}" style="--cols:${f.cols}">${cards.join('')}</div>`;
}

function gridHtml(b: GridBlock, kids: string[]): string {
  return `<div class="lgrid wide" style="--cols:${b.columns}">${kids.join('')}</div>`;
}

/** A flow diagram that `render()` lays out, in `b` or in a grid `b` holds. */
export function holdsFlow(b: Block): boolean {
  return b.type === 'diagram' ? b.kind !== 'sequence' && b.nodes.length > 0 : b.type === 'grid' && b.children.some(holdsFlow);
}

// ---------------------------------------------------------------- steps and chips

/** v0.4 `step` lines: numbered step cards; the deadline is always a chip, a status word a status chip. */
function steps(b: StepsBlock, st: Status): string {
  if (!b.items.length) return '';
  const items = b.items
    .map((s, i) => {
      const due = s.due.trim() ? chip(st, s.due, true) : '';
      const note = s.note.trim() ? `<div class="sn">${inline(s.note)}</div>` : '';
      return `<li><span class="n">${i + 1}</span><div class="st"><b>${inline(s.title)}</b>${due}</div>${note}</li>`;
    })
    .join('');
  return `<ol class="steps cards sx">${items}</ol>`;
}

// A date or time phrase: an optional lead word (by, due, until), then only date/time tokens.
// At least one token must be unambiguous (a clock time, an ISO date, a month or weekday name,
// today/tomorrow/EOD, Q3, week 4); bare numbers and years only ride along.
const MONTHS =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const WDAYS = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const STRONG = new RegExp(
  `^(?:\\d{4}-\\d{2}-\\d{2}(?:t\\d{1,2}:\\d{2}(?::\\d{2})?z?)?|\\d{1,2}:\\d{2}(?::\\d{2})?(?:[ap]\\.?m\\.?)?(?:[-–]\\d{1,2}:\\d{2})?|\\d{1,2}(?:[ap]\\.?m\\.?)|(?:${MONTHS})\\.?|(?:${WDAYS})\\.?|today|tonight|tomorrow|yesterday|eod|eow|eom|cob|noon|midnight|q[1-4]|h[12]|fy\\d{2,4}|t[+-]\\d\\S*|\\u0003)$`,
  'i',
);
const WEAK = /^(?:\d{1,2}(?:st|nd|rd|th)?|\d{4}|utc(?:[+-]\d{1,2})?|gmt|[ecmp][sd]t|bst|cet|cest|ist|z|at|on|of|the|-|–|—|to)$/i;
const PHRASE = new RegExp(
  `\\b(?:end of (?:day|week|month|quarter|year|sprint)|(?:this|next|last) (?:week|month|quarter|year|sprint|${WDAYS})|(?:week|day|sprint) \\d+)\\b`,
  'gi',
);
const LEAD_WORD = /^(?:by|due|due by|until|till|before|after|from|starting|starts|ends?|eta|deadline|no later than|nlt)\s*:?\s+/i;

export function dateLike(raw: string): boolean {
  let t = plain(raw).trim().replace(/[.]$/, '');
  if (!t || t.length > 40) return false;
  t = t.replace(PHRASE, ' \u0003 ').trim().replace(LEAD_WORD, '');
  const toks = t.split(/[\s,/]+/).filter(Boolean);
  if (!toks.length || !toks.every((k) => STRONG.test(k) || WEAK.test(k))) return false;
  return toks.some((k) => STRONG.test(k));
}

/** A status word's pill: the word stays the text, the tone is a class. */
const pill = (tone: StatusTone, raw: string): string => `<span class="pill ${tone}">${inline(raw)}</span>`;

/** A status word as a status pill, a date/time phrase as a neutral chip; `force` chips any text. */
function chip(st: Status, raw: string, force = false): string {
  const hit = st(raw);
  if (hit) return pill(hit, raw);
  if (force || dateLike(raw)) return `<span class="chip">${inline(raw)}</span>`;
  return '';
}

// ---------------------------------------------------------------- lists

function li(i: ListItem, inner = '', cls = ''): string {
  const text = inline(i.text);
  const v = verdict(i.text);
  const c = [...new Set([cls, v, i.checked === null ? '' : 't'].filter(Boolean))].join(' ');
  const attr = c ? ` class="${c}"` : '';
  if (i.checked === null) return `<li${attr}>${text}${inner}</li>`;
  return `<li${attr}><span class="box-c${i.checked ? ' on' : ''}" role="img" aria-label="${i.checked ? 'done' : 'not done'}"></span><span>${text}</span>${inner}</li>`;
}

const LEAD = /^\*\*(\S(?:.*?\S)?)\*\*/;

/** An ordered list whose every item opens with a bold lead-in and has sub-items or at least 120 characters. */
function stepCards(b: ListBlock, groups: { parent: ListItem; subs: ListItem[] }[]): boolean {
  return (
    b.ordered &&
    groups.length > 0 &&
    groups.every(
      ({ parent, subs }) => parent.checked === null && LEAD.test(parent.text) && (subs.length > 0 || plain(parent.text).length >= 120),
    )
  );
}

/** Group flat `level: 2` runs under their parent item; `tone` marks every item as a pro or a con. */
function list(b: ListBlock, tone?: 'yes' | 'no'): string {
  const out: string[] = [];
  const items = b.items;
  const groups: { parent: ListItem; subs: ListItem[] }[] = [];
  for (let k = 0; k < items.length;) {
    const parent = items[k++];
    const subs: ListItem[] = [];
    while (k < items.length && items[k].level === 2) subs.push(items[k++]);
    groups.push({ parent, subs });
  }
  const cards = !tone && stepCards(b, groups);
  for (const [gi, { parent, subs }] of groups.entries()) {
    let inner = '';
    if (subs.length) {
      const ord = subs[0].ordered === true;
      const tasks = subs.some((s) => s.checked !== null);
      const kids = subs.map((s) => li(s)).join('');
      inner = ord
        ? `<ol class="sub${b.ordered ? ' nested' : ' alpha'}${tasks ? ' tasks' : ''}">${kids}</ol>`
        : `<ul class="sub${tasks ? ' tasks' : ''}">${kids}</ul>`;
    }
    if (cards) {
      const m = LEAD.exec(parent.text) as RegExpExecArray;
      const text = parent.text.slice(m[0].length).trim();
      const body = `${text ? inline(text) : ''}${inner}`;
      out.push(`<li><span class="n">${b.start + gi}</span><b>${inline(m[1])}</b>${body ? `<div>${body}</div>` : ''}</li>`);
    } else out.push(li(parent, inner, tone ?? ''));
  }
  const top = items.filter((i) => i.level !== 2);
  const tasks = top.some((i) => i.checked !== null);
  const cls = [tasks ? 'tasks' : '', tone ? `marks ${tone}` : '', !tone && top.some((i) => verdict(i.text)) ? 'marks' : '']
    .filter(Boolean)
    .join(' ');
  if (cards)
    return `<ol class="steps cards"${b.start !== 1 ? ` start="${b.start}" style="counter-reset:step ${b.start - 1}"` : ''}>${out.join('')}</ol>`;
  if (b.ordered)
    return `<ol${b.start !== 1 ? ` start="${b.start}" style="counter-reset:step ${b.start - 1}"` : ''}${tasks ? ' class="tasks"' : ''}>${out.join('')}</ol>`;
  return `<ul${cls ? ` class="${cls}"` : ''}>${out.join('')}</ul>`;
}

/** A card list whose items carry Pro:/Con: prefixes splits into labelled groups, prefix dropped. */
function verdictGroups(b: ListBlock): string {
  const top = b.items.filter((i) => i.level !== 2);
  if (!top.some((i) => verdict(i.text)) || b.items.some((i) => i.level === 2)) return list(b);
  const out: string[] = [];
  let run: ListItem[] = [];
  let cur = '';
  const flush = () => {
    if (!run.length) return;
    const tone = cur as 'yes' | 'no' | '';
    const isPro = run.every((i) => /^(\*\*)?pros?\b/i.test(i.text));
    const isCon = run.every((i) => /^(\*\*)?cons?\b/i.test(i.text));
    if (isPro || isCon) out.push(`<p class="cl ${tone}">${isPro ? 'Pros' : 'Cons'}</p>`);
    const items = run.map((i) =>
      isPro || isCon ? { ...i, text: i.text.replace(tone === 'yes' ? YES : NO, '').replace(/^[a-z]/, (c) => c.toUpperCase()) } : i,
    );
    out.push(tone ? list({ ...b, items }, tone) : list({ ...b, items }));
    run = [];
  };
  for (const i of top) {
    const v = verdict(i.text);
    if (v !== cur) flush();
    cur = v;
    run.push(i);
  }
  flush();
  return out.join('');
}

// ---------------------------------------------------------------- metrics

// A change that starts with a sign or a number is a delta; anything else is a short note.
const DELTA = /^[+\-−±▲▼↑↓]?\s*[$€£¥]?\d/;

function kpis(b: KpiBlock, wide: string, top: boolean, st: Status, doc: LedeDocument): string {
  const hero = top && b.items.length === 1;
  const cells = b.items.map((k) => {
    const dir = /^[+▲↑]/.test(k.delta) ? 'up' : /^[-−▼↓]/.test(k.delta) ? 'down' : '';
    const glyph = dir === 'up' ? '▲ ' : dir === 'down' ? '▼ ' : '';
    const tone = k.tone && k.tone !== 'neutral' ? ` ${k.tone}` : '';
    const sr = k.tone === 'good' ? '<span class="sr"> (good)</span>' : k.tone === 'bad' ? '<span class="sr"> (bad)</span>' : '';
    // A field that is only a status word or a date/time phrase is a chip (F.5), checked before
    // DELTA, which would take "2026-05-18" or "03:00" for a change.
    const dchip = k.delta ? chip(st, k.delta) : '';
    const isDelta = !dchip && DELTA.test(k.delta);
    const delta = k.delta && isDelta ? `<span class="kd${tone}">${glyph}${inline(k.delta.replace(/^[▲▼↑↓]\s*/, ''))}${sr}</span>` : '';
    const notes = [k.delta && !isDelta ? `${dchip || inline(k.delta)}${sr}` : '', k.note ? chip(st, k.note) || inline(k.note) : ''].filter(
      Boolean,
    );
    // With no numeric change to carry it, the tone describes the metric itself.
    const vt = tone && (!isDelta || hero) ? tone : '';
    // The value is formatted, then its visible length goes out as --kvn so CSS can size it to fit.
    // A value of 5 characters or fewer cannot overflow at any size, so it carries no count and
    // CSS falls back to the cap.
    // A bare four-digit 1900-2100 value is a year far more often than a count.
    const value = /^(19|20)\d{2}$/.test(k.value.trim()) ? k.value : fmtCell(k.value, k.label);
    const n = Array.from(plain(value)).length;
    // Text values (names, ids, regions) wrap instead of shrinking below a readable size.
    const long = /[A-Za-z]{4,}/.test(value) && n > 8 ? ' long' : '';
    // A hero value that is a phrase between two numbers (`482 of 483`) reads as a phrase, not one figure: a smaller cap than a lone number's (D86).
    const words = hero && !long && n > 5 && /\d\s+[A-Za-z]+\s+\d/.test(plain(value)) ? ' words' : '';
    // D89: a sparkline sits after the value on its line, so the value is sized to the room that is left: its box always carries the length.
    const spark = k.spark ? sparkSvg(dataSet(doc, k.spark.data), k.spark.column) : '';
    const kv = `<span class="kv${long}${words}${vt}"${n > 5 && !spark ? ` style="--kvn:${n}"` : ''}>${inline(value)}</span>`;
    return `<div class="kpi${hero ? ' hero' : ''}"><span class="kl">${inline(k.label)}</span>${spark ? `<span class="kr"><span class="kvw" style="--kvn:${n}">${kv}</span>${spark}</span>` : kv}${k.bar ? kbar(k.value, k.tone) : ''}${delta}${notes.map((note) => `<span class="kn">${note}</span>`).join('')}</div>`;
  });
  return `<div class="kpis${hero ? ' solo' : ''}${wide}">${cells.join('')}</div>`;
}

/** `kpi ... | bar`: a progress bar under the value, filled to a percent or a 0-100 number. */
function kbar(value: string, tone: Kpi['tone']): string {
  const v = num(value);
  if (v === null || v < 0 || v > 100 || !/^\s*[+-]?[\d.,]+\s*%?\s*$/.test(plain(value))) return '';
  const t = tone ? ` ${tone}` : '';
  return `<span class="kbar${t}" aria-hidden="true"><i style="width:${Math.round(v * 10) / 10}%"></i></span>`;
}

// ---------------------------------------------------------------- tables

const BOLD_CELL = /^\s*\*\*[^*]+\*\*\s*$/;

/** Where `pickStep` stands: the names found so far, and whether the last heading opens a Recommendation-like section. */
export interface PickScan {
  picks: string[];
  underRec: boolean;
}

/** Names a page recommends: a note or paragraph opening "Choose X", "Recommend X", "Go with X", "Use X". */
export function picksOf(bs: Block[]): string[] {
  const scan: PickScan = { picks: [], underRec: false };
  for (const b of bs) pickStep(scan, b);
  return scan.picks;
}

const pickRe = (verbs: string) =>
  new RegExp(`^(?:we\\s+)?(?:${verbs})\\s+(.+?)(?:[.,;:!(]|\\s+(?:with|because|mainly|for|over|as|and|now|today|instead)\\b|$)`, 'i');
/** The pick a note names, and the wider set a paragraph under a recommendation heading may use ("Use X"). */
const PICK_IN_NOTE = pickRe('choose|recommend(?:ation)?:?|go with|pick|adopt');
const PICK_UNDER_REC = pickRe('choose|recommend(?:ation)?:?|go with|pick|adopt|use|buy|select');

/** Read the next block of a page for `picksOf`. Blocks must come in order, once each. */
export function pickStep(scan: PickScan, b: Block): void {
  // A note may say "Choose X" anywhere; a paragraph counts only under a Recommendation or
  // Decision heading, and only there does a plain imperative ("Use X") count, since runbooks
  // are full of "Use X" steps.
  if (b.type === 'heading') scan.underRec = /recommend|decision|verdict|choice|conclusion/i.test(b.text);
  if (b.type !== 'note' && !(b.type === 'paragraph' && scan.underRec)) return;
  const m = (scan.underRec ? PICK_UNDER_REC : PICK_IN_NOTE).exec(
    // A note's kind word is the one that was written in front of its text (`! Recommendation: SQS`).
    plain(b.type === 'note' && b.kind ? `${b.kind}: ${b.text}` : b.text)
      .replace(/^\s*recommendation:\s*/i, 'choose ')
      .trim(),
  );
  if (m && m[1].length <= 40) scan.picks.push(m[1].trim().toLowerCase());
}

function keyMatch(cellText: string, pick: string): boolean {
  const c = cellText
    .trim()
    .toLowerCase()
    .replace(/\s*\(.*\)$/, '');
  if (!c || !pick) return false;
  const re = (s: string) => new RegExp(`(^|\\W)${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\W|$)`);
  return c === pick || re(pick).test(c) || re(c).test(pick);
}

const TIME_LIKE =
  /^(\d{1,2}:\d{2}|\d{4}-\d{2}-\d{2}|mon(day)?|tue(s(day)?)?|wed(nesday)?|thu(r(s(day)?)?)?|fri(day)?|sat(urday)?|sun(day)?|day \d+|week \d+|t\+.+)$/i;

/** A two-column table whose first column is a time in every row reads as a vertical timeline. */
function timeLike(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => TIME_LIKE.test(plain(c).trim()));
}

function timeline(b: TableBlock, rows: string[][], idx: number[], head0: string, st: Status): string {
  const items = rows
    .map((r) => {
      const [t, e] = [r[idx[0]] ?? '', r[idx[1]] ?? ''];
      const em = BOLD_CELL.test(t) || BOLD_CELL.test(e);
      return `<li${em ? ' class="em"' : ''}><time>${inline(t)}</time><span>${cell(st, e)}</span></li>`;
    })
    .join('');
  const cap = b.title ? `<p class="tl-cap">${inline(b.title)}</p>` : '';
  // A header such as "Time (UTC)" carries information the rows do not repeat: keep it as a note.
  const unit = /\(.+\)/.test(plain(head0)) ? `<p class="tl-unit">${inline(head0)}</p>` : '';
  return `<div class="tlwrap">${cap}${unit}<ol class="timeline">${items}</ol></div>`;
}

/** Heat step 1..5 for each value by rank within its column; ties share the average rank. */
function heatLevels(vals: (number | null)[]): (number | null)[] {
  const xs = vals.filter((v): v is number => v !== null).toSorted((a, c) => a - c);
  const n = xs.length;
  /** Where each value starts and ends in the sorted list; equal values share the middle of their run. */
  const runs = new Map<number, [number, number]>();
  xs.forEach((v, i) => runs.set(v, [runs.get(v)?.[0] ?? i, i]));
  return vals.map((v) => {
    if (v === null) return null;
    if (n < 2) return 3;
    const [first, last] = runs.get(v)!;
    return 1 + Math.round(((first + last) / 2 / (n - 1)) * 4);
  });
}

/**
 * Bar length as a percent of the cell: the value itself when every value ends in %, else value /
 * column max. `targets` (from `target=`) share the scale: they raise the max (or, for percents,
 * the 100 the bars are measured against) and come back on the same scale as `ticks`.
 */
function barPercents(raws: string[], targets: (number | null)[] = []): (string | null)[] & { ticks?: (string | null)[] } {
  const filled = raws.filter((r) => r !== '');
  const pct = filled.length > 0 && filled.every((r) => /%\s*$/.test(r));
  const vals = raws.map((r) => (r === '' ? null : num(r)));
  const tmax = maxOf(
    targets.filter((v): v is number => v !== null),
    0,
  );
  const max = pct
    ? Math.max(100, tmax)
    : maxOf(
        vals.filter((v): v is number => v !== null),
        tmax,
      );
  const at = (v: number | null) => {
    if (v === null) return null;
    const p = max > 0 ? (v / max) * 100 : 0;
    return `${Math.round(Math.min(100, Math.max(0, p)) * 10) / 10}%`;
  };
  const out: (string | null)[] & { ticks?: (string | null)[] } = vals.map(at);
  if (targets.length) out.ticks = targets.map(at);
  return out;
}

/** `fit`: the narrowest width the table must read at (the 368px phone column, or a card). */
function table(b: TableBlock, d: DataSet, page: Status, picks: string[] = [], fit = 364): string {
  // Every cell's tone is asked for by the width estimate, the row marks and the cell itself: look each value up once.
  const tones = new Map<string, StatusTone | undefined>();
  const st: Status = (raw) => {
    if (!tones.has(raw)) tones.set(raw, page(raw));
    return tones.get(raw);
  };
  const cols = b.cols ?? d.columns;
  const idx = cols.map((c) => d.columns.indexOf(c));
  let rows = [...d.rows];
  // A closing row that sums the table ("Total") is not one of the rows: it stays last through `sort=` and `limit=`,
  // takes no heat tint or bar, and is never read as the chosen row (D79).
  const total = rows.length > 2 && TOTAL_ROW.test(plain(rows[rows.length - 1][idx[0]] ?? '').trim()) ? rows.pop()! : null;
  if (b.sort) {
    const i = d.columns.indexOf(b.sort.col);
    const numeric = rows.every((r) => r[i] === '' || cellNum(r[i]) !== null);
    rows.sort((r1, r2) => {
      const c = numeric ? (cellNum(r1[i]) ?? -Infinity) - (cellNum(r2[i]) ?? -Infinity) : r1[i].localeCompare(r2[i]);
      return b.sort!.desc ? -c : c;
    });
  }
  if (b.limit) rows = rows.slice(0, b.limit);
  if (total) rows.push(total);
  /** The cell of a data row as a quantity; the total row's cells are not ranked or scaled. */
  const qty = (r: string[], i: number): string => (r === total ? '' : bareCell(r[i]));
  if (!b.heat && !b.bars && cols.length === 2 && rows.length > 0 && rows.length <= 14 && timeLike(rows.map((r) => r[idx[0]] ?? '')))
    return timeline(b, rows, idx, cols[0], st);
  // A number set in bold or italic ("**5,870**", a total) is still a number: it aligns, ranks and formats as one.
  const numeric = idx.map(
    (i) => rows.length > 0 && rows.every((r) => r[i] === '' || cellNum(r[i]) !== null) && rows.some((r) => r[i] !== ''),
  );
  // A column of bare four-digit 1900-2100 integers is a column of years, whatever its header says.
  const yearCol = idx.map(
    (i) => rows.length > 0 && rows.every((r) => r[i] === '' || /^(19|20)\d{2}$/.test(bareCell(r[i]))) && rows.some((r) => r[i] !== ''),
  );
  const hdr = cols.map((c, j) => (yearCol[j] ? 'year' : c));
  // The first column names the row when it is text or a unique key (a version, a year): a row
  // header, left-aligned, sticky when the table scrolls.
  const rowHead = cols.length > 1 && (!numeric[0] || new Set(rows.map((r) => r[idx[0]])).size === rows.length);
  if (rowHead) numeric[0] = false;
  // Short single-token values (dates, ids, versions) never break mid-token.
  const nowrap = idx.map(
    (i, j) => !numeric[j] && rows.length > 0 && rows.every((r) => !/\s/.test(plain(r[i] ?? '').trim()) && plain(r[i] ?? '').length <= 16),
  );
  // Phone: the table's width in the compact phone style (13px cells, headers wrapping between
  // words). Wider than the 368px column, it stacks into one labelled card per row.
  const words = (s: string) => plain(s).split(/\s+/);
  const est = idx.reduce((sum, i, j) => {
    const head = maxOf(words(cols[j]).map((w) => textWidth(w.toUpperCase(), 11, { bold: true }) * 1.1));
    const cellW = (raw: string) => {
      const tone = st(raw);
      const chipped = !!tone || (!(j === 0 && rowHead) && dateLike(raw));
      // A date chip is bold with a border and 8px side padding, wider than a status pill: 38 keeps a date column from overflowing at 400px.
      const full = Math.max(
        textWidth(plain(fmtCell(raw, hdr[j])), 13) + (tone ? 24 : chipped ? 38 : 0),
        b.bars?.includes(cols[j]) ? 80 : 0,
      );
      if (numeric[j] || nowrap[j] || chipped) return full;
      return Math.min(
        full,
        maxOf(
          words(raw).map((w) => textWidth(w, 13)),
          100,
        ),
      );
    };
    // 6% margin: the width table is approximate, and a near miss scrolls sideways.
    return (
      sum +
      maxOf(
        rows.map((r) => cellW(r[i] ?? '')),
        head,
      ) *
        1.06 +
      14
    );
  }, 0);
  // A number-heavy table that nearly fits stays a table in a tighter style (12px, 5px padding):
  // twelve stacked cards of four numbers read worse than one dense grid.
  const numCols = numeric.filter(Boolean).length;
  const tightW = ((est - 14 * cols.length) * 12) / 13 + 10 * cols.length;
  const tight = est > fit && numCols * 2 >= cols.length - 1 && tightW <= fit - 2;
  const stack = cols.length >= 3 && est > fit && !tight;
  // Stacked cards set short fields two to a line, label above value.
  // per column, so every card has the same layout.
  const wideCol = idx.map((i, j) => plain(cols[j]).length > 26 || rows.some((r) => plain(r[i] ?? '').length > 20));
  // Emphasis inferred from content: a fully bold cell marks the chosen row; a blocking status
  // word marks a problem row. Only a minority of rows is ever emphasized.
  const marks = rows.map((r) => {
    if (r === total) return '';
    const cells = idx.map((i) => r[i] ?? '');
    if (cells.some((c) => st(c) === 'bad')) return 'bad';
    if (cells.some((c) => st(c) === 'warn' && /^(at risk|delayed|slipping|behind|overdue)$/i.test(norm(c)))) return 'warn';
    if (cells.some((c) => BOLD_CELL.test(c))) return 'pick';
    return '';
  });
  // A pick that equals a column header tints that column instead of a row.
  const colKey = (j: number) => plain(cols[j]).trim().toLowerCase();
  const pickCol = cols.map((_, j) => rowHead && j > 0 && picks.includes(colKey(j)));
  // "Choose X." elsewhere on the page names the chosen row when exactly one row's key matches.
  if (rowHead && !marks.includes('pick')) {
    for (const p of picks) {
      if (cols.some((_, j) => j > 0 && colKey(j) === p)) continue;
      const hit = rows.map((r, ri) => (keyMatch(plain(r[idx[0]] ?? ''), p) ? ri : -1)).filter((ri) => ri >= 0);
      if (hit.length === 1 && !marks[hit[0]]) {
        marks[hit[0]] = 'pick';
        break;
      }
    }
  }
  // heat: numeric columns tinted by rank; bar=: numeric columns drawn as inline bars.
  const byName = (want: string[]) => cols.map((c) => want.some((w) => plain(w).trim().toLowerCase() === plain(c).trim().toLowerCase()));
  const heatOn = !b.heat ? cols.map(() => false) : b.heat === true ? cols.map(() => true) : byName(b.heat);
  const barOn = b.bars?.length ? byName(b.bars) : cols.map(() => false);
  const level = cols.map((_, j) => (heatOn[j] && numeric[j] ? heatLevels(rows.map((r) => num(qty(r, idx[j])))) : null));
  // target=col: each row's tick on its bar, on the bar's scale. Ignored without bars or when the
  // column is missing or not numeric.
  const ti = b.targetCol && b.bars?.length ? d.columns.indexOf(b.targetCol) : -1;
  const tvals =
    ti >= 0 && rows.some((r) => qty(r, ti) !== '') && rows.every((r) => qty(r, ti) === '' || num(qty(r, ti)) !== null)
      ? rows.map((r) => num(qty(r, ti)))
      : [];
  const bar = cols.map((_, j) =>
    barOn[j] && numeric[j]
      ? barPercents(
          rows.map((r) => qty(r, idx[j])),
          tvals,
        )
      : null,
  );
  // The widest number of the bar columns, in digits: every bar cell reserves it, so the tracks beside them line up.
  const barNw = maxOf(
    bar.flatMap((col, j) => (col ? rows.map((r) => fmtCell(qty(r, idx[j]), hdr[j]).length) : [])),
    0,
  );
  const hot = marks.filter(Boolean).length;
  const use = hot > 0 && hot * 2 <= rows.length;
  const role = (r: string) => (stack ? ` role="${r}"` : '');
  const head = cols
    .map(
      (c, j) =>
        `<th scope="col"${numeric[j] || pickCol[j] ? ` class="${[numeric[j] ? 'n' : '', pickCol[j] ? 'pick' : ''].filter(Boolean).join(' ')}"` : ''}${role('columnheader')}>${inline(c)}</th>`,
    )
    .join('');
  const body = rows
    .map((r, ri) => {
      const cells = idx
        .map((i, j) => {
          const label = stack ? ` data-label="${esc(plain(cols[j]))}"` : '';
          if (j === 0 && rowHead) return `<th scope="row"${role('rowheader')}>${cell(st, r[i] ?? '', hdr[j])}</th>`;
          const lv = level[j]?.[ri];
          const tc = [
            numeric[j] ? 'n' : nowrap[j] ? 'nw' : '',
            stack && wideCol[j] ? 'w' : '',
            lv ? `h${lv}` : '',
            pickCol[j] ? 'pick' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const bp = bar[j]?.[ri];
          const tk = bar[j]?.ticks?.[ri];
          const tick = tk
            ? `<b class="tg" style="--t:${tk}"><span class="sr">target ${esc(fmtCell(bareCell(r[ti]), plain(b.targetCol ?? '')))}</span></b>`
            : '';
          const inner = bp
            ? `<span class="cb${bar[j]?.ticks ? ' tgt' : ''}" style="--p:${bp}"><i></i>${tick}${cell(st, r[i] ?? '', hdr[j], true)}</span>`
            : cell(st, r[i] ?? '', hdr[j], true);
          return `<td${tc ? ` class="${tc}"` : ''}${label}${role('cell')}>${inner}</td>`;
        })
        .join('');
      const m = use ? marks[ri] : '';
      // The total row is ruled off and set heavier, as a ledger does.
      const rc = [m ? `hl ${m}` : '', r === total ? 'tot' : ''].filter(Boolean).join(' ');
      return `<tr${rc ? ` class="${rc}"` : ''}${role('row')}>${cells}</tr>`;
    })
    .join('');
  const cap = b.title ? `<caption>${inline(b.title)}</caption>` : '';
  // Five or more short fields per card go three to a line.
  const trio = stack && !wideCol.some(Boolean) && cols.length - (rowHead ? 1 : 0) >= 5;
  const cls = ['lt', stack ? 'stack' : '', trio ? 'trio' : '', tight ? 'tight' : '', rowHead ? 'rh' : ''].filter(Boolean).join(' ');
  const legend = level.some(Boolean)
    ? '<div class="heat-legend"><i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i><i class="h5"></i> low → high</div>'
    : '';
  const tbl = `<div class="scroll tbl${stack ? ' stack' : ''}" tabindex="0" role="region" aria-label="${esc(plain(b.title ?? (d.name.startsWith('_') ? 'Table' : `${d.name} table`)))}"><table class="${cls}"${barNw ? ` style="--nw:${barNw}ch"` : ''}${role('table')}>${cap}<thead${role('rowgroup')}><tr${role('row')}>${head}</tr></thead><tbody${role('rowgroup')}>${body}</tbody></table></div>`;
  return legend ? `<div class="tblx">${tbl}${legend}</div>` : tbl;
}

/** The whole first cell of a row that sums the table. */
const TOTAL_ROW = /^((grand |sub)?totals?|sum|overall):?$/i;

// Status words in a table cell render as a labeled pill. The word stays the text, so the
// meaning never depends on color; writers get this for free by typing the status.
const STATUS: [RegExp, StatusTone][] = [
  [
    /^(done|complete|completed|shipped|ready|on track|pass|passed|passing|go|healthy|ok|green|approved|live|resolved|met|available|enabled|stable|fixed|merged|recommended|chosen|winner|ahead)$/i,
    'good',
  ],
  [
    /^(at risk|in progress|pending|partial|degraded|yellow|amber|in review|review|delayed|slipping|warning|investigating|monitoring|planned|draft|beta|watch|mitigated|behind|caution)$/i,
    'warn',
  ],
  [
    /^(blocked|failed|fail|failing|no-go|no go|not ready|not met|off track|red|critical|breached|missed|down|outage|rejected|deprecated|overdue|open incident|sev1|sev 1|p0|exhausted)$/i,
    'bad',
  ],
  [/^(not started|todo|to do|tbd|skipped|paused|on hold)$/i, 'neutral'],
];

const norm = (raw: string) => plain(raw).trim().replace(/[.!]$/, '');
/** The tone of a status word, or undefined when `raw` is not one. */
export type Status = (raw: string) => StatusTone | undefined;
/** The built-in tone of a status word already through `norm`. */
const builtinTone = (word: string): StatusTone | undefined => STATUS.find(([re]) => re.test(word))?.[1];
const builtinStatus: Status = (raw) => builtinTone(norm(raw));

/**
 * The status lexicon of a page: its `@status` words first (D80), matched like the built-in ones (case-insensitive, spaces collapsed,
 * a closing `.` or `!` ignored), then the built-in lexicon. A page without `@status` gets the built-in function itself.
 */
function statusFor(spec: string): Status {
  const own = new Map(readStatus(spec).entries.map(([word, tone]) => [statusKey(word), tone]));
  if (own.size === 0) return builtinStatus;
  return (raw) => {
    const word = norm(raw);
    return own.get(statusKey(word)) ?? builtinTone(word);
  };
}

/** `dates`: a cell that is only a date/time phrase becomes a neutral chip (not in row headers or timelines). */
function cell(st: Status, raw: string, header = '', dates = false): string {
  const hit = st(raw);
  if (hit) return pill(hit, raw);
  if (dates && dateLike(raw)) return `<span class="chip">${inline(raw)}</span>`;
  const em = EM.exec(raw.trim());
  return inline(em ? `${em[1]}${fmtCell(em[2], header)}${em[1]}` : fmtCell(raw, header));
}

/** A whole cell set in bold or italic: the marker and the text inside it. */
const EM = /^(\*{1,2})([^*]+)\1$/;

const ALLOWED = {
  allowedTags: [
    'a',
    'abbr',
    'b',
    'blockquote',
    'br',
    'caption',
    'cite',
    'code',
    'col',
    'colgroup',
    'dd',
    'del',
    'details',
    'dfn',
    'div',
    'dl',
    'dt',
    'em',
    'figcaption',
    'figure',
    'h2',
    'h3',
    'h4',
    'hr',
    'i',
    'img',
    'ins',
    'kbd',
    'li',
    'mark',
    'ol',
    'p',
    'pre',
    's',
    'samp',
    'small',
    'span',
    'strong',
    'sub',
    'summary',
    'sup',
    'table',
    'tbody',
    'td',
    'tfoot',
    'th',
    'thead',
    'time',
    'tr',
    'u',
    'ul',
    'var',
    'progress',
    'meter',
  ],
  allowedAttributes: {
    a: ['href', 'title'],
    img: ['src', 'alt', 'width', 'height'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan', 'scope'],
    time: ['datetime'],
    progress: ['value', 'max'],
    meter: ['value', 'min', 'max', 'low', 'high', 'optimum'],
    '*': ['class', 'id', 'title', 'lang'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  // Images: data: URIs and relative paths only. A remote src is a fetch the viewer's browser
  // makes on load, which is how injected content exfiltrates data, so it needs allowRemote.
  allowedSchemesByTag: { img: ['data'] },
  allowProtocolRelative: false,
  // The data: scheme is allowed for images only, so a data: src that is not an image is dropped (D49).
  transformTags: {
    img: (tagName: string, attribs: sanitizeHtml.Attributes) => {
      const { src, ...rest } = attribs;
      return { tagName, attribs: src === undefined || imageSrcKind(src) !== 'bad' ? attribs : rest };
    },
  },
};

export function sanitize(html: string, opts: { allowRemote?: boolean | undefined } = {}): string {
  if (!opts.allowRemote) return sanitizeHtml(html, ALLOWED);
  return sanitizeHtml(html, { ...ALLOWED, allowedSchemesByTag: { img: ['data', 'http', 'https'] } });
}

export { RUNTIME, RUNTIME_SHA256 } from './shell-runtime.ts';
export { wantsShell } from './shell.ts';
export { css } from './theme.ts';
export { HIGHLIGHT_LANGS, TOKEN_KINDS, highlights, tokenize, type Token, type TokenKind } from './highlight.ts';
export { layoutFlow } from './diagram.ts';
export { setLayoutEngine, type LayoutFn } from './elk.ts';
export {
  createIncremental,
  type Incremental,
  type IncrementalEnd,
  type IncrementalOp,
  type IncrementalOptions,
  type Pushed,
  type SettleCause,
} from './incremental.ts';
export { niceTicks } from './chart.ts';
