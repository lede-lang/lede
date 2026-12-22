# When `lede check` says something

Every message has a code in square brackets. An **error** stops `lede build` (unless you pass `--force`); a **warning** means the
page builds, and part of it is not what you wrote. `lede check --fix page.lede` repairs the ones marked **fix** and prints each repair. The rules behind each
code are in the [specification](../spec/lede-0.1.md).

## Nothing works

| What you see | What to do |
|---|---|
| `lede: Node 22.12 or later is needed` | Install a newer [Node](https://nodejs.org), then run the command again. |
| `ok`, but part of the page is plain text | The compiler is older than the syntax. Compare `lede --version` with the version the skill names, then `npm install -g @lede-lang/cli@latest`. |
| A line shows on the page as typed, marks and all | The line did not match its form. Look the form up in the specification; a keyword's line must start with the keyword. |
| A sentence is reported as a broken keyword line | Start the line with `\` to make it text: `\table stakes are high`. |
| A picture shows only its description | A remote picture needs `--allow-remote`. A local one must be in the document's folder or below it. |
| A picture or data file is "outside the document's directory" | Move it beside the document. Files elsewhere are never read ([why](../SECURITY.md)). |
| A build stops with a stack trace, or runs for minutes | That is a bug. Open an issue with the `.lede` source. |

## The file

| Code | Meaning, and what to do |
|---|---|
| `encoding` | The file is not UTF-8 text. Save it as UTF-8 in your editor. |
| `source-size` | The document is longer than 5 MB and is read up to there. Move data to a CSV file, or split the page into tabs. |
| `unknown-keyword`, `missing-data` | A keyword line without what it needs. Complete it, or start it with `\` if it is a sentence. |
| `unclosed-fence` | A code block has no closing ```` ``` ````, so the rest of the page is code. Close it. |
| `raw-format` | Only `=html` may follow the backticks after an `=`. |
| `late-meta` | The streaming viewer read an `@` line after the first block. Write the `@` lines first. |

## `@` lines

| Code | Meaning, and what to do |
|---|---|
| `unknown-meta` | No such key, so the line does nothing. The message lists the known ones. |
| `meta-value` | The key does not take that value, so the default is used. The message lists the words it takes. |
| `accent-value`, `accent-contrast` | The colour is not a hex colour, or text in it could not be read on the page. Pick a darker one for a light page, a lighter one for a dark page. |
| `status-value` | Write `@status Word=tone` with one of the five tones. |
| `meta-field` | Write `@meta Key | value`. |
| `meta-url` | `@image` and `@canonical` take a whole `https://` address. |

## Text, notes, lists and steps

| Code | Meaning, and what to do |
|---|---|
| `empty-heading` | A heading with no text. Add some or delete the line. |
| `heading-depth` | Headings stop at `###`. **fix** |
| `heading-skip` | A heading is more than one level below the one above it. Use the next level down. |
| `markdown-table` | A Markdown table is drawn as text. Write `table = A | B`, then one `: a | b` line per row. |
| `list-sub-orphan` | A `-- ` line needs a `- ` line directly above it. |
| `note-kind` | `Warning:` inside a note does not colour it. Start the line with `!!` for a warning, `!!!` for a critical one. |
| `step-syntax` | A step needs a title: `step Title | due | note`. |

## Data and tables

| Code | Meaning, and what to do |
|---|---|
| `data-syntax`, `data-empty`, `data-dup-column` | The data line has no name, no header row, or the same column twice. |
| `data-row-width` | A row has more or fewer cells than the header. A cell that holds `,` or `;` needs double quotes. **fix** |
| `csv-quote`, `csv-thousands` | A stray quote, or `1,200` read as one number. Put the cell in double quotes. **fix** for thousands |
| `data-file` | The file cannot be read. It must be in the document's folder or below it, UTF-8 and at most 5 MB. |
| `data-redefined` | The same name is defined twice. Rename one, or use `data NAME += ...` to add rows. |
| `unknown-data`, `unknown-column` | No data set or column has that name. The message lists the ones there are. **fix** for a column it can recognise |
| `name-clash` | Two things on the page share a name. Rename one. **fix** for a diagram |
| `table-option` | The table does not take that option, or its value is wrong. Quote a value that has spaces. |
| `table-row` | `: a | b` is a row only directly under a `table = A | B` line or another row. Remove the blank line between them. |
| `non-numeric` | A numeric column has words in it, and those cells are left out. |

## Charts and tiles

| Code | Meaning, and what to do |
|---|---|
| `chart-kind` | Name the kind first: `line`, `area`, `bar`, `hbar`, `donut` or `range`. |
| `chart-option` | The chart does not take that option or value. The message lists the options. |
| `chart-no-series` | No column has numbers in it. Name one with `y=`. |
| `chart-donut` | A slice is negative or not a number, or there are more than eight and the rest are drawn as Other. |
| `chart-mark`, `bands-limit` | A `mark=` must start with a value on the axis; `bands=` takes four at most. |
| `chart-range-kind` | Every start and end must be a number, or every one a date like `2026-03-01`. |
| `kpi-syntax`, `kpi-ref`, `kpi-spark`, `kpi-bar` | Write `kpi Label | value | change`. A `bar` needs a value from 0 to 100. **fix** for `kpi-bar` |

## Diagrams

| Code | Meaning, and what to do |
|---|---|
| `diagram-name`, `diagram-redeclared`, `undeclared-diagram` | Declare the diagram once, before its lines: `diagram net`, then `net: a -> b`. |
| `diagram-syntax`, `diagram-empty`, `diagram-empty-line` | A line of the diagram is not a node, an arrow, a group or a note. An arrow's label goes after a colon: `net: a -> b : calls`. |
| `diagram-size` | More boxes or arrows than can be laid out so that anyone could read them. Split it: one diagram for the whole, one for each part. |
| `diagram-option` | The diagram, node or group does not take that option. |
| `diagram-group`, `diagram-group-cycle` | A box is in two groups, or a group contains itself. |
| `diagram-note`, `legend-kind` | Notes are for sequence diagrams, legends for flow diagrams. |
| `diagram-block-nested`, `diagram-block-stray`, `diagram-block-syntax`, `diagram-block-unclosed` | In a sequence, each `alt` or `opt` needs a condition and an `end`, and holds no other. |
| `edge-tone` | The word after the last `|` of an arrow is not one of the five tones. |
| `diagram-icon` | The icon folder or pack has no picture of that kind. |

## Pictures, grids and cards

| Code | Meaning, and what to do |
|---|---|
| `image-syntax`, `image-alt`, `image-src` | Write `image path "what it shows"`. The description is required. |
| `image-inline` | The picture is too large, missing or of a kind that cannot be put in the page, so its path is left. Shrink it or raise `--image-max`. |
| `artifact-image` | An Artifact host does not serve local files. Build without `--link-images`, so the picture goes in the page. |
| `grid-columns`, `grid-count`, `grid-option`, `grid-unfilled` | Write `grid 2`, then as many blocks as it holds. A heading ends a grid. **fix** for a grid of sections |
| `cards-empty`, `cards-content` | `cards` needs `### Title` sections after it. A diagram cannot be inside one. |

## Questions, editors and decisions

| Code | Meaning, and what to do |
|---|---|
| `question-syntax`, `question-name`, `question-option`, `ask-lines` | Write `ask name | Question`. |
| `question-dup` | Two questions share a name. Every name on a page is used once. |
| `choose-options`, `choose-dup-option` | `choose` needs at least two different options after its question. |
| `export-format`, `export-dup`, `export-missing`, `export-orphan` | A page that asks needs one `export json`, `export markdown` or `export prompt`, and a page that does not needs none. |
| `param-range`, `toggle-needs` | The number's range or step does not add up, or a toggle needs one that is not on the page. |
| `bucket-names`, `bucket-unknown`, `bucket-item`, `bucket-dup-item`, `bucket-empty` | Declare the buckets once, then one `NAME: item | bucket` line per item. |
| `template-fence`, `template-slot`, `template-empty` | A template needs a code block on the next line, with `{name}` slots that name a question. |
| `preset-key`, `preset-value` | A preset sets a question declared above it, to a value the question takes. |
| `decision-syntax`, `decision-ref`, `decision-status`, `decision-option` | Declare the decision before its lines, and use a status the message lists. |

## Tabs

| Code | Meaning, and what to do |
|---|---|
| `tab-path`, `tab-nested` | A tab names a `.lede` file in the same folder or below it, and that file has no tabs of its own. |
| `tab-count`, `tab-duplicate`, `tab-trailing` | At most 12 tabs, each file once, and nothing after them but tabs and `@` lines. |
| `tab-stale` | The part changed after it was reviewed. Read it again, then update the `#` mark. |
| `tab-part-meta` | An `@` line about the whole page belongs in the page that lists the tabs. |
| `tab-field-clash` | Two parts use one question name. Rename one. |

## `--theme` and `--external`

| Code | Meaning, and what to do |
|---|---|
| `theme-value`, `theme-key` | The colour file has a value that is not a hex colour, or a name that is not a token. |
| `theme-adjusted`, `theme-surface` | A colour could not be read on its background. It was moved until it could be, or no change would do. |
| `theme-override` | The colour file wins over the page's `@accent` and `@palette`. |
| `external` | The page holds an address, a name or a key that would leave with it. `check --external --fix` replaces them; `--allow=HOST` keeps one. |
