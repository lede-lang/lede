// `--icons DIR` and `--pack FILE` (D91, D92): diagram nodes and groups take an icon from a local folder, and a pack file says how
// kinds name the files of one icon set and how its group kinds are drawn. Lede ships no icon and no pack.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { walkBlocks } from '@lede-lang/core';
import type { Diagnostic, LedeDocument } from '@lede-lang/core';
import { EncodingError, decode } from './text.ts';

/** The largest icon file read, in bytes. */
const ICON_MAX = 64 * 1024;
/** The largest pack file read, in bytes. */
const PACK_MAX = 64 * 1024;

/** One naming rule: a file whose name (without `.svg`) starts with `prefix` and ends with `suffix` is the icon named by what lies between, after one leading `strip` word is dropped, in lower case. */
interface IconRule {
  prefix: string;
  suffix: string;
  strip: string[];
}
/** How a pack draws one group kind: the boundary's line, and the file (without `.svg`) of its corner icon when it has one. */
interface GroupLook {
  stroke: string | undefined;
  dash: string | undefined;
  icon: string | undefined;
}
/** A pack file, validated. */
export interface Pack {
  name: string;
  /** Kinds that start with this belong to the pack: `aws-` makes `aws-lambda` name the icon `lambda`. */
  prefix: string;
  icons: IconRule[];
  aliases: ReadonlyMap<string, string>;
  groups: Record<string, GroupLook>;
}
export class PackFileError extends Error {}

/** With no pack, a kind names the file of the same name: kind `queue` is `queue.svg`. An absent file is no finding. */
const PLAIN: Pack = { name: '', prefix: '', icons: [{ prefix: '', suffix: '', strip: [] }], aliases: new Map(), groups: {} };

const KIND = /^[a-z][\w-]*$/;
const STROKE = /^(#[0-9a-fA-F]{6}|fg)$/;
const DASH = /^(none|\d{1,2}( \d{1,2}){0,3})$/;
const FILE = /^[\w.-]{1,120}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown, max = 120): v is string => typeof v === 'string' && v.length <= max;

/**
 * Read `--pack`'s file. The operator names it, so it is not confined to the document's tree; it is read as JSON and nothing else, from a
 * regular file of at most 64 KiB, and it holds names and line styles only: no path, no pattern and nothing that runs (spec section 9).
 * Throws `PackFileError` for a file that cannot be used.
 */
export function loadPack(path: string): Pack {
  const fail = (why: string): never => {
    throw new PackFileError(`--pack ${path}: ${why}`);
  };
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat) return fail('no such file');
  if (!stat.isFile()) return fail('not a regular file');
  if (stat.size > PACK_MAX) return fail('larger than 64 KiB');
  let raw: unknown;
  try {
    raw = JSON.parse(decode(readFileSync(path)));
  } catch (e) {
    return fail(e instanceof EncodingError ? e.message : 'not JSON');
  }
  if (!isRecord(raw)) return fail('not a JSON object');
  if (raw['lede-pack'] !== 1) return fail('"lede-pack" must be 1');
  const prefix = raw.prefix;
  if (!isText(prefix, 24) || !/^[a-z][a-z0-9]*-$/.test(prefix))
    return fail('"prefix" must be a lowercase word that ends in a hyphen, such as "aws-"');
  const icons: IconRule[] = [];
  for (const r of Array.isArray(raw.icons) ? raw.icons : fail('"icons" must be a list of naming rules')) {
    if (!isRecord(r)) return fail('each entry of "icons" must be an object');
    const strip = r.strip ?? [];
    if (!isText(r.prefix ?? '') || !isText(r.suffix ?? '') || !Array.isArray(strip) || !strip.every((s) => isText(s)))
      return fail('an "icons" rule holds "prefix", "suffix" (text) and "strip" (a list of text)');
    icons.push({ prefix: (r.prefix ?? '') as string, suffix: (r.suffix ?? '') as string, strip: strip });
  }
  const aliases = new Map<string, string>();
  for (const [k, v] of Object.entries(isRecord(raw.aliases ?? {}) ? (raw.aliases ?? {}) : fail('"aliases" must be an object'))) {
    if (!isText(v)) return fail(`alias "${k}" must be text`);
    aliases.set(k, v);
  }
  const groups: Record<string, GroupLook> = {};
  for (const [k, v] of Object.entries(isRecord(raw.groups ?? {}) ? (raw.groups ?? {}) : fail('"groups" must be an object'))) {
    if (!KIND.test(k) || !k.startsWith(prefix)) return fail(`group kind "${k}" must be a kind that starts with "${prefix}"`);
    if (!isRecord(v)) return fail(`group kind "${k}" must be an object`);
    if (v.stroke !== undefined && !(isText(v.stroke) && STROKE.test(v.stroke))) return fail(`${k}: "stroke" must be #RRGGBB or "fg"`);
    if (v.dash !== undefined && !(isText(v.dash) && DASH.test(v.dash))) return fail(`${k}: "dash" must be "none" or up to four numbers`);
    if (v.icon !== undefined && !(isText(v.icon) && FILE.test(v.icon))) return fail(`${k}: "icon" must be a file name without a folder`);
    groups[k] = { stroke: v.stroke, dash: v.dash, icon: v.icon };
  }
  return { name: isText(raw.name) ? raw.name : '', prefix, icons, aliases, groups };
}

/** The icon name a file answers to under the pack's rules, or null when no rule takes it. */
function slug(file: string, rules: IconRule[]): string | null {
  const name = basename(file, '.svg');
  for (const r of rules) {
    if (!name.startsWith(r.prefix) || !name.endsWith(r.suffix) || name.length <= r.prefix.length + r.suffix.length) continue;
    let s = name.slice(r.prefix.length, name.length - r.suffix.length);
    const lead = r.strip.find((w) => s.startsWith(w) && s.length > w.length);
    if (lead) s = s.slice(lead.length);
    return s.toLowerCase();
  }
  return null;
}

/** Every icon under `dir`: by name under the pack's rules (`names`) and by file name (`files`). Taken in path order, so the result is the same on every machine. */
function indexOf(dir: string, rules: IconRule[]): { names: Map<string, string>; files: Map<string, string> } {
  const names = new Map<string, string>();
  const files = new Map<string, string>();
  for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' }).toSorted()) {
    if (!f.endsWith('.svg') || f.includes('__MACOSX')) continue;
    const s = slug(f, rules);
    if (s && !names.has(s)) names.set(s, join(dir, f));
    const name = basename(f, '.svg');
    if (!files.has(name)) files.set(name, join(dir, f));
  }
  return { names, files };
}

/** The file as a data: URI, or null when it is not a small SVG file. Without `encode` (`lede check`) the URI has no payload. */
function read(file: string, encode: boolean): string | null {
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > ICON_MAX) return null;
  const bytes = readFileSync(file);
  if (!/<svg[\s>]/.test(bytes.toString('latin1', 0, 1024))) return null;
  return `data:image/svg+xml;base64,${encode ? bytes.toString('base64') : ''}`;
}

/**
 * Gives flow-diagram nodes and groups their icons, as data: URIs read from `dir` (the reader's own folder; null when `--icons` was not
 * given), and gives a group of a kind the pack knows its line. The document names an icon and never a path, so it reads nothing outside
 * the folder. Under a pack, a kind with its prefix and no icon keeps its tag and gets W `diagram-icon`; with no pack a kind is the name
 * of a file and an absent one is no finding.
 */
export function attachIcons(doc: LedeDocument, dir: string | null, pack: Pack | null, encode = true): Diagnostic[] {
  const out: Diagnostic[] = [];
  const p = pack ?? PLAIN;
  let index: ReturnType<typeof indexOf> | null = null;
  const icons = () => (index ??= indexOf(dir ?? '', p.icons));
  walkBlocks(doc.blocks, (b) => {
    if (b.type !== 'diagram' || b.kind !== 'flow') return;
    const warn = (message: string, detail: Record<string, string>) =>
      out.push({ severity: 'warning', code: 'diagram-icon', message: `${b.name}: ${message}`, line: b.line, col: 1, detail });
    for (const n of dir === null ? [] : b.nodes) {
      if (!n.kind?.startsWith(p.prefix)) continue;
      const name = n.kind.slice(p.prefix.length);
      const file = icons().names.get(p.aliases.get(name) ?? name);
      const uri = file ? read(file, encode) : null;
      if (uri) n.icon = uri;
      else if (file)
        warn(`the icon file for ${n.kind} is not an SVG file of at most 64 KiB; node ${n.id} keeps its tag`, {
          node: n.id,
          kind: n.kind,
          reason: 'type',
        });
      else if (pack) {
        const near = [...icons().names.keys()].filter((k) => k.includes(name)).slice(0, 4);
        const hint = near.length ? ` (did you mean ${near.map((k) => p.prefix + k).join(', ')}?)` : '';
        warn(`no icon named ${n.kind} in the --icons folder${hint}; node ${n.id} keeps its tag`, {
          node: n.id,
          kind: n.kind,
          reason: 'unknown',
        });
      }
    }
    for (const g of b.groups) {
      if (!g.kind?.startsWith(p.prefix)) continue;
      const look = pack ? pack.groups[g.kind] : undefined;
      if (pack && !look) {
        const known = Object.keys(pack.groups).join(', ');
        warn(`${g.kind} is not a group kind of the pack (${known}); group "${g.label}" is drawn as a plain group`, {
          group: g.id,
          kind: g.kind,
          reason: 'unknown',
        });
        continue;
      }
      if (look?.stroke || look?.dash) g.line = { stroke: look.stroke ?? 'fg', dash: look.dash ?? 'none' };
      const wanted = pack ? look?.icon : g.kind;
      if (dir === null || !wanted) continue;
      const file = icons().files.get(wanted);
      const uri = file ? read(file, encode) : null;
      if (uri) g.icon = uri;
      else if (pack)
        warn(`the --icons folder has no group icon for ${g.kind}; group "${g.label}" is drawn without one`, {
          group: g.id,
          kind: g.kind,
          reason: file ? 'type' : 'missing',
        });
    }
  });
  return out;
}
