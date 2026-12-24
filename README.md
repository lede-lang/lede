# Lede: the page format AI agents write instead of HTML

[![CI](https://github.com/lede-lang/lede/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lede-lang/lede/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40lede-lang%2Fcli?label=%40lede-lang%2Fcli)](https://www.npmjs.com/package/@lede-lang/cli)
[![Release](https://img.shields.io/github/v/release/lede-lang/lede)](https://github.com/lede-lang/lede/releases/latest)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Sponsor](https://img.shields.io/badge/sponsor-AndrewChemis-ea4aaa?logo=githubsponsors)](https://github.com/sponsors/AndrewChemis)

Ask a model for a report or a dashboard and it writes thousands of tokens of HTML and CSS that you pay for, wait for and
cannot easily review, while Markdown is cheap but cannot draw a chart or a diagram. Lede (lede-lang) is the line format the
model writes instead: a few lines in, one self-contained HTML page out.

- **Five to seven times fewer output tokens** than the same model writing HTML for the same page.
- **One line per block:** headings, metric tiles, tables, charts, architecture and sequence diagrams, tabs.
- **One HTML file** with light and dark themes and a phone layout, no JavaScript by default and no remote fetch.
- **Readable while it streams:** the page compiles after every line, so a reader sees the first block at once.
- **Mistakes fail loudly:** `lede check` names the line and column, and `lede check --fix` repairs the common slips.
- **Pages can ask questions** (`ask`, `choose`, `confirm`, `export`): `--shell` adds one fixed script, pinned by hash in
  the page's policy, that copies the answers out. Without it there is no script ([every flag that changes this](docs/when-not-to-use.md)).

Site, reference, gallery and a playground that compiles Lede in your browser: [ledelang.dev](https://ledelang.dev/).

Made by [Andrew Chemis](https://andrewchemis.dev), who writes about it on the blog.

```
@title Payments platform review
kpi Uptime | 99.97% | +0.02 pts | good
data traffic = month,EMEA,APAC; Jan,410,380; Feb,430,372; Mar,455,401
chart line traffic title="Requests per month (millions)"

diagram aws dir=LR
aws: api "Payments API" svc focus
aws: db "Orders DB" db
aws: api -> db : sql
aws: group vpc "VPC 10.20.0.0/16" api, db
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/page-dark.png">
  <img src="docs/img/page-light.png" alt="A compiled Lede page: the title Payments platform review, four metric tiles (uptime, p99 latency, monthly cost, incidents) and an architecture diagram of a payments API inside a VPC." width="880">
</picture>

The top of [`examples/kitchen-sink.lede`](examples/kitchen-sink.lede) built by `lede build`, in your GitHub theme.
[See it live, with every other example.](https://lede-lang.github.io/lede/kitchen-sink.html)

## Quick start

In Claude Code, add the skill (every other host is under [Install the skill](#install-the-skill)):

```text
/plugin marketplace add lede-lang/lede
/plugin install lede@lede
```

Install the compiler the skill runs. It needs Node 22.12 or later:

```sh
npm install -g @lede-lang/cli
```

Then ask for a page in plain words:

```text
Write a Lede page that reviews last week's incidents: metric tiles, a table of events and a chart of time to recovery.
```

The agent writes a `.lede` file, checks it with `lede check` and compiles it to one HTML file you can open, email or host.
Other requests that suit it:

- "Turn `results.csv` into a dashboard page with the three charts that matter."
- "Draw the architecture of this repository as a Lede diagram, with a short note on each service."
- "Compare these two vendors on one page I can read on my phone."

No agent needed: save the source above as `page.lede` and run `lede build page.lede -o page.html`, or paste it into the
[playground](https://ledelang.dev/).

> **Status:** pre-release (0.x), on npm as `@lede-lang/cli`, `@lede-lang/html` and `@lede-lang/core` (install, below). Rendering and
> flags will change. The grammar is pinned by the conformance suite and is to be frozen as spec 1.0 on its own track (D83);
> that freeze has not happened yet.
> The MCP server, the editor grammar and the GitHub Action in this repository are not published yet.

**What Lede is not.** It is not a format for models to read documents, and it is not a UI spec that a client app interprets at run time. It is not the OpenWrt-related project of a similar name. See [when not to use Lede](docs/when-not-to-use.md).

## Examples

[**lede-lang.github.io/lede**](https://lede-lang.github.io/lede/) holds every example in [`examples/`](examples/), built from
`main` by this repository's own CLI with no flags. It is two things:

- **A registry of the blocks.** "Find an example by block" names each block (`chart line`, `diagram`, `kpi`, `cards`, `ask`,
  `tab` and the rest) with the most focused pages that use it, and every page links its `.lede` source.
- **The publishing workflow, running.** [`.github/workflows/pages.yml`](.github/workflows/pages.yml) builds the site and deploys it
  to GitHub Pages on each merge to `main`. To publish your own `.lede` files the same way, copy the workflow in
  [`action/README.md`](action/README.md).

Every page has a phone layout and a dark theme, and an ordinary build has no script; this is
[an incident report](https://lede-lang.github.io/lede/article/11-incident-report.html) at 390 pixels wide:

<p>
  <img src="docs/img/phone-light.png" alt="An incident report on a phone, light theme: title, a critical callout and four metric tiles in two columns." width="300">
  <img src="docs/img/phone-dark.png" alt="The same incident report on a phone in the dark theme." width="300">
</p>

The [twelve agent-written pages on ledelang.dev](https://ledelang.dev/gallery/) show each brief, its source and what the page
could not do; the [reference](https://ledelang.dev/reference/) has every keyword with an example to try in the playground.

## Layout

| Path | What |
|---|---|
| `spec/lede-0.1.md` | Reference spec, with EBNF grammar and error behavior. CC BY 4.0 |
| `spec/model-spec.md` | The text a model reads to write Lede (the thing under test), capped at 2,910 tokens on the Claude 5.5 tokenizer (D55). CC0 |
| `packages/core` | Streaming parser: lines in, typed AST and diagnostics out |
| `packages/render-html` | AST to page: charts, elkjs diagrams, tables, theme |
| `packages/cli` | `lede build`, `lede watch`, `lede check`, `lede ast` |
| `packages/stream` | A browser viewer that shows a page while the model is still writing it (not on npm yet; [README](packages/stream/README.md)) |
| `packages/mcp` | A stdio MCP server with check, compile and spec tools (private, not on npm; [README](packages/mcp/README.md)) |
| `scripts/pack.ts`, `scripts/bundle-browser.ts`, `test/pack.test.ts` | Build and pack the npm tarballs, each library with a browser bundle in `dist/browser/`; install and run them (`pnpm test:pack`) |
| `conformance/` | `.lede` cases with expected AST JSON, and error cases with expected diagnostics |
| `bench/` | Benchmark: tasks, generated outputs, harness, results |
| `integrations/` | The skill in other agent hosts' formats, generated from `skill/lede/SKILL.md` |
| `editors/` | A TextMate grammar and a VS Code folder: highlighting only, unpublished ([README](editors/README.md)) |
| `action/` | A composite GitHub Action that builds `.lede` files ([README](action/README.md)) |
| `demos/exfil/` | Exfiltration demo: what a poisoned brief makes a page fetch, in HTML, Markdown and Lede |
| `docs/` | [What each message means](docs/troubleshooting.md), [accessibility](docs/accessibility.md), when not to use Lede, implementing it in another language, issue triage; `docs/img/` holds this README's screenshots |
| `DECISIONS.md` | Design, format, renderer and benchmark-method decisions (ADR log) |

## Install the skill

The skill is `skill/lede/SKILL.md`. Lede is not listed in Anthropic's plugin directory yet, so `/plugin install lede` alone finds
nothing. This repository is its own plugin marketplace: add it, then install from it.

```sh
/plugin marketplace add lede-lang/lede             # Claude Code, inside a session
/plugin install lede@lede
```

The same two steps work from a terminal as `claude plugin marketplace add lede-lang/lede` and
`claude plugin install lede@lede`. Check the result with `/plugin` or `claude plugin list`, which shows `lede@lede` enabled.

To update, run `claude plugin marketplace update lede`, then `claude plugin update lede@lede`, and restart Claude Code or run
`/reload-plugins`. Auto-update is off for a marketplace like this one; turn it on in `/plugin` → Marketplaces.

To give a whole team the skill, commit this to a project's `.claude/settings.json`. Once a teammate trusts the folder, Claude
Code adds the marketplace and installs the plugin in the background; `/reload-plugins` or a restart activates it.

```json
{
  "extraKnownMarketplaces": { "lede": { "source": { "source": "github", "repo": "lede-lang/lede" }, "autoUpdate": true } },
  "enabledPlugins": { "lede@lede": true }
}
```

Other hosts, and installs with no plugin system:

```sh
npx skills add lede-lang/lede                      # any host the skills CLI supports
codex plugin marketplace add lede-lang/lede        # Codex, then run /plugins and install Lede
cp -r skill/lede ~/.claude/skills/lede             # from a clone: Claude Code, every project
```

For Claude.ai and Claude Desktop, upload [`lede-skill.zip`](https://github.com/lede-lang/lede/releases/latest/download/lede-skill.zip) under Customize →
Skills (+ → Upload a skill). Skills need code execution ("Create and edit files") turned on in Settings. Each
GitHub release carries the zip of its own skill, so a pinned version is `releases/download/v<version>/lede-skill.zip`.

The skill tells the agent to run `lede`, so install the CLI too (next section); if it is missing, the agent asks before
installing it.

### Other agent hosts

[`integrations/`](integrations/README.md) holds the same skill as an `AGENTS.md` snippet (Codex and others), a Cursor rule, a
Copilot instructions file, a Gemini CLI extension and a plain system prompt, each generated from `skill/lede/SKILL.md`. Its README
says how to install each and which have been checked; most of those routes have not been run in their host yet.

An MCP client can check and compile pages through [`packages/mcp`](packages/mcp/README.md), a stdio server that is not yet
published to npm (run it from a checkout). For editors, [`editors/`](editors/README.md) has a TextMate grammar and a VS Code
folder: highlighting only, and unpublished. In GitHub Actions, `uses: lede-lang/lede/action@<ref>` builds `.lede` files to
HTML; see [`action/README.md`](action/README.md).

## Install the CLI and libraries

Needs Node 22.12+. The skill in this repository teaches syntax that needs `@lede-lang/cli` 0.2.16 or later (`lede --version`); an
older compiler rejects some of the newer lines and reads others as text without an error.

```sh
npm install -g @lede-lang/cli      # the lede command
npm install @lede-lang/html        # compile(src) -> { html, doc } from your own code; brings @lede-lang/core, the parser
```

```js
import { compile } from '@lede-lang/html';
const { html, doc } = await compile('# Hello\n\nkpi Uptime | 99.97% | +0.02 pts | good');
```

To show a page while a model is still writing it, [`@lede-lang/stream`](packages/stream/README.md) is a browser viewer: hand
`LedeStreamView` the chunks and the page grows inside a sandboxed frame. It is not on npm yet; use it from a checkout. Every page `lede build` writes is script-free;
`@lede-lang/stream` is a viewer that carries script and shows those pages as they are written.

The four packages share one version (the private `packages/mcp` carries it too). To run from a checkout instead: after `pnpm install` (below),
`alias lede="node $PWD/packages/cli/src/cli.ts"`.

## Use

A checkout needs Node 22.18+ (it runs the TypeScript sources directly) and pnpm.

```sh
pnpm install
node packages/cli/src/cli.ts build examples/kitchen-sink.lede -o out/ks.html
node packages/cli/src/cli.ts check page.lede        # file:line:col diagnostics, exit 1 on errors
node packages/cli/src/cli.ts check page.lede --fix  # repair mechanical slips in place (guesses are labelled)
node packages/cli/src/cli.ts watch page.lede        # rebuilds page.html on save
pnpm test                                           # unit, streaming and conformance tests
pnpm typecheck
pnpm test:pack                                      # pack the published packages, install them with npm, run them
```

Regenerate conformance expectations after an intentional parser change with
`UPDATE=1 node --test conformance/run.test.ts`, then review the JSON diff. To write Lede in another language, see
[docs/implementing.md](docs/implementing.md): `node conformance/runner.ts --cmd "<your command>"` runs the suite against it.

## Benchmark

```sh
node bench/src/run.ts            # render + measure every output in bench/gen (Chromium via playwright-core)
node bench/src/run.ts --edits    # measure the edit round in bench/edits
node bench/src/pairs.ts          # build blind pairwise images for the judge
node bench/src/aggregate.ts      # results/summary.json
```

To rerun the writer round with your own API key and a spend cap, `pnpm bench` is the kit; [bench/REPLICATE.md](bench/REPLICATE.md)
says how (without a key it prints an estimate and stops). `node demos/exfil/run.ts` reruns the exfiltration demo, with no model
and no network ([demos/exfil/README.md](demos/exfil/README.md)).

Results land in `bench/results/`; `DECISIONS.md` records the method and the numbers of each round (D12 to D18, D27 to D38), and D50 restates the
cost, time and context figures with each writer's own tokenizer.

## Compared with HTML and Markdown

| | Lede | HTML written by the model | Markdown |
|---|---|---|---|
| Mean output tokens per page, Opus 5.5 | 713 | 5,068 | not measured |
| Charts and diagrams | a line per chart, a few per diagram | hand-written SVG or a script | none built in; Mermaid where the host draws it |
| Layout, dark theme, phone view | the compiler's | the model's, new each time | the viewer's |
| Script in the page | none by default | whatever the model writes | depends on the viewer |
| Exact control of the design | no | yes | no |

The token ratio depends on the writer: 7.1 times fewer for Opus 5.5, 7.2 for Sonnet 5.5 and 4.6 for Haiku 5.5 (D50). HTML from a larger
model usually still looks better: a blind judge rated Lede at least as good in 60.0% of pairs for Haiku, 21.7% for Opus and 10.0% for
Sonnet (D37).

## When not to use Lede

Lede suits a model writing a page for people. For brand-exact design, interactive apps, fixed-structure reports, content that must render on
GitHub, and the safety limits (a link still needs a click, and four flags change the policy), and for what a service that renders other people's
pages should do, see [docs/when-not-to-use.md](docs/when-not-to-use.md).

## Contributing and support

- Questions and ideas: [Discussions](https://github.com/lede-lang/lede/discussions).
- Bugs, and pages you could not write: [issues](https://github.com/lede-lang/lede/issues/new/choose).
- If Lede saves you time, you can [sponsor the work on GitHub](https://github.com/sponsors/AndrewChemis).

Read [CONTRIBUTING.md](CONTRIBUTING.md) first; it covers the tests, the documents that must stay in step and the commit format.
Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report a vulnerability through [SECURITY.md](SECURITY.md).
Releases are tagged and described in [CHANGELOG.md](CHANGELOG.md), which is written from the commit messages (D54).

## Acknowledgements

Lede's diagram styling was inspired by [diagram-design](https://github.com/cathrynlavery/diagram-design) by Cathryn Lavery (MIT):
hairline borders, one accent on the focal nodes, small mono tags and no shadows (edge and group labels are set in the page's sans, as
written, D79, D80). Lede shares no code with it; its diagrams are laid
out by elkjs and drawn by Lede's own renderer (D8).

## Licence

The code is Apache-2.0 ([LICENSE](LICENSE)). The full specification (`spec/lede-0.1.md`) is CC BY 4.0, and the model reference
(`spec/model-spec.md`) and the skill (`skill/lede/`) are CC0; see [spec/LICENSE](spec/LICENSE) and
[skill/lede/LICENSE](skill/lede/LICENSE).
