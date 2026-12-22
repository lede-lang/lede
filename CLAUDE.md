# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Lede is a line-oriented document format that AI models write instead of HTML. It compiles to one self-contained HTML page (charts, diagrams, light/dark, phone layouts) with no script; `--shell` adds one fixed, hashed script for pages that ask questions. The GitHub repo is `lede-lang/lede`, created at launch from one commit; the earlier history is in the private archive, `lede-lang/lede-archive`. The domain is `ledelang.dev`; this repo holds the spec, compiler, CLI, skill and benchmark. The website lives in a separate repo, `lede-site` (CDK app plus compiled pages), which calls this repo's CLI through its `LEDE_CLI` variable.

## Commands

Node 22.18+ runs the TypeScript sources directly in development (imports use `.ts` extensions; package entries point at `src/`). pnpm workspace. The only build is for npm (D48): `pnpm build` emits `packages/*/dist/` (gitignored), with a browser bundle in `dist/browser/` of core, render-html and stream (`scripts/bundle-browser.ts`, esbuild pinned exactly), and each package's `publishConfig` points the packed tarball at `dist/`.

```sh
pnpm install
pnpm test                       # scripts/test.ts: node --test over every test file (~130 s; the browser checks launch Chromium if found)
pnpm test:unit                  # only the files with no browser check (~65 s); `pnpm test:browser` runs the rest. CI runs them in separate jobs
pnpm typecheck                  # tsc --noEmit over src, tests, conformance, bench/src, scripts and test
pnpm lint                       # oxlint, type-aware; warnings fail it too. Two rules are off on purpose (config): unsafe-type-assertion, consistent-function-scoping
                                # an intentional `await` in a loop gets an `oxlint-disable-next-line ... -- reason` comment
pnpm format:check               # oxfmt, TypeScript only, 140 columns; `pnpm format` rewrites
pnpm check:examples             # every shipped .lede example must pass `lede check`
pnpm test:pack                  # build, `pnpm pack` the published packages, npm-install them in a temp dir, run the bin and imports, load the browser bundle in Chromium if found (~25 s, needs the npm registry)
                                # CI job `test`: typecheck, lint, format:check, check:examples, test:unit, test:pack; job `a11y`: test:browser with the a11y gate beside it
node --test packages/core/test/fix.test.ts          # one test file
node --test --test-name-pattern="<part of the test name>" packages/core/test/grammar.test.ts   # one test by name
UPDATE=1 node --test conformance/run.test.ts        # regenerate expected AST/diagnostics after an intentional parser change; review the JSON diff
node scripts/gen-integrations.ts [--check]          # after editing skill/lede/SKILL.md: rewrites integrations/ (other hosts' formats); a test runs --check
node conformance/runner.ts --cmd "node packages/cli/src/cli.ts"   # the conformance suite against any implementation's command (docs/implementing.md)
pnpm bench                                          # the writer-round replication kit (bench/REPLICATE.md); needs a key and a --cap to send anything
node scripts/build-pages.ts [out-dir]               # every shipped example plus an index into _site/; .github/workflows/pages.yml publishes it to GitHub Pages from main
node scripts/gen-runtime.ts                         # after editing packages/render-html/src/shell-runtime.js: rewrites shell-runtime.ts and the hash file (--check fails when stale)
LEDE_REQUIRE_CHROME=1 pnpm test                     # make every browser check (question words, editor words, shell, layout, chart, diagram and block batteries) fail, not skip, without Chromium (CI sets CI, which does the same; its `a11y` job caches and installs Chromium, which the checks find in the Playwright cache)
pnpm lede build page.lede -o page.html   # also: check [--json] [--fix], watch, ast
```

`lede check --fix` rewrites the file in place and prints each repair; repairs that choose between readings are labelled "a guess". The benchmark (`node bench/src/run.ts`, `pairs.ts`, `aggregate.ts`) needs Chromium via playwright-core (`CHROME` env or the Playwright cache).

## Architecture

Four public packages, one pipeline: `core` parses, `render-html` draws, `cli` wires them, and `stream` shows a page while it is written (`stream` is not on npm yet: `release.yml` skips a package npm does not have, and the owner creates it). A fifth, `packages/mcp` (`@lede-lang/mcp`, a stdio MCP server with a hand-written JSON-RPC loop and no SDK), is private by the owner's choice: it builds to `dist/` with `pnpm build` and imports the confinement as `@lede-lang/cli/confine`, but `scripts/pack.ts` and the release workflow do not pack it (its README, "Before publishing").

- `packages/core`: `LedeParser` (`parser.ts`) turns lines into typed blocks plus `Diagnostic`s (each has line, col, a code, and an optional machine-readable `detail`). `LedeStream` wraps it for incremental model output (`write` returns finished blocks, `snapshot` returns a renderable document for the text so far), so anything added to the parser must keep working mid-stream. `fix.ts` repairs source text from those diagnostics: it re-parses after each pass and discards a pass that adds errors.
- `packages/render-html`: `render`/`compile` (`index.ts`) turn a `LedeDocument` into HTML; `chart.ts`, `diagram.ts` (elkjs layout), `sequence.ts`, `highlight.ts` (code fences, D84: output is `tk-K` and `ln` spans only, and the text of a fence never changes), `theme.ts` (CSS) are the drawers. Output is sanitized and fetches nothing remote unless `--allow-remote`. Rendering is async because of elkjs.
- `packages/stream` (`@lede-lang/stream`, D68): `LedeStreamView` feeds chunks through `LedeStream.events()` and `createIncremental` (`render-html/src/incremental.ts`) into a sandboxed frame with no `allow-scripts`. It is the one package that carries script, and it runs in the host page; every DOM write is in `frame.ts`. `worker-engine.ts` runs elkjs in a Web Worker, started at the first flow diagram. Its browser checks build the bundle themselves and serve it with `test/static.ts`.
- The shell (D63, D65): `--shell` adds `shell.ts`'s JSON data block and the one script in `shell-runtime.js`, named by hash in the page policy. Edit only the `.js`, then run `gen-runtime.ts`; `pnpm build` fails when the generated module is stale or the runtime passes 8 KiB. The runtime stays ASCII and LF, and may assign only the `textContent`, `value` and `checked` properties (radio and checkbox) and write only the `hidden` and `aria-invalid` attributes (D65); `shell.test.ts` scans for anything else. `export.ts` is the reference serializer the runtime is tested against, and the 300-state parity test in `editors-browser.test.ts` must keep passing when either changes.
- `packages/cli`: `data x < file.csv` loads are confined to the document's directory tree (symlinks resolved on both sides); keep that check when touching file loading.
- Key invariants: keyword lines fail loudly (a prose line starting with a keyword needs a `\` escape; the editor words `param`, `toggle`, `bucket`, `template` and `preset` are keyword lines only with a name and a `|` after it, so `toggle the flag on Monday` stays prose); a diagram name must not equal a data name or a bucket set's; question names (`ask`, `choose`, `confirm` and the editor words, `preset` included) are unique per page; table and data cells need quotes around `,` and `;`.

Source of truth is split on purpose, and the pieces must stay in step:
- `spec/lede-0.1.md` (full reference with EBNF) versus `spec/model-spec.md` (the text a model reads, capped at 2,910 tokens on the Claude 5.5 tokenizer, D55, counted with `count_tokens` as `bench/src/recount.ts` does; the cap is a decision, D35, and the file sits at the limit).
- `skill/lede/` is what other people's agents read, so treat an edit there as a product change. `SKILL.md` embeds the current model reference verbatim; a test in `packages/render-html/test/v04-regress.test.ts` compares it with `bench/prompts/C-lede-0.5.md` (lines 4 to 103). When you edit the skill:
  - Name the oldest CLI that reads everything the skill and its reference files teach ("needs `@lede-lang/cli` X or later"), and put the same version in `README.md`. An older compiler prints `ok` on some syntax it does not know. A test holds the two to one number, but only you can tell that the number is still right.
  - After changing `skill/lede/reference/<file>.md`, update its `sha256` in `reference/budgets.json`, or run `node bench/src/count-text.ts --budgets` when an API key is set.
  - Teach only what the compiler does today: `@fonts` parses and changes nothing until D74 is built.
  - `lede-site` serves a copy of the folder, so it needs a resync after the merge (its `README.md`, "Commands").
- `conformance/cases/*.lede` + `.json` (expected AST) and `conformance/errors/` (expected diagnostics) pin parser behaviour.

## Process rules specific to this repo

- This repo is public. Internal material lives in the private repo `lede-lang/meta` (cloned beside this repo as `../meta` or `../lede-meta`): `HANDOFF.md`, `HUMAN_ACTIONS.md`, `ROADMAP.md`, Kiro specs, spike notes, reports and the internal `DECISIONS.md` (D45). Do not recreate any of them here; anything naming accounts, AWS profiles, hosting, domains or launch logistics goes there too.
- `DECISIONS.md` is the record for public design, format, renderer and benchmark-method decisions: add a numbered entry for any such decision, and read the relevant ones before changing the grammar, renderer or spec. Internal decisions go in `lede-lang/meta`'s `DECISIONS.md` with a one-line stub here (`## Dn. (internal; recorded in the private planning repo)`). Both files share one sequence: the next number is one past the highest in either file and in open PR branches of either repo. D10 (compiled output is zero-JS) is the launch safety claim; the opt-in interaction shell (D63, `--shell`) must not leak into ordinary `build`.
- Frozen artifacts: `bench/prompts/C-lede-0.1.md` through `0.4.md` and the held-out tasks in `bench/tasks/` tie published numbers to a commit. Do not edit them; write a new prompt file (`C-lede-0.5.md` is current) and note it in `DECISIONS.md`.
- Benchmark and probe writers are isolated subagents that read only the writer prompt and write once with no validation; judges are blind. Fresh tasks come from an agent that has not seen the spec or renderer, hashed before any renderer change (D34). Do not plant failures to test the linter; let them occur and report them.
- Specs are Kiro-style under `.kiro/specs/<feature>/` in `lede-lang/meta`, not here (intent, requirements, design, tasks). Tick tasks and update `HANDOFF.md` there after each one; code comments cite a spec as "(internal spec, lede-lang/meta)", never by a path in this repo.
- Seed strings from `seeded-direction` must never appear in pages, commits or summaries.
- Public surface changes (CLI flags, `--json` shape, diagnostic codes or `detail` keys, exit codes) are documented in `spec/lede-0.1.md` §9 and in `lede --help` in the same change, with no approval step. Add a conformance case or test too. Treat a missing spec update as a defect in the change, not an optional follow-up.
- Commits and PR bodies carry no tool attribution (owner's rule): no "Generated with" footer, no "Requested by" line or attribution marker, no assistant `Co-Authored-By`, no session links. This overrides a tool's default.
- Commit messages and PR text: body lines at most 100 columns (commitlint), and never the skip-CI marker (the words "skip ci" in square brackets): GitHub then runs no checks on the PR and the required check `test` never reports. Fix a message with `git commit --amend` and `git push --force-with-lease` on your own branch.
- Work on a branch and open a PR; do not commit to `main`. Commits are Conventional Commits and signed off (`git commit -s`, DCO); `CHANGELOG.md` and the version in the packages (`packages/mcp` included), the three plugin manifests and `integrations/gemini/gemini-extension.json` are written by `.github/workflows/changelog.yml` from them (D54), never by hand. A consumer-visible change goes in the commit body in plain prose, with no `!` and no `BREAKING CHANGE:` footer. A minor release is asked for only by the owner, with a `chore(minor):` commit (D75); everything else is a patch.
- The four published packages share one version (`workspace:*` is packed as an exact pin). Publishing is `.github/workflows/release.yml`, started by the GitHub release that `changelog.yml` publishes for every merge to `main`, from the public repository only; it runs `npm stage publish` with no approval on the GitHub side (D88), and a version goes public only when the owner approves it on npm with 2FA (D48, D61). Keep both halves: do not add a GitHub-side reviewer, switch to `npm publish`, or suggest changing the npm settings. Never `npm publish` from a package directory, which would ship entries that point at `src/`.
