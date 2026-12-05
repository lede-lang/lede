// The audit of D49 and the documents of its corpus, shared by security-corpus.test.ts and the streaming viewer's corpus check
// (packages/stream/test/corpus.test.ts). Not a `*.test.ts`, so the runner does not collect it.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Parser } from 'htmlparser2';
import { HEX_COLOR, fieldsOf, type LedeDocument } from '@lede-lang/core';

export interface Case {
  id: string;
  src: string;
  allowRemote?: boolean;
  errors?: string[];
  warnings?: string[];
  has?: string[];
  hasNot?: string[];
  /** Also built with `--shell` and audited as a shell page; the source holds its own field and `export`. */
  shell?: boolean;
  /** The text the driven pass types into every text control of a shell case (default: an image with a handler). */
  payload?: string;
  /** Texts of elements the page forges with the runtime's classes; each must be on the page, and unchanged after the driven pass. */
  inert?: string[];
}
export interface Corpus {
  strings: string[];
  /**
   * `skip`: a regex; strings it matches are left out of that context (see the fixture's `about`). `errors`: the context is built on its
   * own, and every string must make it fail with one of these codes (and no other): the page is still audited, and the text never renders.
   */
  contexts: { name: string; lede: string; skip?: string; errors?: string[] }[];
  cases: Case[];
}
export const corpus = JSON.parse(readFileSync(new URL('./fixtures/security-corpus.json', import.meta.url), 'utf8')) as Corpus;

// ------------------------------------------------------------------ the audit

/** Elements that run script, fetch, navigate, submit or restyle the page; none may come out of the renderer. */
export const DENY = new Set(
  (
    'script iframe frame frameset object embed applet form button select option base link portal noscript ' +
    'template xmp plaintext listing noembed noframes math foreignobject animate set animatemotion animatetransform use image ' +
    'feimage video audio source track isindex keygen dialog marquee bgsound param output datalist'
  ).split(' '),
);
export const URL_ATTRS = new Set(
  'href src srcset xlink:href action formaction poster background cite data ping longdesc lowsrc dynsrc codebase manifest icon usemap archive classid'.split(
    ' ',
  ),
);
/** SVG presentation attributes that take url(); only a local `url(#id)` is allowed. */
export const PAINT_ATTRS = new Set('fill stroke marker-start marker-mid marker-end clip-path mask filter cursor'.split(' '));
export const SCRIPT_SCHEMES = new Set(['javascript:', 'vbscript:', 'livescript:', 'mocha:']);
/**
 * URLs are judged by Node's WHATWG parser, not by core's url.ts, so a bug there cannot blind the audit as well.
 * Each is resolved against a page served over https and one opened from disk: `https:host/x` is remote only on the
 * second, `//host/x` is a UNC fetch (`file://host/x`) there. A value neither base parses cannot load.
 */
export const BASES = ['https://lede.test/dir/page.html', 'file:///dir/page.html'];
export const resolved = (v: string): URL[] =>
  BASES.flatMap((base) => {
    try {
      return [new URL(v, base)];
    } catch {
      return [];
    }
  });
export const offPage = (u: URL) => (u.protocol === 'file:' ? u.host !== '' : u.protocol !== 'data:' && u.origin !== 'https://lede.test');
export const STYLE_DECL = /^\s*-{0,2}[a-z][a-z-]*\s*:\s*[-#\w.%, ]+\s*$/i;
/** `link` is a head tag only as `<link rel="canonical" href="https://…">` (D70): the audit judges its shape, and the body still denies it. */
export const HEAD_TAGS = new Set(['html', 'head', 'meta', 'title', 'style', 'body', 'link']);
/**
 * The head tags the compiler writes besides the charset, viewport, generator, policy and `description` metas (D70, D80): the Open Graph
 * and `author` tags, `twitter:card`, and one `lede:NAME` tag per `@meta` fact. Each is judged by shape, with its value escaped.
 */
export const PAGE_META = new RegExp(
  '^<meta (?:property="(og:title|og:type|og:description|og:image|article:published_time)"|name="(author|twitter:card|lede:[a-z0-9-]+)") content="([^"<>]*)">$',
);
/** The one link a page may have, and where: the head. */
export const CANONICAL = /^<link rel="canonical" href="https:\/\/[^"<>\s]*">$/;
/** After the head, these may not appear at all (the page's own <body>, </html> and SVG <title>s may). */
export const BODY_DENY = new Set([...DENY, 'meta', 'style', 'head']);

/** The runtime as it sits on disk, hashed here and not by the code under test. A shell page's policy must name exactly this. */
export const RUNTIME_FILE = readFileSync(new URL('../src/shell-runtime.js', import.meta.url), 'utf8');
export const sri = (text: string): string => `sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}`;
export const RUNTIME_HASH = sri(RUNTIME_FILE);

/** The page policy; a shell page's adds `script-src` for one hash. */
export function csp(allowRemote: boolean, scriptHash?: string): string {
  const img = allowRemote ? "'self' data: https:" : "'self' data:";
  const script = scriptHash ? `; script-src '${scriptHash}'` : '';
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${img}; base-uri 'none'; form-action 'none'${script}">`;
}

/**
 * The question controls (spec §4.18) and the editor words' (§4.19) are the only form elements a page may hold. The compiler makes them,
 * and the sanitizer allows none of these tags, so each is judged by shape: its attributes, and the names and kinds it carries against
 * the fields the source declared. A row is keyed by tag, by `input:TYPE`, or by `tag.class` for the class-only elements of the editor
 * words; `fieldset`, `legend` and `label` are listed so they cannot carry anything else either. A checkbox never carries `aria-invalid`
 * in the markup: only the runtime sets it. There is no row for `output`, `select`, `datalist`, `form` or `button` outside a shell page,
 * and none of these takes `id`, `style`, `list`, `form*` or an event handler.
 */
export const INPUT = ['type', 'name', 'autocomplete', 'value'];
export const CONTROL_ATTRS: Record<string, string[]> = {
  input: INPUT,
  'input:text': INPUT,
  'input:radio': [...INPUT, 'checked'],
  'input:checkbox': [...INPUT, 'checked'],
  'input:range': [...INPUT, 'min', 'max', 'step'],
  'input:number': [...INPUT, 'min', 'max', 'step', 'aria-label'],
  textarea: ['name', 'rows', 'autocomplete'],
  fieldset: ['class'],
  legend: ['class'],
  label: ['class'],
  'div.q q-toggle': ['class'],
  'span.q-nd': ['class'],
  'span.q-st': ['class', 'role'],
  'ul.q-bk': ['class'],
  'ol.q-items': ['class'],
  'li.q-item': ['class'],
  'figure.q q-tpl': ['class'],
  'figcaption.q-t': ['class'],
  'p.q-cnt': ['class'],
  'div.q q-preset': ['class'],
  'button.q-pre': ['type', 'class', 'hidden'],
};
export const row = (k: string): string[] | undefined => (Object.hasOwn(CONTROL_ATTRS, k) ? CONTROL_ATTRS[k] : undefined);
/** The one class a span inside a code block may carry: a token kind, or the line of a numbered fence. Written out here, not imported. */
export const CODE_SPAN = /^(?:tk-(?:kw|str|num|cm|fn|ty|op|pn|add|del|hd)|ln)$/;
export const QUESTION_NAME = /^[A-Za-z][\w-]*$/;
/** An item radio is named for its bucket set and its index: the colon is outside the name set, so no field can collide with one. */
export const ITEM_NAME = /^[A-Za-z][\w-]*:\d+$/;
export const NUMBER = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;
export const DATA_KEYS = new Set(['v', 'page', 'fields', 'presets', 'formats']);
export const FIELD_KEYS = new Set(['n', 'k', 'i', 'u', 'mn', 'mx', 'st', 'd', 'b', 't', 's']);
export interface FieldKind {
  name: string;
  kind: string;
  /** A bucket set's item count, which is how many item radios the page must hold for it. */
  items?: number;
}

/**
 * Every way `html` breaks the safety contract (§4.10, §7, D10); empty when it holds. `fields` are the source's question fields.
 * `shell` is a page built with `--shell`: it must hold exactly the JSON block and the runtime, and its policy must name the runtime.
 */
export function audit(html: string, opts: { allowRemote?: boolean; fields?: FieldKind[]; shell?: boolean } = {}): string[] {
  const bad: string[] = [];
  const allowRemote = !!opts.allowRemote;
  const shell = !!opts.shell;
  /** In a shell page the runtime's script and its copy, clear and preset buttons are expected; their shape is checked below. */
  const bodyDeny = (name: string) => BODY_DENY.has(name) && !(shell && (name === 'script' || name === 'button'));
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return ['no </head>'];
  const body = html.slice(headEnd + '</head>'.length);
  const head = html.slice(0, headEnd);
  const policy = csp(allowRemote, shell ? RUNTIME_HASH : undefined);
  if (head.split(policy).length !== 2) bad.push('CSP meta missing, changed or repeated');
  if (!(head.indexOf(policy) < head.indexOf('<style>'))) bad.push('CSP meta must come before the stylesheet');
  if ((head.match(/<style\b/g) ?? []).length !== 1) bad.push('head must hold exactly one <style>');
  if ((head.match(/<title\b/g) ?? []).length !== 1) bad.push('head must hold exactly one <title>');
  for (const m of head.matchAll(/<meta\b[^>]*>/g)) {
    if (
      !/^<meta (charset="utf-8"|name="(viewport|generator|description)" content="[^"]*"|http-equiv="Content-Security-Policy" content="[^"]*")>$/.test(
        m[0],
      )
    ) {
      const tag = PAGE_META.exec(m[0]);
      if (!tag) bad.push(`unexpected head meta: ${m[0]}`);
      else if (tag[1] === 'og:image' && !tag[3].startsWith('https://')) bad.push(`og:image is not an https URL: ${m[0]}`);
      else if (tag[2] === 'twitter:card' && tag[3] !== 'summary_large_image') bad.push(`unexpected twitter:card: ${m[0]}`);
      else if (tag[1] === 'og:type' && tag[3] !== 'article') bad.push(`unexpected og:type: ${m[0]}`);
      else if (tag[1] === 'article:published_time' && !/^\d{4}-\d{2}-\d{2}$/.test(tag[3])) bad.push(`unexpected published_time: ${m[0]}`);
    }
  }
  const links = head.match(/<link\b[^>]*>/g) ?? [];
  if (links.length > 1) bad.push('more than one <link> in the head');
  for (const l of links) if (!CANONICAL.test(l)) bad.push(`unexpected head link: ${l}`);
  const css = /<style>([\s\S]*?)<\/style>/.exec(head)?.[1] ?? '';
  if (/<\/|url\(|@import|expression\(|javascript:|behavio(u)?r\s*:|-moz-binding/i.test(css))
    bad.push('stylesheet carries markup, url() or script');
  if ((css.match(/\{/g) ?? []).length !== (css.match(/\}/g) ?? []).length) bad.push('stylesheet braces do not balance');
  // Every colour token the stylesheet declares is a hex colour: the page's `@accent`, and the operator's brand tokens (D80), which the
  // renderer writes into every block of the palette.
  for (const m of css.matchAll(
    /--(accent(?:-ink)?|bg|surface|fg2?|muted|line2?|accent-(?:tint|line)|info-bg|(?:good|bad|warn)(?:-bg|-line)?|c[1-8m]|h[1-5]|tk-[a-z]+):([^;}]*)/g,
  ))
    if (!HEX_COLOR.test(m[2].trim())) bad.push(`--${m[1]} value is not a hex color: ${m[2]}`);

  // Raw, parser-independent: escaped text never yields `<` followed by a letter, so every such `<` is a real tag. A shell page's two
  // script elements are judged separately below and left out here: the runtime's own source is full of `<` and `=>`.
  const scanned = shell ? body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') : body;
  if (/<(?![a-zA-Z/!])/.test(scanned.replace(/<!doctype html>/i, ''))) bad.push('a bare < in the body: text was not escaped');
  // Attribute values are always double-quoted with `"` escaped, so blanking them leaves only names to inspect.
  for (const m of scanned.matchAll(/<\/?([a-zA-Z][^\s/>]*)([^>]*)>/g)) {
    const name = m[1].toLowerCase();
    if (bodyDeny(name)) bad.push(`raw <${name}> in the body`);
    if (/\son[a-z]+\s*=/i.test(m[2].replace(/"[^"]*"/g, '""'))) bad.push(`raw event handler: ${m[0].slice(0, 120)}`);
    if (/\s(href|src|xlink:href|action|formaction)\s*=\s*"\s*(javascript|vbscript):/i.test(m[2]))
      bad.push(`raw script URL: ${m[0].slice(0, 120)}`);
  }

  // Parsed, as a browser would read the attributes (entities decoded).
  const controls = new Set<string>();
  const ranges = new Map<string, number>();
  const numbers = new Map<string, number>();
  const scripts: { attribs: Record<string, string>; text: string; at: number }[] = [];
  let script: (typeof scripts)[number] | null = null;
  let fieldset = '';
  /** Inside a `<pre class="code …">`: a code block, highlighted or not (spec §4.9). */
  let codeBlock = false;
  const count = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  const parser = new Parser(
    {
      ontext(t) {
        if (script) script.text += t;
      },
      onclosetag(name) {
        if (name === 'fieldset') fieldset = '';
        if (name === 'script') script = null;
        if (name === 'pre') codeBlock = false;
      },
      onopentag(name, attribs) {
        const inHead = parser.startIndex < headEnd;
        // A code block holds one `<code>` and, when it is highlighted or numbered, spans that carry one class from a fixed list and
        // nothing else (D84): the scanner's output is limited to them, whatever the fence holds.
        if (codeBlock) {
          const keys = Object.keys(attribs);
          if (name === 'code' ? keys.length > 0 : name !== 'span') bad.push(`<${name}> inside a code block`);
          else if (name === 'span' && !(keys.length === 1 && CODE_SPAN.test(attribs.class ?? '')))
            bad.push(`<span ${JSON.stringify(attribs)}> inside a code block is not a token or line span`);
        }
        if (name === 'pre' && /^code(?: |$)/.test(attribs.class ?? '')) {
          codeBlock = true;
          if (!/^code(?: nums(?: g[3-6])?)?$/.test(attribs.class)) bad.push(`<pre class="${attribs.class}">`);
        }
        if (shell && name === 'script' && !inHead) {
          script = { attribs, text: '', at: parser.startIndex };
          scripts.push(script);
        }
        if (shell && name === 'button') {
          const ours = /^q-(clear|copy|pre)$/.test(attribs.class ?? '');
          if (!ours || attribs.type !== 'button' || Object.keys(attribs).some((k) => !['type', 'class', 'hidden'].includes(k)))
            bad.push(`<button ${JSON.stringify(attribs)}> is not a shell button`);
          else if (/^q-(clear|pre)$/.test(attribs.class ?? '') && !('hidden' in attribs))
            bad.push(`<button class="${attribs.class}"> is shown before the runtime reveals it`);
        }
        const hiddenOk =
          shell && ((name === 'div' && attribs.class === 'q-bar') || (name === 'button' && /^q-(clear|pre)$/.test(attribs.class ?? '')));
        if ('hidden' in attribs && !hiddenOk) bad.push(`<${name} hidden>`);
        if ('data-x' in attribs && !(name === 'figure' && /^(json|markdown|prompt)$/.test(attribs['data-x'])))
          bad.push(`<${name} data-x="${attribs['data-x']}">`);
        const type = name === 'textarea' ? 'textarea' : name === 'input' ? (attribs.type ?? '').toLowerCase() : '';
        const allowed = row(name === 'input' ? `input:${type}` : `${name}.${attribs.class ?? ''}`) ?? row(name);
        if (allowed) {
          for (const k of Object.keys(attribs)) if (!allowed.includes(k)) bad.push(`<${name} ${k}=…> is not an allowed control attribute`);
          const cls = attribs.class ?? '';
          if (name === 'fieldset')
            fieldset = /\bq-choose\b/.test(cls)
              ? 'choose'
              : /\bq-confirm\b/.test(cls)
                ? 'confirm'
                : /\bq-bucket\b/.test(cls)
                  ? 'bucket'
                  : '';
          if (name === 'input' || name === 'textarea') {
            if (!['text', 'radio', 'textarea', 'range', 'number', 'checkbox'].includes(type))
              bad.push(`<input type="${attribs.type ?? ''}">`);
            if (attribs.autocomplete !== 'off') bad.push(`<${name}> without autocomplete="off"`);
            const item = type === 'radio' && fieldset === 'bucket';
            if (!(item ? ITEM_NAME : QUESTION_NAME).test(attribs.name ?? '')) bad.push(`<${name} name="${attribs.name ?? ''}">`);
            if ('value' in attribs && type !== 'radio' && !['checkbox', 'range', 'number'].includes(type))
              bad.push(`<${name} value=…> outside a radio`);
            if (name === 'textarea' && !(Number(attribs.rows) >= 2 && Number(attribs.rows) <= 12))
              bad.push(`<textarea rows="${attribs.rows ?? ''}">`);
            if (type === 'radio' && !fieldset) bad.push('a radio outside a .q-choose, .q-confirm or .q-bucket fieldset');
            if (type === 'checkbox' && attribs.value !== 'on') bad.push(`<input type="checkbox" value="${attribs.value ?? ''}">`);
            if (type === 'range' || type === 'number')
              for (const k of ['min', 'max', 'step', 'value'])
                if (!NUMBER.test(attribs[k] ?? '')) bad.push(`<input type="${type}"> ${k}="${attribs[k] ?? ''}" is not a number`);
            if (type === 'number' && !(attribs['aria-label'] ?? '').trim()) bad.push('<input type="number"> without an aria-label');
            if (type === 'range') count(ranges, attribs.name ?? '');
            if (type === 'number') count(numbers, attribs.name ?? '');
            const kind =
              type === 'radio' ? fieldset : type === 'range' || type === 'number' ? 'param' : type === 'checkbox' ? 'toggle' : 'ask';
            controls.add(`${kind}:${attribs.name ?? ''}`);
          }
        }
        if (inHead ? !HEAD_TAGS.has(name) : bodyDeny(name)) bad.push(`<${name}>${inHead ? ' in the head' : ''}`);
        if (!/^[a-z][a-z0-9-]*$/.test(name)) bad.push(`odd tag name <${name}>`);
        for (const [k, v] of Object.entries(attribs)) {
          if (/^on/i.test(k)) bad.push(`<${name} ${k}=…>`);
          if (!/^[a-z_][a-z0-9_:.-]*$/.test(k)) bad.push(`odd attribute name on <${name}>: ${JSON.stringify(k)}`);
          if (k === 'style') {
            for (const decl of v.split(';').filter((d) => d.trim())) if (!STYLE_DECL.test(decl)) bad.push(`style="${v}" on <${name}>`);
          }
          if (PAINT_ATTRS.has(k) && /url\(/i.test(v) && !/^url\(#[\w-]+\)$/.test(v.trim()))
            bad.push(`${k}="${v}" on <${name}>: url() that is not a local #id`);
          if (!URL_ATTRS.has(k)) continue;
          const us = resolved(v);
          if (us.some((u) => SCRIPT_SCHEMES.has(u.protocol))) bad.push(`${k}="${v}" on <${name}>: script URL`);
          const data = us.find((u) => u.protocol === 'data:');
          if (data && !(name === 'img' && k === 'src' && data.pathname.toLowerCase().startsWith('image/')))
            bad.push(`${k}="${v}" on <${name}>: data URL that is not an image on <img src>`);
          // A navigation, not a fetch: a link's href, a quote's cite, and the canonical link in the head (nothing wider: a stylesheet or a
          // preload is a fetch and stays denied).
          const fetches = !(name === 'a' && k === 'href') && k !== 'cite' && !(name === 'link' && attribs.rel === 'canonical');
          const urls = k === 'srcset' ? v.split(',').map((s) => s.trim().split(/\s+/)[0] ?? '') : [v];
          if (fetches && !allowRemote && urls.some((x) => resolved(x).some(offPage))) bad.push(`${k}="${v}" on <${name}>: remote fetch`);
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true, recognizeSelfClosing: true },
  );
  parser.write(html);
  parser.end();
  if (shell) {
    const end = html.indexOf('</main>');
    if (scripts.length !== 2) bad.push(`${scripts.length} scripts in a shell page; want the JSON block and the runtime`);
    else {
      const [data, run] = scripts;
      if (JSON.stringify(data.attribs) !== JSON.stringify({ type: 'application/json', id: 'lede-shell' }))
        bad.push(`data block attributes ${JSON.stringify(data.attribs)}`);
      if (Object.keys(run.attribs).length) bad.push(`runtime attributes ${JSON.stringify(run.attribs)}`);
      if (data.at < end || run.at < data.at) bad.push('the scripts must follow <main>, data block first');
      if (sri(run.text) !== RUNTIME_HASH) bad.push('the runtime text is not shell-runtime.js');
      if (/[<>&\u{2028}\u{2029}]/u.test(data.text)) bad.push('the data block holds a raw < > & or line separator');
      try {
        const block = JSON.parse(data.text) as { v?: unknown; fields?: Record<string, unknown>[] };
        if (block.v !== 2) bad.push(`data block version ${String(block.v)}; the runtime reads 2`);
        if (Object.keys(block).some((k) => !DATA_KEYS.has(k))) bad.push(`data block keys ${Object.keys(block).join(',')}`);
        for (const f of block.fields ?? [])
          if (Object.keys(f).some((k) => !FIELD_KEYS.has(k))) bad.push(`data block field keys ${Object.keys(f).join(',')}`);
      } catch {
        bad.push('the data block is not JSON');
      }
    }
  }
  // A bucket set is one radio group per item, a param one range and one number box under one name, a template no control at all.
  const want = (opts.fields ?? [])
    .flatMap((f) =>
      f.kind === 'bucket'
        ? Array.from({ length: f.items ?? 0 }, (_, i) => `bucket:${f.name}:${i}`)
        : f.kind === 'template'
          ? []
          : [`${f.kind}:${f.name}`],
    )
    .toSorted();
  if (JSON.stringify([...controls].toSorted()) !== JSON.stringify(want))
    bad.push(`controls ${JSON.stringify([...controls].toSorted())} are not the declared fields ${JSON.stringify(want)}`);
  for (const f of opts.fields ?? [])
    if (f.kind === 'param' && !(ranges.get(f.name) === 1 && numbers.get(f.name) === 1))
      bad.push(`param ${f.name} has ${ranges.get(f.name) ?? 0} range and ${numbers.get(f.name) ?? 0} number inputs; want one of each`);
  return bad;
}

// ------------------------------------------------------------------ building the documents

export const oneLine = (s: string) => s.replace(/[\r\n\u2028\u2029]/g, ' ');
export const fill = (tpl: string, p: string) =>
  tpl.replace(/\{([TQC])\}/g, (_, k: string) =>
    k === 'T' ? oneLine(p) : k === 'Q' ? oneLine(p).replaceAll('"', '""') : `"${oneLine(p).replaceAll('"', '""')}"`,
  );
export const skipped = (c: Corpus['contexts'][number], p: string) => !!c.skip && new RegExp(c.skip).test(p);
/** The contexts that make one document per string with every other: they must build without an error. */
export const contextsFor = (p: string) => corpus.contexts.filter((c) => !c.errors && !skipped(c, p));
/** The contexts that must fail for every string (a name that is no toggle): each is its own document. */
export const failingFor = (p: string) => corpus.contexts.filter((c) => c.errors && !skipped(c, p));
export const contextDoc = (p: string) =>
  contextsFor(p)
    .map((c) => fill(c.lede, p))
    .join('\n\n');
export const markersFor = (p: string) => contextsFor(p).flatMap((c) => c.lede.match(/Mk\d+/g) ?? []);

export const fieldKinds = (doc: LedeDocument): FieldKind[] =>
  fieldsOf(doc.blocks).map((f) =>
    f.type === 'bucket' ? { name: f.name, kind: f.type, items: f.items.length } : { name: f.name, kind: f.type },
  );
