// The shell logic of the Lede GitHub Action (action.yml), kept in a script so it can be tested and so no workflow input is ever
// interpolated into a shell command: every input arrives as an environment variable, and the CLI is run with an argument vector,
// never through a shell. It never passes --unsafe-html or --allow-remote, and has no input that could.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEMVER = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
const SAFE_VERSION = /^[0-9A-Za-z][0-9A-Za-z._+-]*$/;

/**
 * The @lede-lang/cli version to run. An explicit `input` wins. Otherwise the action's own ref, when it is a version tag (`v0.2.4`),
 * names the CLI release of the same number; any other ref (a branch, a SHA, a major tag such as `v0`) gets `latest`. The CLI on npm
 * can lag the repository, so an action pinned to a commit runs the newest published CLI, not that commit's.
 */
export function resolveVersion(input, actionRef) {
  const given = (input ?? '').trim();
  if (given) {
    if (!SAFE_VERSION.test(given)) throw new Error(`version "${given}" is not a version or dist-tag`);
    return given.replace(/^v(?=\d)/, '');
  }
  const m = SEMVER.exec((actionRef ?? '').trim());
  return m ? m[1] : 'latest';
}

/** `true`/`false` inputs as GitHub writes them. */
export function flag(value, fallback) {
  const v = (value ?? '').trim().toLowerCase();
  if (v === '') return fallback;
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new Error(`"${value}" is not true or false`);
}

/** A relative path that stays inside `root`, or an error. */
function inside(root, p, what) {
  if (isAbsolute(p) || normalize(p).split(sep).includes('..'))
    throw new Error(`${what} "${p}" must be a relative path inside the repository`);
  return resolve(root, p);
}

/**
 * A glob as a regular expression over `/`-separated relative paths: `**` matches any number of folders, `*` anything within one
 * name, `?` one character. Nothing else is special. (fs.globSync is experimental in Node 22.12, which this repository supports.)
 */
export function globRegExp(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      i++;
      if (pattern[i + 1] === '/') {
        i++;
        re += '(?:[^/]*/)*';
      } else re += '.*';
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[\\^$.|+()[\]{}]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** Every regular file under `dir`, as `/`-separated paths relative to it. Symbolic links are not followed or listed. */
function walk(dir, skip, prefix = '') {
  const out = [];
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix + d.name;
    if (skip(rel)) continue;
    if (d.isDirectory()) out.push(...walk(join(dir, d.name), skip, `${rel}/`));
    else if (d.isFile()) out.push(rel);
  }
  return out;
}

/**
 * The `.lede` files the patterns name, relative to `root`, sorted and unique. Patterns are one per line (a glob or a path).
 * node_modules, .git and the output folder are skipped, and so are symbolic links.
 */
export function findFiles(root, patterns, outDir) {
  const out = relative(root, outDir).split(sep).join('/');
  const skip = (q) => /(^|\/)(node_modules|\.git)$/.test(q) || (out !== '' && q === out);
  const res = [];
  for (const raw of patterns.split(/\r?\n/)) {
    const pat = raw.trim();
    if (!pat) continue;
    inside(root, pat, 'file pattern');
    res.push(globRegExp(normalize(pat).split(sep).join('/')));
  }
  const all = walk(root, skip).filter((f) => f.endsWith('.lede'));
  return all.filter((f) => res.some((re) => re.test(f))).toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The output path of a source file: the same folders under `outDir`, `.html` in place of `.lede`. */
export const outputFor = (outDir, rel) => join(outDir, rel.replace(/\.lede$/, '.html'));

/** npm's `npm` or `npx` as a program and its first arguments. On Windows they are .cmd files, which Node starts only through a shell, so its own script runs instead. */
export function npmCommand(name, platform = process.platform, node = process.execPath) {
  return platform === 'win32' ? [node, join(dirname(node), 'node_modules', 'npm', 'bin', `${name}-cli.js`)] : [name];
}

/** Whether npm has `version` of the CLI. True when npm cannot be asked: the command that follows then gives the reason. */
function onNpm(version, cwd) {
  const [npm, ...first] = npmCommand('npm');
  const r = spawnSync(npm, [...first, 'view', `@lede-lang/cli@${version}`, 'version'], { cwd, encoding: 'utf8', shell: false });
  if (r.error || (r.status !== 0 && !/E404/.test(r.stderr))) return true;
  return r.stdout.trim() !== '';
}

/**
 * The version to run once npm is asked. A release is tagged before its CLI is approved on npm, so a tag's own version can be missing for
 * a while, or for good: the newest published one runs then, with a warning. A version the workflow names is never replaced.
 */
export function publishedVersion(version, input, has, warn) {
  if (version === 'latest' || has(version)) return version;
  if ((input ?? '').trim())
    throw new Error(`npm has no @lede-lang/cli ${version}; the versions are at https://www.npmjs.com/package/@lede-lang/cli`);
  warn(
    `npm has no @lede-lang/cli ${version} yet, the version of this action's tag; using the latest one. Set the version input to choose.`,
  );
  return 'latest';
}

function run(cli, args, cwd) {
  const r = spawnSync(cli[0], [...cli.slice(1), ...args], { cwd, stdio: 'inherit', shell: false });
  if (r.error) throw r.error;
  return r.status ?? 1;
}

/** Build every file; returns what was built. Throws on the first failure, after saying which file. */
export function main(env, log = console.log) {
  const root = resolve(env.GITHUB_WORKSPACE || process.cwd());
  const outDir = inside(root, (env.LEDE_OUT_DIR || '_site').trim(), 'out-dir');
  const check = flag(env.LEDE_CHECK, true);
  const artifact = flag(env.LEDE_ARTIFACT, false);
  const wanted = resolveVersion(env.LEDE_VERSION, env.LEDE_ACTION_REF);
  const version = env.LEDE_CLI
    ? wanted
    : publishedVersion(
        wanted,
        env.LEDE_VERSION,
        (v) => onNpm(v, root),
        (m) => log(`::warning::${m}`),
      );
  // LEDE_CLI replaces the npx command (for tests and local runs): a program and its arguments, split on spaces, never run by a shell.
  const cli = env.LEDE_CLI ? env.LEDE_CLI.trim().split(/\s+/) : [...npmCommand('npx'), '--yes', `@lede-lang/cli@${version}`];
  const files = findFiles(root, env.LEDE_FILES || '**/*.lede', outDir);
  if (files.length === 0) throw new Error(`no .lede files match: ${(env.LEDE_FILES || '**/*.lede').split(/\r?\n/).join(', ')}`);
  // A name that starts with `-` would read as an option.
  const arg = (f) => (f.startsWith('-') ? `./${f}` : f);
  log(`lede ${version}: ${files.length} file${files.length === 1 ? '' : 's'}`);
  if (check) {
    if (run(cli, ['check', ...(artifact ? ['--artifact'] : []), ...files.map(arg)], root) !== 0)
      throw new Error('lede check found errors; they are listed above');
  }
  const built = [];
  for (const f of files) {
    const dest = outputFor(outDir, f);
    mkdirSync(dirname(dest), { recursive: true });
    if (run(cli, ['build', arg(f), '-o', dest, ...(artifact ? ['--artifact'] : [])], root) !== 0)
      throw new Error(`lede build failed for ${f}`);
    built.push(relative(root, dest).split(sep).join('/'));
  }
  const result = { files: built, outDir: relative(root, outDir).split(sep).join('/') };
  if (env.GITHUB_OUTPUT) {
    const d = `lede_${randomBytes(8).toString('hex')}`;
    appendFileSync(env.GITHUB_OUTPUT, `files<<${d}\n${built.join('\n')}\n${d}\nout-dir<<${d}\n${result.outDir}\n${d}\n`);
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const r = main(process.env);
    console.log(`built ${r.files.length} file${r.files.length === 1 ? '' : 's'} into ${r.outDir}`);
  } catch (e) {
    console.log(`::error::${String(e instanceof Error ? e.message : e).replace(/[\r\n%]/g, ' ')}`);
    process.exitCode = 1;
  }
}
