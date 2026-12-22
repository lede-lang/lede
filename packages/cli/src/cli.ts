#!/usr/bin/env node
// lede build | watch | check | ast
import {
  readFileSync,
  writeFileSync,
  watch as fsWatch,
  type FSWatcher,
  existsSync,
  realpathSync,
  statSync,
  openSync,
  readSync,
  closeSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve, basename, join } from 'node:path';
import { buffer as readAll } from 'node:stream/consumers';
import {
  parse,
  fix,
  artifactDiagnostics,
  externalDiagnostics,
  redactExternal,
  findingSecrets,
  maskSecrets,
  scanExternal,
  parseTheme,
  resolveTabs,
  tabsOf,
  ThemeFileError,
  THEME_MAX_BYTES,
  nearest,
  type Diagnostic,
  type ExternalFinding,
  type ExternalOptions,
  type LedeDocument,
  type TabPart,
  type ThemeTokens,
} from '@lede-lang/core';
import { fileLoader, readConfined, Unreachable } from './confine.ts';
import { EncodingError, decode } from './text.ts';
import { attachIcons, loadPack, PackFileError, type Pack } from './icons.ts';
import { DEFAULT_IMAGE_MAX, inlineImages } from './images.ts';

const USAGE = `usage:
  lede build <file.lede> [-o out.html] [--force] [--unsafe-html] [--allow-remote] [--artifact] [--shell] [--image-max=SIZE] [--link-images]
                         [--theme tokens.json [--theme-strict]] [--icons DIR] [--pack FILE]
  lede watch <file.lede> [-o out.html] [--image-max=SIZE] [--link-images] [--theme tokens.json [--theme-strict]] [--icons DIR] [--pack FILE]
  lede check <file.lede>... [--json] [--fix [--dry-run]] [--artifact] [--image-max=SIZE] [--link-images] [--external [--allow=HOST,...]]
                         [--theme tokens.json [--theme-strict]] [--icons DIR] [--pack FILE]
  lede ast   <file.lede>
  lede help
  lede version`;

const HELP = `${USAGE}

commands:
  build   compile a page to one self-contained HTML file (stdout without -o); refuses on errors. A local image is written into the
          page as a data: URI, so the page is one file (see --image-max and --link-images)
  watch   rebuild next to the source on every save; it keeps going when an editor replaces the file or it is deleted for a while
  check   print file:line:col diagnostics, then a last line: ok if there were none, else the
          counts (a warning is not ok); exit 1 if any is an error (or, with --external, a finding), 2 on a usage error
  ast     print the parsed document as JSON
  version print the version of this package (also --version, -V)

A file may be - to read the document from stdin (build, check and ast; not with watch, --fix or --dry-run). Diagnostics call
it <stdin>, and \`data x < file.csv\` loads resolve against the current directory, confined to it like a file's.

A FILE with tab lines (\`tab Costs < costs.lede\`) is a page of tabs, one tab per part: build, watch and check read each part from
FILE's folder as a data file is read, report its diagnostics under its own path, and build prints each tab's hash. A hash written after
the part (\`tab Costs < costs.lede #9f2c41d07ab3\`) pins it: once the part changes, E tab-stale stops the build. Spec section 4.21

options:
  -o FILE         build/watch: write the HTML here (-o=FILE does too), never over an input file
  --force         build: write the page even if it has errors
  --unsafe-html   build: keep raw \`html\` blocks unsanitized (local files only)
  --allow-remote  build: load remote images (links never need it)
  --image-max=SIZE  build/watch/check: the largest local image to inline as a data: URI, such as 300k or 2m (default 512k); the page's
                  images may total eight times that. An image over a limit, missing, outside the document's directory or not a PNG,
                  JPEG, GIF, WebP, AVIF or SVG file keeps its path, with W image-inline. Remote images are never fetched
  --link-images   build/watch/check: leave local image paths as written (no inlining, no image-inline warnings)
  --icons DIR     build/watch/check: a folder of SVG icons of your own. A flow diagram node whose kind is the name of a file in it
                  (kind queue, file queue.svg) shows that icon, inlined as a data: URI, in place of its kind tag, and a group
                  with kind=NAME shows NAME.svg in its corner. Lede ships no icons and fetches none
  --pack FILE     build/watch/check: a pack, a JSON file (at most 64 KiB) for one icon set: the prefix its kinds start with, how
                  they name the set's files, short forms, and the line and corner icon of its group kinds. With it a kind that
                  has the prefix and no icon gets W diagram-icon. A pack holds names and line styles, never a path or code
  --theme FILE    build/watch/check: brand tokens, a JSON file (at most 64 KiB) of hex colours: {"accent", "light": {...}, "dark": {...},
                  "series"}. Its palette and chart colours replace the house ones in both themes, and the page's own @accent is ignored
                  (W theme-override). Every colour that is text must read on its surfaces, 7:1 for fg and 4.5:1 for the other text tokens
                  and the house good, warn and bad and the seven syntax colours of highlighted code,
                  3:1 for series on the page and card: one that does not is moved in lightness only, hue and chroma kept, to the nearest
                  value that does (W theme-adjusted; E theme-surface if no lightness can). A value that is not a hex colour is
                  E theme-value. The file is named by you and is not confined to the document's directory. Spec section 9
  --theme-strict  build/watch/check: with --theme, a colour that would be moved is an error (E theme-adjusted) instead of a warning
  --artifact      build: write only <title>, <style> and <main>, for the Claude Artifact tool, which wraps them in its own page;
                  check/build: also warn about an image path the host cannot serve (W artifact-image)
  --shell         build/watch: add the interaction shell to a page with a field (ask, choose, confirm, param, toggle, bucket or template)
                  and an export line (export json, markdown or prompt): one fixed script, pinned by hash in the page's policy, that
                  keeps the answers and copies them out. Not with --unsafe-html. A page that cannot take it gets a note on stderr
                  (in watch, once, not on every save)
  --json          check: print diagnostics as JSON, keyed by file; each has severity, code, message,
                  line, col and, for some codes, a machine-readable \`detail\` object
  --fix           check: rewrite the file to repair mechanical slips (unquoted , or ; in cells,
                  #### headings, column names, kpi bars, grid before ### sections; spec §9) and
                  print each repair; repairs that pick between readings are marked "a guess"
  --dry-run       check --fix: print the lines that would change and write nothing
  --external      check: also report what the page gives away, as W external with detail {kind, text}: URLs, IP addresses, host names,
                  account ids, keys and email addresses, wherever they sit (prose, meta, fences, data, diagrams); exit 1 if there is any,
                  so it can gate a publish. The documentation names (example.com, 192.0.2.0/24, 2001:db8::/32) are never reported.
                  With --fix each is replaced by <url>, <ip>, <host>, <account>, <key> or <email> and printed as a repair (--dry-run
                  previews); where that would break the page, by host-1, ip-1 and so on, and where nothing can stand in, it is left and
                  stays a finding. build never redacts
  --allow=HOSTS   check --external: host names and IP addresses to leave alone, comma-separated (the flag may repeat), with the URLs on them
  -h, --help      show this help
  -V, --version   print the version

An option no command knows is a usage error (exit 2); one that only another command takes is ignored. After -- every word
is a FILE, so a name may start with -. A failure that is not
a usage error exits 70 with one line on stderr; set LEDE_DEBUG to add the stack.`;

/** What a diagnostic calls `file`: `-` is the document on stdin, which has no name. */
const nameOf = (file: string): string => (file === '-' ? '<stdin>' : file);

/** The folder a document's local files (data and images) are read from, and confined to. Data files of a document on stdin load from where the command was run. */
const baseOf = (file: string): string => (file === '-' ? process.cwd() : dirname(resolve(file)));

const parseOptions = (file: string) => ({ loadFile: fileLoader(baseOf(file)) });

/** The `--theme` option: the tokens file the operator named, and whether a colour that would be moved is an error. */
interface ThemeFlag {
  path: string;
  strict: boolean;
}

/**
 * A tokens file read and validated: the flag it was read for, the theme the renderer takes, the file's text (for the report) and what
 * the validator said of it.
 */
interface LoadedTheme {
  flag: ThemeFlag;
  tokens: ThemeTokens;
  src: string;
  diagnostics: Diagnostic[];
}

/**
 * Read `--theme`'s file. The operator names it, so it is not confined to the document's tree; it is read as JSON and nothing else, from a
 * regular file, at most 64 KiB. Throws `ThemeFileError`, named for the option, for a file that cannot be used at all; every problem with
 * a value in it is a diagnostic (spec section 9).
 */
function loadTheme(flag: ThemeFlag): LoadedTheme {
  const fail = (why: string): never => {
    throw new ThemeFileError(`--theme ${flag.path}: ${why}`);
  };
  const stat = statSync(flag.path, { throwIfNoEntry: false });
  if (!stat) return fail('no such file');
  if (!stat.isFile()) return fail('not a regular file');
  let src: string;
  try {
    const fd = openSync(flag.path, 'r');
    try {
      const buf = Buffer.alloc(THEME_MAX_BYTES + 1);
      const n = readSync(fd, buf, 0, buf.length, 0);
      if (n > THEME_MAX_BYTES) return fail(`larger than ${THEME_MAX_BYTES / 1024} KiB`);
      src = decode(buf.subarray(0, n));
    } finally {
      closeSync(fd);
    }
  } catch (e) {
    if (e instanceof ThemeFileError) throw e;
    if (e instanceof EncodingError) return fail(e.message);
    return fail(`cannot be read (${(e as NodeJS.ErrnoException).code ?? 'error'})`);
  }
  try {
    const { theme, diagnostics } = parseTheme(src, { strict: flag.strict });
    return { flag, tokens: theme, src, diagnostics };
  } catch (e) {
    if (e instanceof ThemeFileError) return fail(e.message);
    throw e;
  }
}

/** What `build`, `watch` and `check` read besides the document, from the command line. */
interface Inputs {
  /** The largest local image inlined as a data: URI, in bytes, or null (`--link-images`) to leave the paths. */
  images: number | null;
  /** `--icons`' folder, or null when it was not given. */
  icons: string | null;
  /** `--pack`'s file, read once by `main`, or null. */
  pack: Pack | null;
  /** `--theme`'s file, read once by `main` (a watch reads it again for each rebuild). */
  theme: LoadedTheme | null;
}

interface LoadOptions {
  artifact?: boolean;
  images?: number | null;
  /** `--icons`' folder of SVG icons, or null. */
  icons?: string | null;
  /** `--pack`'s file, read, or null. */
  pack?: Pack | null;
  encode?: boolean;
  external?: ExternalOptions | null;
  themed?: boolean;
  /** Read the parts a manifest's `tab` lines name (spec §4.21, D85). Default true; `ast` prints the manifest alone. */
  tabs?: boolean;
}

/** A document read and checked: what diagnostics call it, its text, the parse and the `--external` findings. */
interface Loaded {
  name: string;
  src: string;
  doc: LedeDocument;
  findings: ExternalFinding[];
}

/**
 * `load`'s result: the document, and for a manifest its tabs (`resolveTabs`) and each part as read (in tab order, the unreadable ones
 * left out), each checked as a page of its own and reported under its own name.
 */
interface LoadedPage extends Loaded {
  tabs: TabPart[];
  parts: Loaded[];
  /** The absolute path of every part, for `watch`: the real path of one that was read, the path as written of one that could not be. */
  partFiles: string[];
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * Read and parse `file` (`-` is stdin). With `images` (bytes), each local image in the document becomes a data: URI and its
 * diagnostics hold W `image-inline` for the ones that could not; `encode: false` (check) types and sizes them without encoding them.
 * With `artifact`, its diagnostics also hold the warnings only an Artifact host needs, for the images that are still paths. With
 * `external`, what the page gives away, from one scan whose `findings` are returned too. With `themed`, a `--theme` file is in force:
 * the document's `@accent` is ignored, with W `theme-override`.
 */
async function load(file: string, opts: LoadOptions = {}): Promise<LoadedPage> {
  const bytes = file === '-' ? await readAll(process.stdin) : readFileSync(file);
  let src: string;
  try {
    src = decode(bytes);
  } catch (e) {
    if (!(e instanceof EncodingError)) throw e;
    // Nothing of the file is read or echoed: what it holds is not the text its writer sees.
    const unread = loadText(file, nameOf(file), '', opts);
    unread.doc.diagnostics.push({ severity: 'error', code: 'encoding', message: e.message, line: 1, col: 1, detail: { kind: e.kind } });
    return { ...unread, tabs: [], parts: [], partFiles: [] };
  }
  const page = loadText(file, nameOf(file), src, opts);
  const parts: Loaded[] = [];
  const partFiles: string[] = [];
  const base = baseOf(file);
  const readPart = (path: string) => {
    try {
      const read = readConfined(base, path);
      partFiles.push(read.full);
      return read;
    } catch (e) {
      // A part that is missing or too large now may be mended (a save that renames over it): `watch` waits for it by name.
      if (!(e instanceof Unreachable && e.reason === 'outside')) partFiles.push(resolve(base, path));
      throw e;
    }
  };
  const tabs =
    opts.tabs !== false && tabsOf(page.doc).length
      ? resolveTabs(page.doc, {
          read: (tab) => {
            // A part is read as a `data` file is: confined to the manifest's tree, symlinks resolved on both sides.
            const { full, text } = readPart(tab.path);
            const part = loadText(full, file === '-' ? tab.path : join(dirname(file), tab.path), text, opts);
            parts.push(part);
            return part;
          },
          sha256,
        })
      : [];
  return { ...page, tabs, parts, partFiles };
}

/** Parse `src`, the text of `file`, and add the checks the options ask for; `name` is what its diagnostics call it. */
function loadText(file: string, name: string, src: string, opts: LoadOptions): Loaded {
  const doc = parse(src, { ...parseOptions(file), themed: !!opts.themed });
  if (opts.images != null) doc.diagnostics.push(...inlineImages(doc, baseOf(file), opts.images, opts.encode ?? true));
  if (opts.icons || opts.pack) doc.diagnostics.push(...attachIcons(doc, opts.icons ?? null, opts.pack ?? null, opts.encode ?? true));
  if (opts.artifact) doc.diagnostics.push(...artifactDiagnostics(doc));
  const findings = opts.external ? scanExternal(src, opts.external) : [];
  if (opts.external) {
    doc.diagnostics.push(...externalDiagnostics(src, opts.external, findings));
    // Any diagnostic may quote the text a credential sits in (a meta URL, a data row): under --external none prints one whole.
    const secrets = findingSecrets(findings);
    if (secrets.length) doc.diagnostics = doc.diagnostics.map((d) => maskDiagnostic(d, secrets));
  }
  return { name, src, doc, findings };
}

/** `d` with `secrets` masked in its message and in every string of its detail, however deep. */
function maskDiagnostic(d: Diagnostic, secrets: readonly string[]): Diagnostic {
  const mask = (v: unknown): unknown => {
    if (typeof v === 'string') return maskSecrets(v, secrets);
    if (Array.isArray(v)) return v.map(mask);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mask(x)]));
    return v;
  };
  const out: Diagnostic = { ...d, message: maskSecrets(d.message, secrets) };
  if (d.detail !== undefined) out.detail = mask(d.detail) as Record<string, unknown>;
  return out;
}

/**
 * Where each line of `src` that holds a credential starts holding it (line to column, both 1-based), from `findings`, the scan of
 * `src` for `--external`: a line echoed under a diagnostic, or as the old side of a `--dry-run` diff, is cut there, so a CI log never
 * holds a key whole. Every line inside a private key block is cut at its start.
 */
function keyCuts(src: string, findings: readonly ExternalFinding[]): Map<number, number> {
  const cuts = new Map<number, number>();
  for (const f of findings) {
    if (!f.secrets.length) continue;
    // A key a longer finding holds (a URL with `?key=`) cuts the line where the key starts, not where the URL does.
    const inside = f.kind === 'key' ? 0 : Math.min(...f.secrets.map((k) => f.text.indexOf(k)).filter((i) => i >= 0), f.text.length);
    const col = f.col + inside;
    cuts.set(f.line, Math.min(cuts.get(f.line) ?? col, col));
    if (f.kind !== 'key') continue;
    const extra = src.slice(f.start, f.end).split('\n').length - 1;
    for (let i = 1; i <= extra; i++) cuts.set(f.line + i, 1);
  }
  return cuts;
}

/** Line `n` (1-based) of `lines`, cut where `cuts` says a credential starts. */
const echo = (lines: string[], n: number, cuts: Map<number, number>): string | undefined => {
  const at = cuts.get(n);
  const l = lines[n - 1];
  return at === undefined || l === undefined ? l : `${l.slice(0, at - 1)}...`;
};

function report(file: string, src: string, diags: Diagnostic[], cuts: Map<number, number> = new Map()): void {
  const lines = src.split('\n');
  for (const d of diags) {
    const color = d.severity === 'error' ? '\x1b[31m' : '\x1b[33m';
    const tty = process.stderr.isTTY;
    process.stderr.write(`${file}:${d.line}:${d.col}: ${tty ? color : ''}${d.severity}${tty ? '\x1b[0m' : ''} [${d.code}] ${d.message}\n`);
    const l = echo(lines, d.line, cuts);
    if (l !== undefined) process.stderr.write(`  ${l}\n  ${' '.repeat(Math.max(0, d.col - 1))}^\n`);
  }
}

/** How many of `diags` are errors and how many warnings. */
function tally(diags: readonly Diagnostic[]): { errors: number; warnings: number } {
  let errors = 0;
  let warnings = 0;
  for (const d of diags) {
    if (d.severity === 'error') errors++;
    else if (d.severity === 'warning') warnings++;
  }
  return { errors, warnings };
}

/** The last line of `check`: `ok` only when nothing was reported, so a warning is never followed by a success word. */
function summary(errors: number, warnings: number): string {
  const counts = [errors && `${errors} error(s)`, warnings && `${warnings} warning(s)`].filter(Boolean);
  return counts.length ? counts.join(', ') : 'ok';
}

/** What `watch` remembers between rebuilds: whether the last one said `--shell` had no effect, so the next says it only when that starts to hold. */
interface Watching {
  shellIdle: boolean;
  /** The parts the last build read or could not read (absolute paths): a change to one rebuilds the page too. */
  files: string[];
}

async function build(file: string, out: string | null, flags: Set<string>, inputs: Inputs, watching?: Watching): Promise<boolean> {
  const name = nameOf(file);
  const brand = inputs.theme;
  const page = await load(file, {
    artifact: flags.has('--artifact'),
    images: inputs.images,
    icons: inputs.icons,
    pack: inputs.pack,
    themed: brand !== null,
  });
  const { src, doc, tabs } = page;
  if (watching) watching.files = page.partFiles;
  // `main` keeps OUT off FILE; a manifest's parts are inputs too, and are known only once it is read.
  const clash = out === null ? undefined : page.partFiles.find((p) => sameFile(p, out));
  if (clash !== undefined) {
    process.stderr.write(`lede: ${out} is the same file as the part ${clash}; not overwriting the source\n`);
    return false;
  }
  if (brand) report(brand.flag.path, brand.src, brand.diagnostics);
  const docs = [page, ...page.parts];
  for (const d of docs) report(d.name, d.src, d.doc.diagnostics);
  const errors = docs.reduce((n, d) => n + tally(d.doc.diagnostics).errors, 0) + (brand ? tally(brand.diagnostics).errors : 0);
  if (doc.diagnostics.some((d) => d.code === 'encoding')) {
    // --force draws a page that has faults; here there is no page, and `watch` would put an empty one over the last good one.
    process.stderr.write(`${name}: not written, since the file could not be read as text\n`);
    return false;
  }
  if (errors && !flags.has('--force')) {
    process.stderr.write(`${name}: ${errors} error(s); not written (use --force to render anyway)\n`);
    return false;
  }
  // The renderer pulls in elkjs and sanitize-html, about 170 ms that `check`, `ast` and `--help` never need, so it loads only here.
  const { render, wantsShell } = await import('@lede-lang/html');
  const shell = flags.has('--shell');
  const tabbed = tabsOf(doc).length > 0;
  const html = await render(doc, {
    unsafeHtml: flags.has('--unsafe-html'),
    allowRemote: flags.has('--allow-remote'),
    artifact: flags.has('--artifact'),
    shell,
    ...(brand ? { theme: brand.tokens } : {}),
    ...(tabbed ? { parts: tabs } : {}),
  });
  const idle = shell && (tabbed || !wantsShell(doc));
  if (idle && !watching?.shellIdle)
    process.stderr.write(
      tabbed
        ? `${name}: --shell had no effect: a page of tabs does not take the shell yet\n`
        : `${name}: --shell had no effect: the page needs a field (ask, choose, confirm, param, toggle, bucket or template) and an export line\n`,
    );
  // Which version of each part went in, for whoever reviews the page against the parts (D85).
  for (const t of tabs) process.stderr.write(`${name}: tab ${t.label} < ${t.tab.path} #${t.sha ?? ''}\n`);
  if (watching) watching.shellIdle = idle;
  if (out) writeFileSync(out, html);
  else process.stdout.write(html);
  if (out)
    process.stderr.write(
      `${name} → ${out} (${(Buffer.byteLength(src) / 1024).toFixed(1)} KB → ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)\n`,
    );
  return true;
}

/** Where `watch` writes: OUT, or `NAME.html` beside `NAME.lede`. */
const watchTarget = (file: string, out: string | null): string => out ?? resolve(dirname(file), `${basename(file, '.lede')}.html`);

/**
 * `lede watch`: build once, then rebuild after every change to FILE until stopped. It watches the directory and picks FILE's events
 * by name: an editor that saves by writing a temp file and renaming it over the original leaves a watcher on the file itself holding
 * the old inode, which never fires again, and deleting the file would end it.
 */
async function watchFile(file: string, target: string, flags: Set<string>, inputs: Inputs): Promise<number> {
  const watched = new Set([...flags, '--force']);
  const watching: Watching = { shellIdle: false, files: [] };
  // The first build is not guarded: an unreadable FILE or an unwritable OUT stops the command (exit 70), not a loop of the same line.
  await build(file, target, watched, inputs, watching);
  let gone = false;
  /**
   * One rebuild, which never throws: a missing or unreadable FILE is a line on stderr, and the next change tries again. The tokens
   * file is read again too, so a watch picks up a new one with the next save of the document.
   */
  const rebuild = async (): Promise<void> => {
    try {
      const theme = inputs.theme && loadTheme(inputs.theme.flag);
      await build(file, target, watched, { ...inputs, theme }, watching);
      gone = false;
      return;
    } catch (e) {
      // A file that is there and cannot be built is an error; one that is not there (deleted, or mid-rename in a save) is gone.
      if (existsSync(file)) {
        gone = false;
        process.stderr.write(failure(e));
        return;
      }
    }
    if (!gone) process.stderr.write(`lede: ${file} is gone; waiting for it to come back\n`);
    gone = true;
  };
  // One rebuild at a time: a change that lands during a build asks for one more after it, so the last save always wins.
  let busy = false;
  let again = false;
  const cycle = async (): Promise<void> => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      await rebuild();
    } finally {
      busy = false;
    }
    if (again) {
      again = false;
      await cycle();
    }
  };
  // Follow a symlinked FILE to the file that is edited; the page is still read through FILE.
  const real = realpathSync(file);
  // Names are compared as a file system that ignores case and normalization would: FILE typed `readme.lede` may be `README.lede`
  // on disk, and the event carries the name on disk. A neighbour that differs only so costs one rebuild.
  const key = (n: string) => n.normalize('NFC').toLowerCase();
  // FILE and, for a manifest, every part the last build read (D85): each folder is watched once, for the names it holds.
  const sources = (): string[] => [file, ...watching.files];
  // Some platforms give no name. Any change in the folder may then be a source's, and so may the page this command just wrote
  // there, so such an event counts only when a source itself has changed since the last one that did.
  const stamp = (): string =>
    sources()
      .map((f) => {
        try {
          const s = statSync(f);
          return `${s.mtimeMs}:${s.size}`;
        } catch {
          return ''; // gone, or a part in a folder that may not be entered
        }
      })
      .join('|');
  let seen = stamp();
  let timer: NodeJS.Timeout | null = null;
  const names = new Map<string, Set<string>>();
  const watchers = new Map<string, FSWatcher>();
  let fail: (code: number) => void = () => {};
  const follow = (): void => {
    names.clear();
    for (const f of [real, ...watching.files]) {
      const dir = dirname(f);
      // A missing part's folder may be missing too; there is nothing to watch until a save of the manifest looks again.
      if (!existsSync(dir)) continue;
      if (!names.has(dir)) names.set(dir, new Set());
      names.get(dir)!.add(key(basename(f)));
      if (watchers.has(dir)) continue;
      const onChange = (_event: string, changed: string | null): void => {
        if (changed !== null) {
          if (!names.get(dir)?.has(key(changed))) return;
        } else {
          const now = stamp();
          if (now === seen) return;
          seen = now;
        }
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void cycle().then(follow), 60);
      };
      let w: FSWatcher;
      try {
        w = fsWatch(dir, onChange);
      } catch (e) {
        if (f === real) throw e;
        continue; // a part's folder that may not be entered: its build error is already reported
      }
      w.on('error', (e) => {
        process.stderr.write(failure(e));
        fail(70);
      });
      watchers.set(dir, w);
    }
    // A directory no source is in any more (a tab line removed) stops being watched.
    for (const [dir, w] of watchers)
      if (!names.has(dir)) {
        w.close();
        watchers.delete(dir);
      }
  };
  const done = new Promise<number>((settle) => {
    fail = settle;
  });
  follow();
  process.stderr.write(`watching ${file} → ${target}\n`);
  return await done;
}

/** The text of `file` for `--fix`, or null when it is not UTF-8: there is nothing to repair, and `load` reports why. */
function textOf(file: string): string | null {
  try {
    return decode(readFileSync(file));
  } catch (e) {
    if (e instanceof EncodingError) return null;
    throw e;
  }
}

/**
 * `lede check`: print every diagnostic (or the JSON), repair first under --fix, and exit 1 if any is an error. With `--external`, what
 * the page gives away is reported too, as warnings, and any of it is also exit 1; under --fix it is replaced after the other repairs.
 */
async function check(files: string[], flags: Set<string>, inputs: Inputs, allow: string[]): Promise<number> {
  const brand = inputs.theme;
  const external: ExternalOptions | null = flags.has('--external') ? { allow } : null;
  let bad = 0;
  let warned = 0;
  let leaks = 0;
  const all: Record<string, Diagnostic[]> = {};
  const count = (diags: readonly Diagnostic[]): void => {
    const t = tally(diags);
    bad += t.errors;
    warned += t.warnings;
  };
  // The tokens file is checked once, ahead of the documents, and reported under its own name.
  if (brand) {
    all[brand.flag.path] = brand.diagnostics;
    if (!flags.has('--json')) report(brand.flag.path, brand.src, brand.diagnostics);
    count(brand.diagnostics);
  }
  for (const f of files) {
    const dry = flags.has('--dry-run');
    // Under --fix a file is rewritten in place; stdin was refused before we got here, so `f` is a real path.
    const before = flags.has('--fix') || dry ? textOf(f) : null;
    if (before !== null) {
      const r = fix(before, parseOptions(f));
      const verb = dry ? 'would fix' : 'fixed';
      const found = external ? scanExternal(before, external) : [];
      const secrets = findingSecrets(found);
      for (const a of r.applied)
        process.stderr.write(
          `${f}:${a.line}: ${verb} [${a.code}] ${maskSecrets(a.note, secrets)}${a.guess ? ' (a guess: check it)' : ''}\n`,
        );
      let after = r.src;
      if (external) {
        const e = redactExternal(r.src, external, parseOptions(f));
        for (const a of e.applied) process.stderr.write(`${f}:${a.line}: ${verb} [external] ${a.note}\n`);
        // A finding no placeholder can stand in for without breaking the page stays, and is reported again below.
        for (const s of e.skipped)
          process.stderr.write(
            `${f}:${s.line}: not fixed [external] ${s.kind} left as written: a placeholder there would break the page\n`,
          );
        after = e.src;
      }
      if (dry) {
        // Neither kind of repair changes the line count, so a line-by-line comparison is the whole diff.
        const was = before.split('\n');
        const cuts = keyCuts(before, found);
        after.split('\n').forEach((line, i) => {
          if (line !== was[i]) process.stderr.write(`${f}:${i + 1}:\n- ${echo(was, i + 1, cuts)}\n+ ${line}\n`);
        });
      } else if (after !== before) writeFileSync(f, after);
    }
    // Files are reported one after the other, in the order given, and stdin can be read only once.
    // oxlint-disable-next-line eslint/no-await-in-loop -- sequential on purpose
    const page = await load(f, {
      artifact: flags.has('--artifact'),
      images: inputs.images,
      icons: inputs.icons,
      pack: inputs.pack,
      encode: false,
      external,
      themed: brand !== null,
    });
    // A manifest's parts are reported after it, each under its own name (D85); --fix repairs only the files named.
    for (const { name, src, doc, findings } of [page, ...page.parts]) {
      all[name] = doc.diagnostics;
      if (!flags.has('--json')) report(name, src, doc.diagnostics, keyCuts(src, findings));
      count(doc.diagnostics);
      leaks += findings.length;
    }
  }
  if (flags.has('--json')) process.stdout.write(`${JSON.stringify(all, null, 2)}\n`);
  else process.stderr.write(`${summary(bad, warned)}\n`);
  return bad || leaks ? 1 : 0;
}

const COMMANDS = ['build', 'watch', 'check', 'ast'] as const;
type Command = (typeof COMMANDS)[number];

/** Every flag some command takes. A flag no command knows is a usage error; one only another command knows is ignored (spec section 9). */
const FLAGS = [
  '--force',
  '--unsafe-html',
  '--allow-remote',
  '--artifact',
  '--shell',
  '--json',
  '--fix',
  '--dry-run',
  '--link-images',
  '--external',
  '--theme-strict',
];
/** The options that take a value, as `NAME VALUE` or `NAME=VALUE` (`--allow` only as `--allow=VALUE`). */
const VALUE_OPTIONS = new Set(['-o', '--image-max', '--allow', '--theme', '--icons', '--pack']);
/** What a misspelled option is compared with: the flags, plus the options that take a value and the ones `main` handles before it parses. */
const KNOWN_OPTIONS = [...FLAGS, '--allow', '--help', '--version', '-o', '--image-max', '--theme', '--icons', '--pack', '-h', '-V'];

interface Args {
  cmd: Command;
  files: string[];
  out: string | null;
  /** `--image-max` in bytes, or null when it was not given. */
  imageMax: number | null;
  /** `--theme`'s file, or null when it was not given. */
  theme: string | null;
  /** `--icons`' folder, or null when it was not given. */
  icons: string | null;
  /** `--pack`'s file, or null when it was not given. */
  pack: string | null;
  flags: Set<string>;
  /** The names of `--allow=`, all of them. */
  allow: string[];
}

/** A size such as `300k`, `2m` or `524288` (k and m are 1024 and 1024 squared; a trailing b is allowed) in bytes, or null if it is not one or is zero. */
function parseSize(text: string): number | null {
  const m = /^(\d{1,9})([km]?)b?$/i.exec(text);
  const bytes = m ? Number(m[1]) * (m[2] === '' ? 1 : 1024 ** (m[2].toLowerCase() === 'k' ? 1 : 2)) : 0;
  return bytes > 0 ? bytes : null;
}

/** The usage error is its message, or null when the usage alone says it (no command at all). */
interface UsageError {
  usage: string | null;
}

function unknownOption(arg: string): string {
  const near = nearest(KNOWN_OPTIONS, arg);
  return `unknown option ${arg}${near ? `; did you mean ${near}?` : ''}`;
}

/** The options that name one file or folder, and what the usage error calls it. */
const PATH_OPTIONS = new Map([
  ['-o', 'a file name'],
  ['--theme', 'a tokens file'],
  ['--icons', 'a folder'],
  ['--pack', 'a pack file'],
]);

/** Split the command line into the command, its files, `-o`, `--allow=` and its flags, or say what is wrong with it. */
function parseArgs(argv: string[]): Args | UsageError {
  const [cmd, ...rest] = argv;
  if (!cmd) return { usage: null };
  if (cmd.startsWith('-'))
    return {
      usage: KNOWN_OPTIONS.includes(cmd.split('=')[0]) ? `${cmd} goes after the command: lede <command> FILE ${cmd}` : unknownOption(cmd),
    };
  if (!(COMMANDS as readonly string[]).includes(cmd)) return { usage: `unknown command ${cmd}` };
  const flags = new Set<string>();
  const files: string[] = [];
  const allow: string[] = [];
  const paths = new Map<string, string>();
  let imageMax: number | null = null;
  let options = true; // until `--`, after which every word is a FILE
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    const name = a.split('=', 1)[0];
    if (!options) files.push(a);
    else if (a === '--') options = false;
    else if (VALUE_OPTIONS.has(name)) {
      // `NAME VALUE` takes the next word (`spaced`), `NAME=VALUE` the rest of this one.
      const spaced = a === name;
      const value = spaced ? rest[++i] : a.slice(name.length + 1);
      // For -o and --theme a spaced value that is itself an option is a forgotten value, not a file called --force;
      // -o=--force says it on purpose.
      const file = !!value && !(spaced && value.startsWith('-'));
      const what = PATH_OPTIONS.get(name);
      if (what !== undefined) {
        if (!file) return { usage: `${name} needs ${what}` };
        if (paths.has(name)) return { usage: `${name} given more than once` };
        paths.set(name, value);
      } else if (name === '--image-max') {
        const bytes = parseSize(value ?? '');
        if (bytes === null) return { usage: '--image-max needs a size such as 300k or 2m' };
        imageMax = bytes;
      } else {
        // --allow takes only the `=` form.
        const names = (spaced ? '' : value)
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean);
        if (!names.length) return { usage: '--allow needs host names: --allow=host1,host2' };
        allow.push(...names);
      }
    } else if (FLAGS.includes(a)) flags.add(a);
    else if (a !== '-' && a.startsWith('-')) return { usage: unknownOption(a) };
    else files.push(a);
  }
  if (!files.length) return { usage: 'no file given' };
  if (flags.has('--theme-strict') && !paths.has('--theme') && cmd !== 'ast') return { usage: '--theme-strict needs --theme FILE' };
  const stdin = files.filter((f) => f === '-').length;
  if (stdin > 1) return { usage: '- (stdin) can be given only once' };
  if (stdin && cmd === 'watch') return { usage: 'watch needs a file, not - (stdin)' };
  if (stdin && (flags.has('--fix') || flags.has('--dry-run')))
    return { usage: '--fix and --dry-run rewrite the file, and a document read from - (stdin) has none' };
  // Silence would read as a clean page: a list of names that nothing checks is a mistake, not an ignored flag.
  if (cmd === 'check' && allow.length && !flags.has('--external')) return { usage: '--allow only means something with --external' };
  const path = (name: string): string | null => paths.get(name) ?? null;
  return {
    cmd: cmd as Command,
    files,
    out: path('-o'),
    imageMax,
    theme: path('--theme'),
    icons: path('--icons'),
    pack: path('--pack'),
    flags,
    allow,
  };
}

/** True when both paths are one existing file, whatever the names: a symlink or a hard link to it counts, and a path not yet written does not. */
function sameFile(a: string, b: string): boolean {
  try {
    const x = statSync(a, { bigint: true });
    const y = statSync(b, { bigint: true });
    // Some file systems report inode 0 for everything; that says nothing.
    return x.ino !== 0n && x.ino === y.ino && x.dev === y.dev;
  } catch {
    return false;
  }
}

/** The line a failure prints: its message, and the stack only for someone who set LEDE_DEBUG. */
function failure(e: unknown): string {
  const text = e instanceof Error ? ((process.env.LEDE_DEBUG ? e.stack : undefined) ?? e.message) : String(e);
  return `lede: ${text}\n`;
}

/** The CLI package's own version, read when asked: the release workflow rewrites it, and `../package.json` is that file from src/ and from dist/. */
function version(): string {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return manifest.version;
}

async function main(argv: string[]): Promise<number> {
  if (argv.includes('--help') || argv.includes('-h') || argv[0] === 'help') {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  if (argv.includes('--version') || argv.includes('-V') || argv[0] === 'version') {
    process.stdout.write(`${version()}\n`);
    return 0;
  }
  const parsed = parseArgs(argv);
  if ('usage' in parsed) {
    process.stderr.write(`${parsed.usage === null ? '' : `lede: ${parsed.usage}\n`}${USAGE}\n`);
    return 2;
  }
  const { cmd, files, out, imageMax, theme, icons, pack: packPath, flags, allow } = parsed;
  if ((cmd === 'build' || cmd === 'watch') && flags.has('--shell') && flags.has('--unsafe-html')) {
    process.stderr.write('lede: --shell cannot be combined with --unsafe-html: raw html could plant its own controls and data block\n');
    return 2;
  }
  for (const f of files) {
    if (f === '-') continue;
    if (!existsSync(f)) {
      process.stderr.write(`lede: no such file ${f}\n`);
      return 2;
    }
    if (statSync(f).isDirectory()) {
      process.stderr.write(`lede: ${f} is a directory\n`);
      return 2;
    }
  }
  // `ast` prints the parse and takes no theme. For the others the file is read here, once, so that one that cannot be used is a usage
  // error before anything is built (a watch reads it again for every rebuild).
  let brand: LoadedTheme | null = null;
  if (cmd !== 'ast' && theme !== null) {
    try {
      brand = loadTheme({ path: theme, strict: flags.has('--theme-strict') });
    } catch (e) {
      if (!(e instanceof ThemeFileError)) throw e;
      process.stderr.write(`lede: ${e.message}\n`);
      return 2;
    }
  }
  if (cmd !== 'ast' && icons !== null && !(existsSync(icons) && statSync(icons).isDirectory())) {
    process.stderr.write(`lede: --icons ${icons} is not a folder\n`);
    return 2;
  }
  let pack: Pack | null = null;
  if (cmd !== 'ast' && packPath !== null) {
    try {
      pack = loadPack(packPath);
    } catch (e) {
      if (!(e instanceof PackFileError)) throw e;
      process.stderr.write(`lede: ${e.message}\n`);
      return 2;
    }
  }
  const inputs: Inputs = { images: flags.has('--link-images') ? null : (imageMax ?? DEFAULT_IMAGE_MAX), icons, pack, theme: brand };
  // The page goes to OUT, so OUT must not be the document: `build ok.lede -o ok.lede` would turn the source into HTML.
  const watched = cmd === 'watch' ? watchTarget(files[0], out) : null;
  const target = watched ?? (cmd === 'build' ? out : null);
  const clash = target === null ? undefined : files.find((f) => f !== '-' && sameFile(f, target));
  if (clash !== undefined) {
    process.stderr.write(`lede: ${target} is the same file as ${clash}; not overwriting the source\n`);
    return 2;
  }
  switch (cmd) {
    case 'build':
      return (await build(files[0], out, flags, inputs)) ? 0 : 1;
    case 'check':
      return await check(files, flags, inputs, allow);
    case 'ast':
      process.stdout.write(`${JSON.stringify((await load(files[0], { tabs: false })).doc, null, 2)}\n`);
      return 0;
    case 'watch':
      return watched === null ? 2 : await watchFile(files[0], watched, flags, inputs);
  }
  return 2;
}

/** The oldest Node this runs on, as `engines` in package.json says. Below it the renderer's dependencies fail to load, with a stack trace. */
const NODE_MIN = [22, 12] as const;
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
const nodeTooOld = nodeMajor < NODE_MIN[0] || (nodeMajor === NODE_MIN[0] && nodeMinor < NODE_MIN[1]);

// `lede build page.lede | head`: the reader has what it wanted and closed the pipe, which is not a failure to report.
process.stdout.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EPIPE') throw e;
  process.exit();
});

// exitCode, not exit(): exit() ends the process before a piped stdout drains, and macOS pipes hold only 64 KiB.
try {
  if (nodeTooOld) throw new Error(`Node ${NODE_MIN.join('.')} or later is needed; this is Node ${process.versions.node}`);
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  process.stderr.write(failure(e));
  process.exitCode = 70;
}
