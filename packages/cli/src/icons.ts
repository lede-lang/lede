// `--icons DIR` (D91): diagram nodes whose kind is `aws-NAME` take the official AWS icon of that name from a local folder.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { walkBlocks } from '@lede-lang/core';
import type { Diagnostic, LedeDocument } from '@lede-lang/core';

/** The kind prefix that asks for an icon. */
const PREFIX = 'aws-';
/** The largest icon file read, in bytes. The package's 48-unit SVGs are 1 to 8 KiB each. */
const ICON_MAX = 64 * 1024;

/** Short names for services whose icon name is long. */
const ALIASES: Record<string, string> = {
  s3: 'simple-storage-service',
  iam: 'identity-and-access-management',
  sqs: 'simple-queue-service',
  sns: 'simple-notification-service',
  ses: 'simple-email-service',
  kms: 'key-management-service',
  acm: 'certificate-manager',
  cfn: 'cloudformation',
  ssm: 'systems-manager',
  ecs: 'elastic-container-service',
  eks: 'elastic-kubernetes-service',
  ecr: 'elastic-container-registry',
  elb: 'elastic-load-balancing',
  apigw: 'api-gateway',
  r53: 'route-53',
};

/**
 * The group kinds AWS draws a corner icon for (D92), to the name of the file in the package's group icons. `aws-az` and
 * `aws-security-group` have a line of their own and no icon, so they are not here and get no warning.
 */
const GROUP_ICONS: Record<string, string> = {
  'aws-cloud': 'AWS-Cloud-logo_32',
  'aws-account': 'AWS-Account_32',
  'aws-region': 'Region_32',
  'aws-vpc': 'Virtual-private-cloud-VPC_32',
  'aws-public-subnet': 'Public-subnet_32',
  'aws-private-subnet': 'Private-subnet_32',
  'aws-auto-scaling-group': 'Auto-Scaling-group_32',
  'aws-data-center': 'Corporate-data-center_32',
};
const NO_GROUP_ICON = new Set(['aws-az', 'aws-security-group']);

/**
 * The word a kind names an icon file by, or null for a file that is not one of the two sets read: the 48-unit service icons
 * (`Arch_Amazon-Simple-Storage-Service_48.svg` is `simple-storage-service`) and the light general icons (`Res_Users_48_Light.svg` is `users`).
 */
function slug(file: string): string | null {
  const m = /^(?:Arch_(?:Amazon-|AWS-)?(.+)_48|Res_([A-Za-z-]+)_48_Light)$/.exec(basename(file, '.svg'));
  return m ? (m[1] ?? m[2]).toLowerCase() : null;
}

/** Every icon under `dir`, an unzipped AWS Architecture Icons package, by slug. Files are taken in name order, so the result is the same on every machine. */
function indexOf(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' }).toSorted()) {
    if (!f.endsWith('.svg') || f.includes('__MACOSX')) continue;
    const s = slug(f);
    if (s && !out.has(s)) out.set(s, join(dir, f));
    // A group icon is looked up by its file name, which no service or general slug can equal (it ends in `_32`).
    const name = basename(f, '.svg');
    if (name.endsWith('_32') && !out.has(name)) out.set(name, join(dir, f));
  }
  return out;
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
 * Gives every flow-diagram node whose kind is `aws-NAME`, and every group whose kind has a corner icon, that icon as a data: URI read from `dir`: the reader's own
 * download of the AWS Architecture Icons package. Lede ships no icon. The document names an icon and never a path, so it can read
 * nothing outside the icon set. A kind with no icon keeps its tag and gets W `diagram-icon`.
 */
export function attachIcons(doc: LedeDocument, dir: string, encode = true): Diagnostic[] {
  const out: Diagnostic[] = [];
  let index: Map<string, string> | null = null;
  walkBlocks(doc.blocks, (b) => {
    if (b.type !== 'diagram' || b.kind !== 'flow') return;
    for (const n of b.nodes) {
      if (!n.kind?.startsWith(PREFIX)) continue;
      index ??= indexOf(dir);
      const name = n.kind.slice(PREFIX.length);
      const file = index.get(ALIASES[name] ?? name);
      const uri = file ? read(file, encode) : null;
      if (uri) {
        n.icon = uri;
        continue;
      }
      const near = file ? [] : [...index.keys()].filter((k) => !k.endsWith('_32') && k.includes(name)).slice(0, 4);
      const hint = near.length ? ` (did you mean ${near.map((k) => PREFIX + k).join(', ')}?)` : '';
      out.push({
        severity: 'warning',
        code: 'diagram-icon',
        message: file
          ? `${b.name}: the icon file for ${n.kind} is not an SVG file of at most 64 KiB; node ${n.id} keeps its tag`
          : `${b.name}: no icon named ${n.kind} in the --icons folder${hint}; node ${n.id} keeps its tag`,
        line: b.line,
        col: 1,
        detail: { node: n.id, kind: n.kind, reason: file ? 'type' : 'unknown' },
      });
    }
    for (const g of b.groups) {
      if (!g.kind?.startsWith(PREFIX) || NO_GROUP_ICON.has(g.kind)) continue;
      index ??= indexOf(dir);
      const file = index.get(GROUP_ICONS[g.kind] ?? '');
      const uri = file ? read(file, encode) : null;
      if (uri) {
        g.icon = uri;
        continue;
      }
      const known = g.kind in GROUP_ICONS;
      out.push({
        severity: 'warning',
        code: 'diagram-icon',
        message: known
          ? `${b.name}: the --icons folder has no group icon for ${g.kind}; group "${g.label}" is drawn without one`
          : `${b.name}: ${g.kind} is not a group kind (${[...Object.keys(GROUP_ICONS), ...NO_GROUP_ICON].join(', ')}); group "${g.label}" is drawn as a plain group`,
        line: b.line,
        col: 1,
        detail: { group: g.id, kind: g.kind, reason: known ? (file ? 'type' : 'missing') : 'unknown' },
      });
    }
  });
  return out;
}
