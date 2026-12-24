# Lede 0.1

Status: **locked for Phase 0** (2026-10-16), with the post-benchmark changes in Appendices B and C, the spike additions in Appendix D, the question words in §4.18 and Appendix G, and the editor words in §4.19 and Appendix G.2. This is the reference specification. The
model-facing summary is [`model-spec.md`](model-spec.md); where they differ, this file wins.
The reference implementation is `packages/core` (parser) and `packages/render-html`
(renderer), and the conformance suite in `conformance/` is normative for parsing.

## 1. Design rules

1. **One line is one block.** A block's kind is decided by the start of its line alone.
   Nothing nests and nothing needs closing, except fenced code (§4.9), which is the single
   multi-line construct.
2. **Indentation never matters.** Leading and trailing whitespace is stripped before a line
   is classified. (Inside a fence, indentation is preserved, minus the fence's common indent.)
3. **Declare before use.** A chart, table or kpi may reference only data declared on an earlier
   line; a diagram line may reference only a diagram declared on an earlier line. This is what
   makes Lede streamable: every line can be rendered as soon as it is complete.
4. **The writer states intent; the compiler owns presentation.** There is no syntax for color,
   size, font, spacing or responsive behavior.
5. **Fail loudly.** A line that starts with a keyword but does not parse is an error, never
   silently reinterpreted as prose. A leading `\` is the explicit way to write prose that starts
   like a keyword (§4.2).

## 2. Lexical structure

- Source is UTF-8 text. Lines end at `\n`; a trailing `\r` is removed.
- A **line** after stripping is *blank* if empty.
- **Identifier** (`ID`): `[A-Za-z_][A-Za-z0-9_-]*` for data and diagram names;
  diagram node ids also allow `.` and a leading digit: `[A-Za-z0-9_][A-Za-z0-9_.-]*`.
- **Quoted string**: `"…"`. Inside it, `""` and `\"` are a literal `"`. No other escapes.
- **Option**: `key=value` (no spaces around `=`) or `key="quoted value"`; a **flag** is a bare
  word the block defines (e.g. `stack`). For column-valued options (`x`, `y`, `focus`, `cols`,
  `sort`) an unquoted value extends over following bare words until the next option, flag or
  quoted string, so column names may contain spaces (§4.13).
- **Inline CSV** (data rows): rows separated by `;`, fields by `,`; whitespace around fields is
  trimmed. A field that starts with `"` is quoted and may contain `,` `;` and `""`.
- **Pipe fields** (D80; the rows of §4.11 `NAME: a | b` and §4.14 `: a | b`, and a pipe table header): the text is split at every
  `|` that has whitespace, or the start or the end of the text, on each side, and each field is trimmed. A `|` that touches other
  text (`a|b`, `a ||b`) is part of its field, and two separators with only blanks between them hold an empty field (`a | | c`).
  A `|` inside a `` `code span` `` is text too. Nothing else is special: `,`, `;` and `"` are ordinary characters and `""` is not an escape, so no cell needs quoting.

## 3. Grammar (EBNF)

Lines are classified in the order below; the first rule that matches wins. `REST` is the rest of
the line after the matched prefix.

```ebnf
document     = { line , NL } ;
line         = table-row | blank | fence-open | escaped | meta | heading | task-item | bullet | ordered
             | note | quote | rule | html-line | tab-line | keyword-line | bucket-item | decision-line | diagram-line | data-row | text ;

blank        = "" ;
escaped      = "\" , REST ;                         (* REST is paragraph text *)
fence-open   = "```" , { "`" } , ( "=" , [ lang ] | [ lang , [ WS , "lines" ] ] ) ;   (* see 4.9; collects until a closing fence *)
meta         = "@" , key , [ WS , REST ] ;
heading      = ( "#" | "##" | "###" ) , [ WS , REST ] ;   (* 4–6 #s: warning, rendered as ### *)
task-item    = "-" , WS , "[" , ( " " | "x" | "X" ) , "]" , WS , REST ;
bullet       = "-" , WS , REST ;
ordered      = digit , { digit } , ( "." | ")" ) , WS , REST ;
note         = ( "!" | "!!" | "!!!" ) , WS , REST ;
note-kind    = "!" , WS , kind-word , ":" , [ WS ] , TEXT ;     (* 4.7; REST of a one-"!" note starts with a kind word, a colon and text *)
kind-word    = "Tip" | "Recommendation" | "Recommended" | "Decision" | "Success" | "Done" | "Info" | "Question" | "Example" ;   (* any case *)
quote        = ">" , [ " " ] , REST ;
rule         = "---" , { "-" } ;
html-line    = "html:" , REST ;
tab-line     = "tab" , [ WS , LABEL ] , WS , "<" , [ WS ] , PATH , [ WS , "#" , HEX ] , [ WS ] ;   (* 4.21; PATH ends in .lede, no space; HEX 12-64 digits *)
keyword-line = data | chart | table | kpi | diagram | image | grid | ask | choose | confirm | export
             | param | toggle | bucket | template | preset | decision ;
bucket-item  = NAME , ":" , WS , REST , [ WS ] , "|" , [ WS ] , TEXT ;   (* only if NAME is a declared bucket set; REST runs to the last | *)
decision-line = decision-name , ":" , WS , decision-stmt ;   (* only if decision-name was declared; see 4.20 *)
diagram-line = diagram-name , ":" , WS , diagram-stmt ;   (* only if diagram-name was declared *)
data-row     = NAME , ":" , [ WS ] , pipe-fields ;       (* only if NAME is a declared data set (and no bucket set or diagram has the line first) and pipe-fields has a separator; 4.11 *)
table-row    = ":" , [ WS , pipe-fields ] ;              (* only while an inline table with no rows of its own is open; tried before every other rule; 4.14 *)
text         = REST ;                                (* paragraph line *)

data         = "data" , WS , ID , WS? , ( "=" csv | "+=" csv-rows | "<" path ) ;
csv          = header-row , { ";" , row } ;
csv-rows     = row , { ";" , row } ;
row          = field , { "," , field } ;
field        = quoted-string | { any-char - ( "," | ";" ) } ;

chart        = "chart" , WS , chart-kind , WS , ID , { WS , ( option | "stack" | "labels" ) } ;
chart-kind   = "line" | "area" | "bar" | "hbar" | "donut" ;
table        = "table" , WS , ( ID , { WS , option } | { option , WS } , "=" , WS , ( csv | pipe-header ) ) ;
pipe-header  = pipe-fields ;                              (* chosen over csv when a separator sits outside double quotes; the table then has no rows on its line *)
pipe-fields  = pipe-field , { WS , "|" , WS , pipe-field } ;   (* a "|" with whitespace or an end of the text on each side separates; see §2 *)
pipe-field   = { any-char } ;
kpi          = "kpi" , WS , label , "|" , value , [ "|" , delta , [ "|" , tone-or-note ] ] ;
value        = text-field | "=" , ID , "." , column ;
image        = "image" , WS , src , WS , quoted-string , { WS , option } ;
grid         = "grid" , WS , digit , [ WS , "count=" , integer ] ;
diagram      = "diagram" , WS , ID , [ WS , ( "flow" | "sequence" ) ] , { WS , option } ;
ask          = "ask" , WS , NAME , { WS , "lines=" , integer } , [ WS ] , "|" , [ WS ] , REST ;        (* 4.18 *)
choose       = "choose" , WS , NAME , [ WS ] , "|" , options , [ "|" , [ WS ] , REST ] ;
confirm      = "confirm" , WS , NAME , [ WS ] , "|" , [ WS ] , REST ;
export       = "export" , [ WS , WORD ] ;                 (* json | markdown | prompt; a longer line is text *)
param        = "param" , WS , NAME , [ WS , "unit=" , TEXT ] , [ WS ] , "|" , [ WS ] , REST , [ WS ] , "|" , [ WS ] , NUM , WS , NUM , WS , NUM , WS , NUM ;
toggle       = "toggle" , WS , NAME , [ WS , ( "on" | "off" ) ] , [ WS , "needs=" , NAME , { "," , NAME } ] , [ WS ] , "|" , [ WS ] , REST ;
bucket       = "bucket" , WS , NAME , [ WS ] , "|" , options , [ "|" , [ WS ] , REST ] ;
template     = "template" , WS , NAME , [ WS ] , "|" , [ WS ] , REST ;      (* then a fence; "{" NAME "}" in its text is a slot *)
preset       = "preset" , WS , NAME , [ WS ] , "|" , [ WS ] , REST , [ WS ] , "|" , assign , { ";" , assign } ;
assign       = [ WS ] , NAME , [ WS ] , "=" , [ WS ] , TEXT ;             (* NUM: a decimal number; the four are DEFAULT MIN MAX STEP *)
decision     = "decision" , WS , NAME , WS , quoted-string , { WS , ( "status=" , STATUS | "by=" , ( TEXT | quoted-string ) ) } ;   (* 4.20 *)
STATUS       = "open" | "settled" | "deferred" ;                           (* any case; another word is W decision-status *)
options      = field , { ( "," | ";" ) , field } ;       (* data-cell fields: "," ";" "|" need double quotes *)
NAME         = letter , { letter | digit | "_" | "-" } ;

decision-stmt = option-stmt | question-stmt | role-stmt ;
option-stmt  = "option" , WS , OPT-ID , WS , quoted-string , [ WS , "|" , cell , [ "|" , cell ] ] ;   (* why, then verdict; a cell with "|" is quoted *)
question-stmt = "question" , WS , quoted-string , [ WS , "|" , [ WS ] , REST ] ;   (* the answer, which may start "answer:" or "answered:" *)
role-stmt    = "role" , WS , WORD , [ WS , WORD ] , WS , quoted-string ;
OPT-ID       = ( letter | digit ) , { letter | digit | "_" | "-" } ;
verdict      = "chosen" | "picked" | "selected" | "rejected" ;                (* the verdict cell; any case *)

diagram-stmt = group-stmt | note-stmt | edge-stmt | node-stmt ;
group-stmt   = "group" , [ WS , NODE-ID ] , WS , quoted-string , WS , group-item , { ( "," | WS ) , group-item } ;
group-item   = member | "kind=" , KIND ;   (* at least one member; KIND is a node kind's word, [a-z][\w-]* *)
note-stmt    = "note" , WS , NODE-ID , { "," , NODE-ID } , ":" , REST ;
edge-stmt    = targets , { arrow , targets } , [ ":" , REST ] , [ WS , "|" , WS , tone ] ;   (* recognised by containing an arrow; 4.17 *)
tone         = "good" | "bad" | "warn" | "info" | "neutral" ;
targets      = NODE-ID , { "," , NODE-ID } ;
arrow        = "->" | "-->" | "<->" ;
node-stmt    = NODE-ID , { WS , ( quoted-string | kind | "focus" | "*" | option ) } ;
```

Keywords are case-sensitive and lowercase. `Table 3 shows…` is prose; `table of contents` is an
error (no data named `of`) and must be written `\table of contents`. The five editor words `param`, `toggle`, `bucket`, `template`
and `preset` are keyword lines only in the shape §4.19 gives (a name, and a `|` after it); `toggle the flag on Monday` is prose. `decision`
is a keyword line only in the shape §4.20 gives (a name, then a quoted question or `status=` or `by=`); `decision was made on Monday` is prose.
`tab` is a keyword line only in the shape §4.21 gives (a `<` and a path ending in `.lede`); `tab the Costs sheet over` is prose.

## 4. Blocks

Each block below lists its syntax, its options, what it renders to, and its errors (E) and
warnings (W). Diagnostic codes are stable identifiers; messages are not normative.

### 4.1 Paragraph
Any line no other rule claims. Consecutive text lines join with a single space into one
paragraph; a blank line or any other block ends it. Inline markup (§5) applies.

A Markdown table is a paragraph too, pipes included. Its rule line (`|---|---|`) is W `markdown-table`, which names the `table` form (§4.14, D94).

### 4.2 Escape
`\` at the start of a line removes itself and forces the rest to be paragraph text, so
`\# not a heading`, `\- not a list`, `\table stakes` are prose.

### 4.3 Meta
`@key value`. Known keys: `title` (document title; if no `#` heading repeats it, it is rendered
as the page heading and `#` headings shift down one level), `subtitle`, `description`, `author`,
`date`, `accent` (a `#hex` color), `theme` (`light` | `dark` forces one), `lang`, `width`
(`wide` | `narrow`), `fonts`, `palette`, `toc`, `status`, `meta`, `image` and `canonical` (each below). W `unknown-meta` for other keys
(still stored).

`theme`, `width`, `fonts`, `palette` and `toc` take one of a fixed list of words, read in any case (`Wide` is `wide`) and stored in lower
case (D94). `lang` takes a language tag (BCP 47: `en`, `pt-BR`, `zh-Hant`). Any other value is W `meta-value` with `detail {key, value,
allowed}` (`value` as written; `lang` has no `allowed`), and the page is drawn as if the line were absent. The empty value is no value and has
no warning.

`fonts` picks the faces of the page, each a stack of fonts the reader's system has (D74): `editorial` (the default), `clean`, `book`, `modern`,
`humanist` or `slab`. `palette` picks its colours: `paper` (the default), `slate`, `sand`, `forest` or `plum`, each with a light and a dark set.
Nothing is fetched for either. `toc` is the contents bar (§7): `off` leaves it out and `on` asks for it from two sections.

A `lang` written from right to left (Arabic, Hebrew, Persian, Urdu and the others in those scripts, or a tag that names such a script) lays the
page out from the right (§7).

`width` overrides the layout class a page is given from its blocks (§7, D80): `wide` sets the page as a dashboard, with the 64rem
column, on any page; `narrow` keeps the 46rem column on a page that would be a dashboard. With any other value the layout comes from the
blocks.

`status` gives the page its own status words (D80): `@status Shipped=good, Parked=neutral, Needs review=warn`, each entry a word, an
`=` and one of five tones, `good`, `warn`, `bad`, `info` or `neutral` (`neutral` is a grey chip). The line is repeatable; later lines add.
A page's words are matched like the built-in lexicon (§4.14: case-insensitive, runs of spaces collapsed, a closing `.` or `!` ignored)
and take precedence over it, so `@status Blocked=info` re-tones a built-in word. They apply wherever a status word does: table cells,
a timeline's events, a `kpi` change or note and a `step` due. The tone is the chip's colour; the word stays the text, so meaning
never depends on colour. An entry with no word, or whose tone is none of the five (or missing), is W `status-value` with
`detail {word, tone, allowed}` (`tone` as written, `''` when there is no `=`) and is left out. The value is kept in `meta.status` as
the valid entries, `Word=tone, Word=tone`, in order.

`meta` records facts about the page (D80): `@meta Owner | Ana Ruiz`, `@meta Status | Needs review`, `@meta Reviewed | 2026-11-10`. The
key is the text before the first `|` and the value the text after it (a value may hold more `|`). The line is repeatable, and the facts
keep their order. Each draws a row of a definition list under the masthead's title and byline: the key as the term, the value as inline
text, a chip when the value is a status word (§4.14, the page's `@status` words included) and a `<time>` when it is an ISO date
(`2026-11-10`), as the byline's date is. Each is also written as `<meta name="lede:NAME" content="value">` in a full page's head (§7),
with NAME the key lower-cased and each run of characters outside `a-z` and `0-9` made one `-` (`Last reviewed` is `last-reviewed`); a key
that leaves no NAME gets no tag. `@author` and `@date` keep their own places. A `@meta` line with no `|`, no key before it or no value
after it is E `meta-field` and draws nothing. The valid facts are kept in `meta.meta`, one `Key | value` per line, in order.

`image` and `canonical` must be absolute `https:` URLs: a scraper that reads a share card, or a search engine, has no base to resolve a
relative one against. `image` is the share card's picture and `canonical` the page's own URL. Anything else, a relative path or
`//host/x` (`relative`), a `data:` URL (`data`), another scheme such as `http:` or `javascript:` (`scheme`), or text that does not parse as
a URL (`invalid`), is W `meta-url` with `detail {key, value, kind}` (`value` as written) and the tag is not written. A URL that parses is
written in its normalised form, so `https://x.example/a/../b.png` is `https://x.example/b.png`. Neither makes the browser fetch anything.

`accent` must be a CSS hex color (`#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`); any other value is W
`accent-value` and the house accent is used. The accent colors link and label text, so it needs WCAG AA
text contrast, 4.5:1, against the page background, card surface and note tint of the page's `palette` in that theme; below that it is W
`accent-contrast` on the `@accent` line (a translucent accent is composited first), and the house accent is used,
as for `accent-value`: a page's text contrast does not depend on the writer's color. The theme checked is
the one the accent lands on: with no `theme` the accent applies to the light theme and dark mode keeps the
house accent, so only light is checked; with `theme dark` the dark theme is. The check runs once the whole
document is read, so `@theme` may come after `@accent`. The compiler never darkens or lightens a color: it uses yours whole
or not at all. An operator's brand tokens (`lede build --theme`, §9) replace the palette, and then the page's `@accent` and `@palette` are
ignored: W `theme-override` `{key}` with `key` `accent` or `palette`, on each such line, and none of the checks above run on the accent.

### 4.4 Headings
`#`, `##`, `###`. Deeper levels: W `heading-depth`, rendered as `###`. Empty text: E
`empty-heading`. A heading closes an open grid (§4.16). A heading more than one level deeper than the heading before it is W
`heading-skip` with `detail {from, to}` (levels as written); the compiler does not change it.

Every heading has an `id` made from its text, so a link can name it: `[the numbers](#results)` (D94). The id is the text without its
markup, in lower case and Unicode NFC, with everything but letters, marks, digits, `_` and `-` dropped, runs of white space as one `-`, and at
most 60 characters; `section` when nothing is left. Letters of every script are kept, so `## 概要` is `#概要`. A second heading with the same
id gets `-2`, a third `-3`. An id of the kind the compiler uses itself (`contents-end`, `lede-shell`, `dc1`, `c1-t`, `d3-a-bad`) gets `section-` before it:
`## D3 results` is `#section-d3-results`.

### 4.5 Lists
`- item`, `1. item` (or `1)`), `- [ ] task`, `- [x] done`. Consecutive items of the same kind
form one list; the first number is the start. A text line after a list starts a paragraph (no
lazy continuation).

### 4.6 Quote
`> text`; consecutive quote lines join. If a quote has more than one line and its last line
starts with `—`, `–` or `--`, that line is the attribution.

### 4.7 Notes
`! text` is a note, `!! text` a warning, `!!! text` a critical callout. Each line is its own
callout. `!text` with no space is prose.

A `!` note whose first word, followed by `:` and then text, is a kind word takes that kind (D80): `! Recommendation: Use SQS.`
The kind words are `Tip`, `Recommendation` (or `Recommended`), `Decision`, `Success` (or `Done`), `Info`, `Question` and `Example`,
matched in any case. The kind word is the callout's label in place of "Note", written as the writer wrote it with a capital letter,
and it sets the tone: recommendation, recommended, decision, success and done are green (`good`); tip, info, question and example
are blue (`info`). A bold phrase after the colon is still the callout's title. AST: `{ type: 'note', tone: 'note', kind, text,
line }`, `kind` being the word as written with a capital and `text` what follows the colon; a note without a kind has no `kind`.
`!!` and `!!!` keep their meaning and are not changed by a kind word: severity is never softened by a word, so `!! Tip: x` is a
warning whose text is `Tip: x`. `! Warning: text` is no kind: it stays a plain note, with W `note-kind` and `detail {word, use}`
(`word` as written, `use` is `!!`) pointing at the severity form. A kind word with no text after it (`! Tip:`) is a plain note.

### 4.8 Rule
`---` (three or more hyphens, nothing else).

### 4.9 Fences
A line of three or more backticks opens a fence; an optional info string follows. The fence
collects raw lines until a line consisting of at least as many backticks. Common leading
indentation of the body is removed.
- ```` ```lang ```` → code block.
- ```` ```=html ```` → raw HTML block (§4.10). Any other `=format`: E `raw-format`.
- End of document inside a fence: W `unclosed-fence`; the fence closes there.
- ```` ```lang lines ```` → a code block whose lines are numbered: the word `lines` after a language and white space (D84). The block
  is `{type:"code", lang, text, lines:true, line}`; without the word there is no `lines` key. The word needs a language before it
  (```` ``` lines ```` is, as before, a fence whose language is `lines`; use ```` ```text lines ```` to number plain text), it is not
  taken after `=html` (that line is paragraph text), and it does nothing on the fence of a `template` (§4.19), whose text the
  shell fills.

**Highlighting (D84).** A code block whose language is one of `ts`, `js`, `tsx`, `jsx`, `json`, `yaml`, `toml`, `sh`, `bash`, `py`,
`go`, `rs`, `java`, `kt`, `swift`, `c`, `cpp`, `cs`, `rb`, `sql`, `html`, `css`, `diff` or `lede`, written exactly so (lower case, no
other spelling: `python` and `TS` are not in the list), is cut into tokens when the page is built. Any other language, or none, is
drawn as plain text, as before. The cut is a scanner's, not a grammar's: comments, strings, numbers, keywords, calls, capitalised names
and, by language, keys, tags and attributes; a string ends at the end of its line unless the language has a form that spans lines.
`diff` is read by line (file and hunk headers, added, removed and context lines; before the first hunk `---` and `+++` are file
headers, inside one they are a removed and an added line), and `lede` as the parser classifies lines (§3): meta keys, headings,
keyword lines with their options, `NAME:` lines of a name declared above in the fence, list, note and quote marks, and the inline
markup of §5; a fence inside it is left as text. A `template`'s fence is never highlighted. The reading is approximate by design and
never changes the text: the text of the block is the fence's text, character for character, in every case (§7).

### 4.10 HTML
`html: <markup>` on one line, or a ```` ```=html ```` fence for several. HTML is **sanitized** by
default to an allowlist of structural and text elements (no `script`, `style`, `iframe`, event
attributes or `javascript:` URLs; `data:` only as an `img` source, and only `data:image/`).
Renderers MUST offer an explicit unsafe mode and MUST NOT enable it by default.

### 4.11 Data
```
data NAME = header,header; v,v; v,v
data NAME += v,v; v,v
data NAME < path/to/file.csv
NAME: v | v | v
```
Declares a named table of strings. Types are decided at use (a chart reads cells as numbers).

`NAME: v | v | v` (D80) appends one row to the data set NAME, as `data NAME += v,v,v` does, but its fields are pipe fields (§2): a
`,` or `;` in a field is text and nothing needs quotes, so `costs: Storage, S3 | 6,100 | archive tier; cold` is three fields.
The line is a row only when NAME is a data set declared on an earlier line and the text after the colon holds at least one
separator; any other `NAME:` line is prose, so `note: see below`, `costs: Compute` (one field, which has no separator) and
`costs: a|b` stay text, and a data name written before its `data` line is not yet a name. A bucket set or a diagram with the same
name has the line first (a diagram and a data set sharing a name is E `name-clash` already). The first character of NAME is a letter.
A row with the wrong number of fields is E `data-row-width` with the same `detail`, its message naming the pipe form; the row is
padded or truncated as above. A thousands comma is never merged in a pipe row (no W `csv-thousands`), and `--fix` repairs nothing in
one (§9). The header stays `data NAME = h,h,h`; a pipe header for `data` is not part of D80.
- E `data-syntax` (malformed), `data-empty` (no header), `data-dup-column`, `csv-quote`
  (unclosed quote), `unknown-data` (`+=` before `=`), `data-file` (file loading unavailable or
  failed; implementations without a file system MUST report this rather than fetch).
- E `data-row-width`: a row with the wrong number of fields (it is padded or truncated so
  rendering can continue).
- W `csv-thousands`: a row with too many fields is repaired when merging an unquoted thousands
  separator (`$1,450` read as `$1` and `450`) gives exactly the right width.
- W `csv-quote`: text follows the closing quote of a cell (`"Smith, J" (PM)`). It stays in the cell, after the quoted text;
  the same holds in an inline `table` and in the name lists of `choose` and `bucket`.
- W `data-redefined`: `=` on an existing name replaces it, for the blocks above it too. E `data-redefined`, on a `chart`,
  `table` or `=data.column` kpi above the new definition that reads a column the new one does not have (reported when the
  document ends; `detail {name, columns, redefined}`: the data name, the missing columns, the line of the new definition).
  Such a block draws nothing (a range chart draws its data table, as it does whenever it has nothing to plot).
- A file is read as CSV (RFC 4180), not as an inline body: a record ends at a line break and a field at `,`; a field in
  double quotes may hold `,`, `;` and line breaks, with `""` for a quote; `;` and `\` are ordinary characters. Fields are
  trimmed outside their quotes; blank lines and a leading byte-order mark are dropped. A quote that never closes is
  E `csv-quote`, naming the file's line.
- Data and diagram names share one namespace: E `name-clash`.
- What changed for existing input (D80): a page that parsed before parses identically unless a line begins with the name of a
  data set declared above it and holds a pipe separator (it was prose, and is now a row), a line begins with `:` directly below an
  inline table that has no rows of its own (§4.14), or an inline table's header holds a pipe separator outside double quotes
  (it was one comma-split header). Over the 866 `.lede` files tracked before the change (examples, conformance, fixtures, article
  and benchmark pages) there are none of the three (`bench/src/collide.ts`), and the old and the new parser give identical ASTs,
  data and diagnostics for all 866.
  Conformance cases 42 and 43 and error e51 are normative for the pipe forms.

Numbers in cells: an optional sign, digits, optional decimals; `,` `$` `€` `£` `%` and a
trailing unit among `ms s gb mb tb x × pt pts` are ignored. Anything else is non-numeric.

### 4.12 Chart
`chart KIND DATA [options] [flags]`, KIND ∈ `line area bar hbar donut`.

| Option | Default | Meaning |
|---|---|---|
| `x=col` | first column | categories along the x axis (the y axis for `hbar`) |
| `y=col,col` | every other column with a numeric cell | series |
| `title="…"` | none | caption |
| `unit=…` | none | `$` `€` `£` prefix the value; `%` suffixes; anything else suffixes after a space |
| `min=` `max=` | from data | axis range; `min` must be below `max`. Bars, lines and areas that run past it are cut at the edge of the plot (D95) |
| `focus=col` | none | that series takes the first color, the rest grey |
| `target="N label"` | none | dashed reference line at N (the axis range includes it, a `min=` or `max=` short of it too), labeled |
| `stack` | off | stack series (`bar`, `hbar`, `area`) |
| `labels` | auto | print values. Bars: on whenever every label fits over its bar; the flag forces it. Lines: the last point |

Bars and stacked areas always include zero. A line or area chart does too, unless its values all have one sign and span less than
a quarter of the largest; then the axis is padded around the data and marked with a break.

`chart donut` draws one ring of shares, each row of the data one slice. It reads `x=` (the slice names), one `y=` column (the
values), `title=`, `unit=`, `focus=` and `labels`; `stack`, `mark=`, `target=`, `min=`, `max=` and `hatch=` mean nothing on a ring and are
ignored with one W `chart-option` each. The ring shows the total at its centre, a legend beside it (under it on a phone) with each name,
value and share, and a data table in a `<details>` with a Share column. Shares are in tenths of a percent, rounded by largest remainder, so
the printed shares always add to 100. A zero value keeps its row in the legend and table but draws no slice. `focus=name` keeps that
slice's own color and greys the rest. The first 8 rows are named slices; the remaining rows are summed into one grey `Other` slice (W
`chart-donut`), and the table still lists every row; `focus=` on a folded row, or on one with an empty cell, is W `chart-option`. An empty cell makes no slice. A value that is not a number, or is negative, is
E `chart-donut` and no chart is drawn: the parts of a whole have no sign, so nothing is clamped or guessed. Without `y=`, a data set with no numeric column besides `x` is
E `chart-no-series`. Rows are not sorted; the writer's order is kept.
- E `chart-kind`, `missing-data`, `unknown-data`, `unknown-column`, `chart-no-series`,
  `chart-option` (non-numeric `min`/`max`), `chart-donut` (a value of a donut that is not a number or is negative).
- W `non-numeric` (cells left out), `chart-donut` (more than 8 rows on a donut; the rest are folded into `Other`), `chart-option` (unknown option, `stack` on a line chart, an option a donut does not use, or `min=` not below `max=`: each
  is then ignored; an option the kind does not take, `smooth=yes`, is named with the ones it does, D94). Words that spill out of an unquoted value (`title=Deploys per week`) are one warning that names the option
  as it was probably meant (`title="Deploys per week"`), and a `"` that is never closed is a warning too, since the rest of the
  line became its value; `table-option` and `diagram-option` report both the same way. One of `min=` and `max=` given alone is
  ignored by the renderer, with no diagnostic, when it would leave no range against the end the data sets (`max=-5` over
  positive values, `min=100` over smaller ones): the output never holds `NaN`.

### 4.13 Column references
Wherever an option names a column (`x y focus cols sort`, and kpi `=data.col`), the name
matches exactly, or else case-insensitively with runs of spaces collapsed. The canonical
(declared) spelling is stored in the AST.

### 4.14 Table
`table DATA [cols=a,b] [sort=col|-col] [limit=N] [title="…"]`, or the inline one-off form
`table [options] = header; row; row`, or its block form (D80), below. Numeric columns (every non-empty cell numeric) are
right-aligned. A cell whose whole text is a status word from the renderer's lexicon (done, on
track, ready, at risk, in progress, blocked, failed, go, no-go, …), or one the page defines with `@status` (§4.3), renders as a pill that keeps
the word as its text. The built-in words that mean "not yet" (not started, todo, tbd, skipped, paused, on hold) are the `neutral` tone. Sorting is numeric when every cell of the sort column is numeric, else lexical.
- E `unknown-data`, `unknown-column`, `table-option` (bad `limit`). W `table-option` (an unknown option, a word that is ignored, or an unclosed `"`), `table-row`
  (a `: a | b` line that is not a row, below).

**Block form (D80).** An inline table with a header and no rows on its own line takes its rows from the lines below it:
```
table [options] = Option | Cost, USD | Verdict
: Managed queue | 1,200 | **Fits**, mostly; cheap
: Self-hosted | 3,400 | Needs an on-call rota
```
- The header is a pipe header when a pipe separator (§2) sits outside double quotes: it is split at the pipes and nowhere else, so
  `,` and `;` in a header cell are text. Otherwise it is the comma header as before (`table = a,b`), which opens the block form too
  when it has no `;` rows. A header with a quoted ` | ` (`table = "a | b",c; 1,2`) is read as it always was, and so is a line with
  a `;` outside quotes that reads as an inline CSV table without an error (`table = Key,Meaning; a | b,either`: its quotes close
  and every row has the header's number of cells, a thousands comma merged as §4.11 merges it): CSV, with ` | ` text in a cell.
  Only a line that would have been an error as CSV (`table = Plan, tier | Cost; USD | Note`) is a pipe header with a `;` in it.
- A row is a line that begins with `:` followed by a space (or by nothing). It is split into pipe fields (§2) and appended to the table;
  fields keep their inline markup (§5), so a status word is still a chip. The first line of any other kind, a blank line included,
  ends the table, and a `:` line anywhere else (after a blank line, under a table that has rows on its own line, under no table)
  is prose. A `table DATA` line names data and takes no rows. Such a prose line that holds a pipe separator (`: a | b`) is
  W `table-row` (D86): it was almost always meant as a row, and a compiler older than D80 reads every row this way.
- A row with the wrong number of fields is E `data-row-width` on that row, as in §4.11. The options (`cols=`, `sort=`, `limit=`,
  `heat`, `bar=`, `target=`, `title=`) are read against the finished table, so `heat` and `bar=` see the rows below the line; their
  diagnostics point at the `table` line, and are reported when the table ends.
- Streaming: see §6.

### 4.15 KPI
`kpi LABEL | VALUE [| DELTA [| TONE-OR-NOTE]]`. Consecutive kpi lines form one row of tiles.
- VALUE `=data.column` takes the column's last non-empty cell; if DELTA is empty it is computed
  as last minus previous, signed, at the inputs' precision.
- The 4th field is a tone if it is exactly `good`, `bad` or `neutral`, otherwise a note. Tone
  colors the delta; without one the delta is neutral. Direction is always shown with a glyph,
  so meaning never depends on color.
- A field `spark=DATA.column`, after the value, draws a sparkline of that column beside the value: a 64 by 20 line over the
  column's last 64 numbers in row order, scaled to their own range, with a dot on the last one. It is a picture of the trend and
  names its range to a screen reader (`trend of p99, 5 points, 140 to 180`); it has no axis or labels, and the value and delta keep
  the tile's meaning without it. Like `bar` it may sit in any field after the value and is removed before the rest are read, so it
  does not count toward the 4-field warning. The data is read as `=data.column` is: declared above the line, the column named as `x=` names
  one. A column with fewer than 2 numbers, an unknown data set or column, or a second `spark=` on the same tile is W `kpi-spark`
  and the tile is drawn without it. AST: `spark: { data, column }` (canonical names), omitted when unused or refused.
- E `kpi-syntax` (no `|`, empty label or value), `kpi-ref`. W `kpi-syntax` (> 4 fields), `kpi-spark`.

### 4.16 Image and grid
`image SRC "alt text" [caption="…"]`. Alt text is required (E `image-alt`). A source must be a
relative path, an `http(s)` URL or a `data:image/` URI; any other scheme, a protocol-relative
`//host/…` source and one starting with `\` are E `image-src`. Both checks read SRC as a browser's
URL parser does (leading control characters and spaces dropped, tabs and newlines removed, `\` read
as `/` in a path or an `http(s)` URL), so `/\host/a.png` is protocol-relative. In a `data:` URI `\` is
content, so `data:image\svg+xml,…` is not a `data:image/` URI. Renderers MUST NOT load `http(s)` images unless the
caller opts in; by default they show the alt text in place.

The parser and the renderer read no files, so a local path stays a path in the document they are given. The command line (§9) is
what makes a page with pictures one file: `build`, `watch` and `check` replace a local source with a `data:` URI of the file (D80),
or leave the path and warn (W `image-inline`) when they cannot. A path from the web root (`/assets/logo.png`) names a file on the site
the page is served from, not one beside the document: it is left as written, with no warning, like an `http(s)` source. A `data:` image is drawn without `loading="lazy"`, since its bytes
are already in the page; any other image keeps it.

`grid N [count=M]` (N from 1 to 4, M defaults to N) places the next M rendered blocks in N
columns. Data lines, diagram lines and blank lines do not count. A heading closes the grid
early (W `grid-unfilled`), as does the end of the document. Grids do not nest: a `grid` line
inside a grid closes the first one. An option other than `count=` is W `grid-option` and ignored.

### 4.17 Diagrams
`diagram NAME [flow|sequence] [dir=LR|TB|RL|BT] [title="…"]` declares a diagram. Statements
are lines starting `NAME:` and may appear anywhere after the declaration, interleaved with
other blocks. A diagram renders where it is declared. An option other than `dir=` and `title=` is W `diagram-option` and ignored.

A flow diagram has at most 200 nodes, and at most `n + floor(4000 / (n + 20))` edges on `n` nodes (106 on 40 nodes, 218 on 200): the time to lay
one out grows much faster than its size, and a tangle past this takes minutes and cannot be read (D94). More is E `diagram-size`, once per
diagram, on its declaration, with `detail {name, what, count, max}` (`what` is `nodes` or `edges`). A page built all the same (`--force`)
shows the diagram as a list of what is connected to what. A sequence diagram has no such limit.

**Flow** statements:
- Node: `id "Label" [kind] ["sub label"] [focus]`. Order of the extras is free; the first quoted
  string is the label, the second the sub label; a lowercase bare word is the kind (shown as a
  tag); `focus` or `*` marks a focal node (accent color; use on one or two). Re-declaring an id
  updates it. Ids used before declaration become nodes labeled with the id. The command line may give a node an
  icon in place of its kind tag (§9, `--icons`); to the parser and the renderer a kind is a word.
- Edge: `a -> b`, `a --> b` (dashed: async, reply, optional), `a <-> b`; chains `a -> b -> c`;
  fan-out `a -> b, c` (every pair across adjacent hops). `: label` after the arrows labels the
  **last hop only**.
- Edge tone (D80): the last ` | ` field of an edge line is a tone, one of `good`, `bad`, `warn`, `info`, `neutral`:
  `a -> b : allow | good`, `a -x- b : deny | bad`, `a -> b | warn` (no label). The tone belongs to **every** edge the
  line makes, across a chain and a fan-out (the label still goes to the last hop only). The separator is a `|` with a
  space on each side, outside any pair of double quotes (`a -> b : "read | write" | good`); only the last such pipe counts.
  AST: `DiagramEdge.tone`, omitted when the line has none. The field is a tone only when it is exactly one of the five
  words, in lower case. Inside a label (after the `:`) any other last field is label text and stays as it was written,
  with no warning (`client -> server : GET | POST`, `: yes | no, retry later`, `: 1 | 2`), except a case variant of a
  tone word (`: allow | Good`, `| BAD`) or a colour word written for one (D86: `green` for `good`, `red` for `bad`, `amber`,
  `yellow` and `orange` for `warn`, `blue` for `info`, `grey` and `gray` for `neutral`, in any case): it stays in the label too, and is W `edge-tone`
  `{value, allowed}` (`allowed` the five words) with a message naming the tone word to write. A line with no label whose last field is one other word (letters,
  digits, `_`, `-`, starting with a letter: `a -> b | red`), which did not parse before tones, is W `edge-tone` too; that
  edge is drawn untoned and the field is dropped, pipe included. For input that parsed before, the only change is a label
  whose last ` | ` field is exactly a tone word: it is now a tone. The renderer draws a toned edge's line, arrowhead and label chip with
  the status tokens (`good`, `bad`, `warn`; `info` the accent; `neutral` the grey), in the light and dark themes and in the
  desktop and phone drawings. The line style keeps its meaning without the color (`-->` dashed, `-x-` blocked with its
  cross, drawn in the tone), the tone is in the edge's `<title>` and the diagram's `<desc>`, and a phone list shows the label as a chip
  (or the tone word when the edge has no label).
- Group: `group [id] "Label" member, member …`. Members are node or group ids; a group listed as
  a member nests inside. A node belongs to the first group that lists it (W `diagram-group`).
  An id that was only *used* in an edge may later be declared as a group; that edge then
  attaches to the group's boundary. Group cycles: E `diagram-group-cycle`.
  `kind=WORD` anywhere after the label says what the boundary is (D92): `group vpc "VPC" kind=vpc web, db`. WORD is
  one lowercase word as a node kind is (`[a-z][\w-]*`); anything else is ignored with W `diagram-option`, and a group still
  needs a member. The kind is kept in the AST and changes nothing in the drawing by itself: a pack (§9, `--pack`) may give a
  kind its own boundary line and `--icons` a corner icon. The line carries no meaning the label does not: the label is
  always drawn, and the phone list and the text alternative name the group by it.
- E `undeclared-diagram` (a `name: … -> …` line before `diagram name`), `diagram-name`,
  `diagram-redeclared`, `diagram-syntax`. W `diagram-empty`, `diagram-option`, `edge-tone` `{value, allowed}`.

**Sequence** statements: participants are node statements (in order of first appearance);
`a -> b : msg` is a message, `a --> b : msg` a reply, `a -> a : msg` a self-call;
`note a[, b] : text` places a note after the messages written above it. Fan-out is an error. A message takes the same
` | tone` field as an edge (`a -> b : GET /orders | good`) and is drawn in the same way.

Layout (normative for renderers that claim conformance): flow diagrams use a layered layout
with orthogonal edge routing; edge labels never overlap other edges or nodes; edges never pass
through non-endpoint nodes; node sizes sit on a 4px grid. A left-to-right diagram wider than a
phone also gets a top-to-bottom layout that the page uses at phone widths. A flow with no `dir=`
may be drawn left to right on a dashboard page (§7); the parsed document tells the two apart: its
`dirExplicit` is `true` when the writer gave a valid `dir=`, and the key is omitted otherwise (a
`dir` that is not LR, TB, RL or BT is W `diagram-option` and counts as not given).

A written `dir=` holds on the desktop drawing (D86): a drawing too wide for the page column as written is laid out again with
edge labels wrapped and layers closer, and keeps the written direction while it renders at 80% or more; only below that does the
renderer turn it, and the phone drawing always fits its own width. Every edge label lies inside the drawing's bounds. A
**decision ladder** in a top-to-bottom flow without groups (three or more decisions in a chain, each with exactly two answers,
one to the next of them and one to a shared node that has no answers of its own) is drawn as a ladder: the chain in one column,
the shared node beside it as tall as the decisions it serves, each answer to it one straight line out the same side, and the
answer the chain continues on leaving every decision, the one after the chain included, by the forward point. An answer that
leaves a decision is set in bold and takes a colour only from a written tone: `no` is often the path that goes on, so the words
`yes` and `no` colour nothing. With `legend` (§F.7) the key lists a node kind only when its nodes are drawn differently from the
others in the diagram (a decision diamond, a dashed `ext` box); without it, no row of kind tags is added, since each node shows
its own.

### 4.18 Questions and the export
Four lines let a page ask and collect. They are blocks in every build mode: `lede build` draws each as a plain control with no
script, and `lede build --shell` (§9) adds a runtime that keeps the answers and copies them out.

```
ask NAME [lines=N] | QUESTION
choose NAME | OPTION, OPTION … [| QUESTION]
confirm NAME | STATEMENT
export [json|markdown|prompt]
```
- NAME matches `[A-Za-z][\w-]*` (so it never holds a control character) and is unique on the page; it is the key in the export. QUESTION and STATEMENT are inline text to
  the end of the line, `|` included. A `choose` with no QUESTION is labelled by its name.
- `ask`: `lines=` is a whole number from 1 to 12; above 1 the field is a text area. `confirm`: an approve-or-reject pair; it takes
  no reason, so a reason is a separate `ask`.
- `choose`: options are separated by `,` or `;` and read as data cells (§4.11): a quoted option may hold `,`, `;` and `|`, and the
  options end at the first `|` outside quotes. Repeated options are removed (W `choose-dup-option`); at least two must remain, none
  may be empty, and `(not chosen)` is reserved (E `choose-options`). Option text is plain text, and it holds no C0 control
  character other than tab (U+0000 to U+0008 and U+000A to U+001F; E `choose-options`, below): a browser rewrites a NUL or a CR in
  a form control's value, so the exported option would differ from the written one. DEL (U+007F) and the C1 controls are allowed.
  The check is made on the options as kept, after each is trimmed, so a vertical tab, form feed or carriage return at an option's
  edge is dropped with the rest of its whitespace and only one inside an option is an error.
- `export`: a bare `export` is `markdown`; `prompt` is the third format (§4.19); one per format (W `export-dup`). The page's export lists every field in source order,
  including fields inside `cards` and `grid`. Fields do not appear in table rows.
- A line that is `ask`, `choose` or `confirm` alone or followed by whitespace is a question line, and fails loudly if malformed
  (§1.5); `export` is a question line only when alone or followed by one word, so `export the data` is text. All four are lowercase:
  `Ask the team` is text, and `\ask the team` writes lowercase text (§4.2). A line with an error makes no block and takes no name.
- E `question-syntax` `{word}`, `question-name` `{word, name}`, `question-dup` `{name, first}`, `choose-options` `{count, empty,
  reserved}` or, for an option with a control character, `{kind, option, char}` (`kind` is `control`, `option` is the option as read and
  `char` the first such character as `U+XXXX`; one error for the line, naming the first such option), `ask-lines` `{value}`, `export-format` `{format}`, `csv-quote`. W `question-option` `{option}`, `choose-dup-option`
  `{option}`, `export-dup` `{format, first}`, `export-orphan` (an `export` and no field), `export-missing` `{fields}` (fields and no
  `export`). The last two are reported when the document ends, so a snapshot of a prefix (§6) may show `export-missing` before
  the `export` line arrives.

AST, one block per line: `{type:"ask", name, text, lines, line}`, `{type:"choose", name, text, options, line}` (`text` is `null`
without a QUESTION), `{type:"confirm", name, text, line}`, `{type:"export", format:"json"|"markdown"|"prompt", line}`.

**The export.** A value per field: `ask` the text with line breaks as `\n` and the ends trimmed; `choose` the option or `null`;
`confirm` `"approved"`, `"rejected"` or `"open"`. A field is _open_ when it is an undecided `confirm` or an unpicked `choose`; an
empty `ask` is not open. The page title is `@title`, else the first `#` heading, as plain text; none is omitted.
- JSON: `{"page"?, "open", "answers"}` as `JSON.stringify(…, null, 2)`, `open` the open names in source order, `answers` an object
  from name to value in source order.
- Markdown, lines joined by `\n`: `# TITLE` and a blank line (when there is a title), `Open: a, b` (`Open: none`), a blank line,
  then `- NAME: VALUE` per field. VALUE is the option, `approved`, `rejected` or `open`; `(not chosen)` for an unpicked `choose`;
  `(empty)` for an empty `ask`; the text of a one-line `ask`. An `ask` that has a line break, a backtick, U+0085, U+2028 or U+2029,
  or equals `(empty)` or `(not chosen)`, is written as `- NAME:`, a blank line, then a fenced block indented two spaces whose fence
  is one backtick longer than the longest run in the value (three at least); empty lines inside stay empty. U+0085, U+2028 and
  U+2029 in the title and in options become a space.
- Both formats carry the same trimmed answers. The template of an ordinary page is the export of the page as written, which is the blank
  page when it has only the words above. The editor words (§4.19) add their values, a `blocked` list and the `prompt` format, and change
  nothing written here.

```json
{ "page": "Release 4.2 go/no-go", "open": ["oncall"],
  "answers": { "owner": "Dana", "risk": "medium", "migration": "approved", "oncall": "open", "notes": "Ship Tuesday." } }
```

Ordinary build rendering: `ask` a one-line field or text area, `choose` a radio group, `confirm` an Approve and a Reject radio
beside the statement, `export` the template of the page as written in a labelled `pre`. No script, no `button`, no `form`. The export
shape is stable within 0.x (D64).

### 4.19 Editor words
Status: **preview**, D65. Five more lines make a page the reader edits and sends back: a number on a slider, a switch with prerequisites,
items sorted into buckets, a text with `{slots}` that fills in, and a one-click set of values. Like the question words (§4.18) they are
blocks in every build mode, and a document without them parses to exactly the AST it had before and compiles to the same bytes (Appendix
G.2). This section is the grammar, how a page draws the words (below), what the three export formats write for them and, last, what
the shell does with them under `--shell`.

```
param NAME [unit=U] | LABEL | DEFAULT MIN MAX STEP
toggle NAME [on|off] [needs=A,B] | LABEL
bucket NAME | B1, B2 … [| QUESTION]
NAME: ITEM TEXT | B
template NAME | LABEL            (then a fence: its text is the body)
preset NAME | LABEL | key=value; key=value
export prompt                     (a third format beside json and markdown)
```
- **The shape rule.** A line that starts with `param`, `toggle`, `bucket`, `template` or `preset` and a space is a keyword line only when
  its second token is a NAME and the line has a `|` after it, with anything between (an option the word does not take there is W
  `question-option` and ignored, as on `ask`: `toggle dark big | Dark mode`); for `param` also when the NAME is followed by `unit=`, for
  `toggle` by `on`, `off` or `needs=`, even before a `|` is written. Any other line that starts with one of the words is text: `toggle the
  flag on Monday`, `bucket the tickets by owner`, `preset values are listed below`, `param names are lowercase` and `template files live
  here` are paragraphs, because none has a `|` after its second word (a text line that does has to start with `\`, as below). A line that
  has the shape and is malformed after it fails loudly (§1.5) as E `question-syntax` `{word}`: `toggle dark on` has no `|`, `param x |
  Label | 1 2` has two numbers too few. The words are lowercase, and a leading `\` writes them as text (§4.2). There is no `item` word: an
  item is a `NAME:` line (below), so no prose line changes meaning.
- **Names.** NAME matches `[A-Za-z][\w-]*` and shares one registry with `ask`, `choose` and `confirm`: a repeat is E `question-dup`
  `{name, first}`, whatever the two words. A line with an error makes no block and takes no name. A bucket set's name is the set's
  (not each bucket's). A `preset` has a name but no value in the export, so it is not a field: it does not stop `export-orphan` or count
  in `export-missing`. LABEL and QUESTION are inline text to the end of the line, `|` included, except where a section below says
  otherwise.
- **`param`.** DEFAULT, MIN, MAX and STEP are numbers read as a chart reads a cell (§4.11), except that a `,` must separate thousands
  (`1,500`, `-2,000.5`): a chart drops every comma, which would read `1,5` as 15, so here `1,5` is not a number. The label runs from the
  first `|` to the last, so it may hold `|`. `unit=` is the only option; its value is plain text to the next space (quote it to hold spaces), and an empty
  unit is none. The numbers must satisfy these rules, tested in this order; the first to fail is E `param-range` with its `rule`:
  MIN < MAX (`order`); STEP > 0 (`step`); MIN ≤ DEFAULT ≤ MAX (`range`); DEFAULT − MIN a whole multiple of STEP within 1e-9 (`grid`);
  MAX − MIN a whole multiple of STEP within 1e-9 (`grid-max`), so MAX is itself a value the control can hold and a `preset` can set;
  (MAX − MIN) / STEP at most 1000 (`count`). Anything but four numbers after the last `|` is E `question-syntax`. Any option but
  `unit=` is W `question-option` and ignored.
- **`toggle`.** The state is `off` unless `on` is written. `needs=` lists toggles on the same page, separated by `,` (quote the list if
  it holds a space); repeats are dropped. It is checked when the document ends, so a toggle may need one declared later: a name that is
  not a toggle, or the toggle itself, is E `toggle-needs` at the toggle's line. The first state word wins; any other word, flag or option
  before the `|` is W `question-option` and ignored. A toggle's text runs to the end of the line.
- **`bucket` and its items.** Buckets are read as data cells, as `choose` options are (§4.18): `,` or `;` between them, quotes for a name
  that holds `,`, `;` or `|`, ending at the first `|` outside quotes; what follows is the QUESTION, or none. A set has two to eight
  buckets, distinct after trimming, none empty, none spelled `(not chosen)` or `(empty)`: otherwise E `bucket-names`. A set cannot
  share a name with a data set or a diagram, nor they with it (E `name-clash` `{bucket}`; `--fix` leaves it), and cannot be named `html`, as a
  diagram cannot, because a line `html: …` is a raw block (§4.10) before it could be an item (E `question-name`). After the set, a
  `NAME: ITEM TEXT | B` line whose NAME is that set adds an item, as a `NAME:` line whose NAME is a diagram adds a statement; a set is
  tried before a diagram, and an item line above its set is what it was before (a diagram statement, or text). The item text is what
  precedes the last `|` (or a `"quoted"` text that is followed by exactly one `|`), trimmed; the bucket after it must be one of the set's
  exactly, case included (E `bucket-unknown`). A line with no `|`, no text or no bucket is E `bucket-item`, whose message names the set.
  An item text repeated in one set is W `bucket-dup-item` and the first is kept. Items keep source order. A set that has no item when
  the document ends is W `bucket-empty`.
- **`template`.** The next non-blank line must open a fence (§4.9), and its text is the body; the fence's info string is `lang`. Any
  other line, a raw `=html` fence, or the end of the document there is E `template-fence` at the template's line. `{NAME}`, with NAME a
  letter then letters, digits, `_` or `-`, is a *slot* only when NAME is an `ask`, `choose`, `param` or `toggle` declared above the
  template; every other brace sequence is literal text, with no escape: `{{x}}`, `{"a": 1}` and `{"press": {press}}` (where `{press}` is
  the slot and the outer braces are JSON) are all fine. A `{word}` that names no such field (a `confirm`, a bucket set, a typo) is W
  `template-slot`, once per word at its first use, and stays as written; a body with no slot is W `template-empty`. The block is
  emitted when the fence closes, and an unclosed fence closes as fences do (W `unclosed-fence`).
- **`preset`.** The label runs to the next `|`. The rest is assignments separated by `;`: the first `=` splits key from value, and the
  value runs to the next `;`, so an `ask` value may hold `=` and `|`. A value that starts with `"` and closes before a `;` or the end of
  the line is quoted and may hold `;`. Each key is an `ask`, `choose`, `param` or `toggle` declared above the preset (E `preset-key`;
  a `confirm`, bucket set, template or preset is not one) and each value is valid for it (E `preset-value`): a `choose` option, `on` or
  `off`, a number in range on the `param`'s step grid (read as the `param` numbers are, comma rule included, and stored as the number it
  reads as, `0.90x` as `0.9`), any text for an `ask`. A repeated key keeps its first value (W `question-option`). One bad assignment makes no block. Anything but a label and at least one
  `key=value` is E `question-syntax`.
- **`export prompt`** is accepted beside `json` and `markdown`; any other word is E `export-format` `{format}`, and its message names all
  three.
- E `question-syntax` `{word}`, `question-name` `{word, name}`, `question-dup` `{name, first}`, `param-range` `{value, min, max, step,
  rule}`, `toggle-needs` `{name, needs, toggles}` (`needs` is the offending name, `toggles` every toggle on the page),
  `bucket-names` `{count, empty, dup, reserved}`, `bucket-unknown` `{bucket, buckets}`, `bucket-item` `{name}`, `template-fence`
  `{name}`, `preset-key` `{key, fields}`, `preset-value` `{key, value, kind}`, `name-clash` `{bucket}`, `csv-quote`. W
  `question-option` `{option}`, `bucket-dup-item` `{text, first}`, `bucket-empty` `{name}`, `template-slot` `{slot, fields}` (`fields` are
  the fillable fields declared above), `template-empty` `{name}`. `toggle-needs`, `bucket-empty` and `template-fence` at the end of the
  document are reported when the document ends, so a snapshot of a prefix (§6) may show them before the line that settles them.

AST, one block per line, in this key order; `unit`, `needs` and `lang` are omitted when unused, so existing documents keep their AST:
`{type:"param", name, text, value, min, max, step, unit?, line}`, `{type:"toggle", name, text, on, needs?, line}`,
`{type:"bucket", name, text, buckets, items:[{text, bucket, line}], line}` (`text` is `null` without a QUESTION; the items arrive after the
block is emitted), `{type:"template", name, text, body, lang?, slots, line}` (`body` is the fence text, `slots` the ordered unique slot
names; `line` is the `template` line), `{type:"preset", name, text, values:[{name, value}], line}`, and `{type:"export", format:"prompt",
line}`. `fieldsOf` returns the seven field kinds in source order, including those inside `cards` and `grid`; `presetsOf` returns the
presets.

**Drawing.** In every mode each word draws native controls with the proposed value filled in, and no `button`, `form`, `select`, `output`
or `id`. LABEL and QUESTION are inline text (§5); names, numbers, option names and item texts are plain text.
- `param`: a labelled `input type="range"` and an `input type="number"` with the same `name`, `min`, `max`, `step` and `value`, then the
  unit as text. The number box carries the accessible name `LABEL, value`. The number box is the one the export reads.
- `toggle`: an `input type="checkbox"` (`value="on"`, `checked` when the state is `on`) in a label, then, outside the label, `Needs A, B`
  when `needs=` is given and an empty `role="status"` span the shell writes its warning in. The checkbox's name is the label alone.
- `bucket`: the legend is the QUESTION, else the set's name; a row of count tiles, one per bucket, each the number of items written into
  it; then an ordered list with one row per item, each row the item text and a radio group (`name="SET:i"`, i the item's index from 0,
  one radio per bucket, the written one checked). A set with no item draws the tiles and no list. Items never move in the page.
- `template`: the body with each slot replaced by the field's value as written (below), in a labelled `pre`, and the count of its
  characters (Unicode code points) beneath.
- `preset`: `LABEL: key value, key value` as text, a `param` value followed by its unit. With `--shell` a hidden button named LABEL
  precedes the text for the shell to reveal; without it there is no button.

The CSS for these words is added only to a page that draws one, so every other page keeps its bytes.

**The export for the editor words.** Values: `param` the number in the box, held to MIN..MAX and then moved to the nearest point of the step
grid from MIN (a tie goes up, and the noise of the multiplication is rounded away at nine decimals, so `0.85 + 11 * 0.01` is `0.96`), or the
page's default when the box is empty or not a number; `toggle` `on` or
`off`; `bucket` the bucket each item is in, in the item order (an item with no valid bucket is where it was written); `template` the
body with each slot replaced, once and in one pass over the body, by the slot field's value as text: an `ask` or `choose` its text, a
`param` its number then a space and its unit when it has one, a `toggle` `on` or `off`. An `ask` left empty and a `choose` left unpicked
leave `{name}` as written, a value that itself holds `{other}` is not expanded, and every brace sequence that is not a slot stays. A
toggle is _blocked_ when it is `on` and a toggle it `needs` is `off`; a `needs` name that is no toggle is never met. `open` is as in §4.18.
The export of an ordinary page is the export of the page as written: each `param` at its default, each `toggle` and item where its line
puts it, each `template` filled from those, each `ask` empty, `choose` unpicked and `confirm` open.
- JSON: `{"page"?, "open", "blocked"?, "answers"}`. `blocked` (the blocked toggles' names in source order) is present only on a page
  that has a toggle. In `answers`, a `param` is a number, a `toggle` `"on"` or `"off"`, a `bucket` an object from every bucket's name, in
  order, to the array of the item texts in it, and a `template` the filled text.
- Markdown: after `Open: …`, `Blocked: a, b` or `Blocked: none` when the page has a toggle. Then `- NAME: 0.94 x` for a `param` (the
  unit after a space when there is one) and `- NAME: on` for a `toggle`. A `bucket` is `- NAME:` followed by one line per bucket in
  order, `  - B: item, item`; an item text that holds `,`, `;` or `"`, or is spelled `(none)`, is written as a quoted cell (`"` doubled),
  and an empty bucket is `  - B: (none)`. A `template` is `- NAME:`, a blank line and its text in a fenced block as for a multi-line
  `ask` (`(empty)` when the text is empty). U+0085, U+2028 and U+2029 in item texts and bucket names become a space.
- Prompt: the text an agent applies without diffing. The first line is `Apply these changes to TITLE:` (`Apply these changes:` with no
  title), then a blank line, then one line per changed field in source order and, for a `bucket`, one line per moved item in item order.
  A field is changed when its value differs from the page as written; an `ask`, `choose` and `confirm` compare against blank. The lines:
  `- NAME: VALUE (was OLD)` with OLD `empty`, `not chosen`, `open`, the written number and unit, or `on`/`off` (a multi-line or
  sentinel `ask` writes `- NAME: (was empty)` and then the fence form of §4.18), and `- SET: "ITEM TEXT" moved to B (was A)` with the
  item text always a quoted cell (`"` doubled), so a `:` or `(was` inside it cannot be misread. A reader takes a line of a bucket set's
  name for a move and any other for a field. After a blank line: `Open: a, b` when any field is open, `Blocked: a, b` when any toggle is
  blocked, and `Unchanged: a, b` for every field that has no line, is not open and is not blocked (a set whose items all stayed, and a
  template none of whose slots has a line). A line is left out when its list is empty. When nothing changed the text is the heading, a
  blank line and `No changes.`, with no other line, even if a field is open. A template is derived, so it never has a line of its own and
  its filled text is not repeated: its slots are fields, and a changed one appears by name. A template is listed under `Unchanged` only
  when none of the fields its `{slots}` name changed; when any did, the template is in no list, because what its text now says follows
  from those lines.

**Under `--shell`.** The fixed runtime (§7) acts on all seven field kinds, and every export it writes is, character for character, what the
rules above give for the values the controls hold. On every change it rewrites each export, the warnings, the counts and the filled
templates in one pass, so nothing it shows is older than the last input. The page is a working page without it (the controls are native),
and the runtime adds no element and moves none.
- `param`: the range and the number box follow each other. A number box that is emptied leaves the range where it was, and while the
  box is empty the export uses the page's default. A number typed outside MIN..MAX or off the grid stays in the box as typed (the range
  stops at its end); the export holds it to the range and the grid, as above.
- `toggle`: when it is `on` and a toggle it `needs` is `off`, the runtime sets `aria-invalid="true"` on its checkbox and writes
  `needs A, which is off` (the first unmet name) into the status span outside the label; both go when the need is met. Nothing is
  disabled and nothing is refused: the toggle is _blocked_ in the export (above).
- `bucket`: each count tile follows the radios at once. Items never move in the page.
- `template`: the body is refilled on every change, once and in one pass, and the count beneath is in Unicode code points.
- `preset`: the hidden button of each preset is shown and its text of values is hidden. A click sets the radio, checkbox, text and number
  controls named in the preset (the range follows its number box), rewrites everything as for any change and says `Applied LABEL` beside
  the first export. A preset sets values and sends nothing.
- If the data block cannot be read (§7), the runtime changes nothing and the page stays as the ordinary build draws it.

### 4.20 Decisions
Status: **preview**, D80. One block states a decision as it stands: the question, whether it is settled, the options with their
verdicts, the questions still open or answered, and who decides. It is a static card in every build mode: no script, no control, and
the statuses and verdicts are words as well as colours. A document without one parses to exactly the AST it had before and compiles to
the same bytes (Appendix H).

```
decision NAME "QUESTION" [status=open|settled|deferred] [by=DATE]
NAME: option ID "LABEL" [| WHY [| VERDICT]]
NAME: question "TEXT" [| ANSWER]
NAME: role WORD "WHO"
```
- **The shape rule.** A line that starts with `decision` and a space is a keyword line only when its second token is a NAME and what follows
  is a `"` (the question) or `status=` or `by=` (the question left out). Any other line that starts with the word is text: `decision was
  made on Monday` and `decision queue is a phrase` are paragraphs. A line that has the shape and is malformed fails loudly (§1.5) as E
  `decision-syntax` `{word: "decision"}`: no name, a name that is a keyword or `html`, a question that is missing, empty or never closed.
  An error makes no block and takes no name.
- **Names.** NAME matches `[A-Za-z][\w-]*`. A decision shares one namespace with data, diagrams and bucket sets: a name that one of them
  already has is E `name-clash` `{decision}` on whichever is declared second (`--fix` leaves it, as for a bucket set), and a second
  `decision` with the same name is E `decision-ref` `{name, first}` (`first` is the line of the first). No decision is named `html`, as no
  diagram is. The word `decision` itself is not reserved as a name, since it is a keyword line only in its shape: `diagram decision` and
  its `decision: a -> b` lines are read as they were before decisions (a diagram's line binds to the diagram, so a decision-shaped
  line there is no E `decision-ref`).
- **Options.** `status` is `open` (the default), `settled` or `deferred`, in any case; another word is W `decision-status` `{kind:
  "status", value}` and is read as `open`. `by` is any text, a date (`2026-12-01`) or a phrase (`by="Q1 planning"`); only a plain
  `YYYY-MM-DD` is also written as a `datetime`. Any other word, quoted string or `key=` after the question is W `decision-option`
  and ignored, as on `chart` and `diagram` (so is a `"` in the options that never closes).
- **Statements.** A line `NAME: option …`, `NAME: question …` or `NAME: role …` binds to the decision `NAME` declared above it, may come
  anywhere after the declaration and is read in order, as a diagram's lines are. A line of a decision that starts with another word is
  E `decision-syntax` `{word: "line"}` (start it with `\` for prose). A line of that shape whose NAME is no decision (and no data set, whose `NAME: a | b` rows §4.11 reads first) is E `decision-ref`
  `{name}`, so a mistyped name is an error and not a paragraph; other `NAME:` lines with no owner stay text, as before.
- **`option ID "LABEL" | WHY | VERDICT`.** `ID` is `[A-Za-z0-9][\w-]*` and unique within the decision (a repeat is E `decision-ref` `{name,
  id, first}`); the label is quoted. After the label come at most two cells, each after a `|`: the reason and the verdict. A cell that
  holds a `|` is quoted, as a `bucket` option is (here every `|` outside quotes separates, unlike the pipe fields of §2, which need whitespace
  beside them). A single cell that is a verdict word is the verdict (`| chosen`). The verdict is
  `chosen`, `picked` or `selected` (the option is chosen), or `rejected`, in any case; another word is W `decision-status` `{kind:
  "verdict", value}` and the option has none. An option without a verdict is still being weighed. More than two cells, a cell whose quote
  never closes, or text after a closing quote that no `|` introduces is E `decision-syntax` `{word: "option"}`.
- **`question "TEXT" | ANSWER`.** The answer is the rest of the line after the `|`, with one pair of double quotes and a leading `answer:`
  or `answered:` taken off; with none, the question is open. A missing or unclosed quote is E `decision-syntax` `{word: "question"}`.
- **`role WORD "WHO"`.** One or two words (`decides`, `consulted`, `informed`, `signs off`), then the quoted name or team. Anything else
  is E `decision-syntax` `{word: "role"}`. Roles keep their order; no word is reserved.
- **No cross-checks.** The status and the verdicts are as written: a `settled` decision with no chosen option, or two chosen options,
  raises nothing.

**What the page draws.** One `<section class="decision">` labelled by its question (`aria-labelledby`), in the order of the document:
the question as a heading-like paragraph and, beside it, the status as a pill (`settled` is the good tone, `open` the warn tone and
`deferred` the neutral one, each a word: `Status: Settled`, with the label hidden from sight but read by a screen reader) and the date
as a chip, `by DATE` (a `<time>` for an ISO date). Then, each only when it has rows: `Options`, a list whose row is the label, a
`Chosen` or `Rejected` pill and the reason, a chosen row marked by its border and the verdict word and a rejected label struck through;
`Questions`, a list whose row is the text and either `Answer` and the answer or an `Open` pill; and the roles as a definition list, the
word and who. The decision's question, the option labels and reasons, the questions and answers and who are inline text (§5); the role word and
the date are plain text; everything is escaped. The card's CSS is added only to a page that has a decision, so every other page keeps its bytes, and it fits a 360px
screen without sideways scroll: long words wrap, and the date chip wraps inside the card. Print keeps the card on one page where it
fits.

### 4.21 Tabs

A page of tabs is built from several Lede files (D85): a manifest names them, and each, a part, is drawn as one tab. Each part stays a
whole page of its own, which its writer can build, check and revise alone, so a page whose sections come from different writers is
reviewed a section at a time.

```
@title Q4 platform review
@fonts clean

What we spent, what could break, and what we are changing, one tab each.

tab Overview < overview.lede
tab Costs < costs.lede #9f2c41d07ab3
tab < parts/risks.lede
```

`tab [LABEL] < PATH`, where PATH ends in `.lede` and holds no space, makes a document a manifest. The `<` and the ending make the line a
keyword line; any other line that starts with `tab` is prose. LABEL is what the tab is called (inline text, drawn plain in the bar); with
none, the part's `@title` is used, else its first `#` heading, else its file name without `.lede`. A trailing `#HEX` of 12 to 64 hex
digits pins the part (below). The blocks before the first tab line are the lead, drawn under the masthead and above the tabs; after it
only tab lines, `@` lines and blank lines may come, and any other block is E `tab-trailing` `{first}` (the first tab line's number). A
path named twice (`./` ignored) is E `tab-duplicate` `{path}`, and a thirteenth tab is E `tab-count` `{count, max}`: a page holds at most
12. The parser reads no file: `resolveTabs` in `@lede-lang/core` takes each part as the caller read and parsed it, and the command line
(§9) reads them as it reads a `data` file, from the manifest's directory tree.

The manifest's `@` keys are the page's: its title, masthead, palette, fonts, accent, theme, language, description and head tags, and
`--theme` applies to every tab. A part's `@theme`, `@accent`, `@fonts`, `@palette`, `@toc`, `@lang`, `@description`, `@image` and `@canonical` are left
out of the page of tabs, each W `tab-part-meta` `{key, part}` on its line in the part; its standalone page is unchanged. Its `@title`,
`@subtitle`, `@author`, `@date`, `@meta`, `@status` and `@width` apply to its own tab, so a part's facts row is where its writer and
review date go. A part may not hold tab lines (E `tab-nested` `{path}`, reported in the part). The tabs share one page, so a question name
(§4.18, §4.19) may appear in one of them only: a second is E `tab-field-clash` `{name, other}`, `other` being the earlier part's path or
`the manifest`.

A pin is the start of the SHA-256 of the part's bytes, which `lede build` prints for every tab. A part that no longer starts with that hash
is E `tab-stale` `{path, pinned, actual}` on the tab line: pin a part once it is reviewed, and an edit after that fails the build until
the pin is moved, which is a one-line change to the manifest that a reviewer sees. `check --fix` never moves a pin.

**What the page is.** One `<main class="doc tabs">`: the manifest's masthead and lead, then `<nav class="tabbar" aria-label="Tabs">` with one
link per tab (`<a class="tl tlN" href="#ID">`), then one `<section class="doc part pN" id="ID" aria-label="LABEL" data-part="PATH"
data-sha="HASH">` per part, in order. ID is the label's slug (lower case, punctuation dropped, spaces and runs of `-` as one `-`), with `-2`, `-3`, ... when the
lead or an earlier tab took it. A panel holds what the part's own `<main>` holds, with three changes and no others: every id the
compiler writes in it (headings, figures, decisions, the ids in a sanitized `html` fence) starts with ID and `--`, and so does every
in-page link the panel's own ids answer (a link to any other id is kept as written, so `[Costs](#costs)` in one part opens the Costs
tab); every heading is one level lower, the part's title an `h2` under the page's `h1`, and its levels styled as on its own page; and the
keys above are not drawn. A panel keeps the layout class (§7) the part has alone, so a dashboard tab gets the 64rem column and an essay
tab the prose one. A tab line drawn without its parts (the incremental form, or `render` with no `parts`) is a placeholder,
`<p class="tabref">`, naming the file.

Switching tabs is CSS, with no script: a panel shows when the URL's fragment names it or an element inside it, the first shows when the
fragment names neither, and the current tab is marked. Every tab has a URL, a link to a heading opens its tab, and the back button steps
through the tabs. The rules sit inside `@supports selector(:has(*))` and name panels by index only (`p1`, `tl1`), so no label reaches the
stylesheet; a browser without `:has()` shows every panel in order, with the bar as a list of links, and print does the same, each panel
from a new page. The bar is sticky, scrolls sideways in its own box on a phone, and gives each tab a 44px target. `--shell` is not
added to a page of tabs.

## 5. Inline markup
`` `code` ``, `**bold**`, `*italic*` or `_italic_`, `[text](url)`. URLs must be `http`,
`https`, `mailto`, relative or `#fragment`; others render as plain text. `\` escapes
`` ` * _ [ ] \ ``. All other text is escaped; inline HTML is not interpreted.
A code span opened by a run of N backticks closes at the next run of exactly N, so ``` ``a`b`` ``` is the code `` a`b ``; with two
or more, one space inside each end is dropped (``` `` `a` `` ```). A run that no later run closes is text, the whole run. A bold
span may hold italic (`**a *b* c**`) but not start with `*`. Link text holds no `[` or `]`; a URL holds no space and at most one
level of parentheses (`.../Foo_(bar)`).

## 6. Streaming

A conforming parser accepts input line by line and emits a block as soon as it is final: a
heading, note, rule, data, chart, table, image or diagram declaration on its own line; a
paragraph, list, quote or kpi row, or an inline table with no rows on its own line (§4.14, whose `:` rows may follow), when a line of
another kind (or a blank line) arrives; a fence when it closes; a grid when it fills. Emitted blocks never change, with two exceptions
renderers must handle: a diagram, a bucket set (§4.19) or a decision (§4.20) gains statements from later lines, and a chart, table or kpi
reflects rows appended with `data NAME +=` or `NAME: a | b` (§4.11). Question words (§4.18) are final when read; the page-wide warnings `export-missing` and `export-orphan` are reported when the document ends. Among the editor words (§4.19), `param`, `toggle` and `preset` are final when read. A `bucket` is emitted on its
declaration and gains an item from each later `NAME:` line. A half-written bucket set renders as its legend, its count tiles (counting
the items written so far, none right after the `bucket` line) and the item rows so far as static radios; each later item line adds a
row and raises one count, and nothing already drawn moves. A `template` is emitted when its fence closes; a snapshot taken inside the
fence shows it with the text so far, and a snapshot after the `template` line and before the fence shows no template. The warnings
`toggle-needs`, `bucket-empty` and `template-fence` are reported when the document ends. A `decision` is emitted on its declaration and gains an option, a question or a role from each later `NAME:` line;
half written, it is the card so far, and the question and status are drawn from the first line. A snapshot of a partial document (with the open
block flushed) is always a valid document. A source is at most 5 MiB (5 × 1024 × 1024 UTF-16 code units, in a stream as in a file): the
parser reads up to there, reports E `source-size` `{max}` once and reads no more (D94). The partial last line (no `\n` yet) is not parsed.

A streaming consumer learns of the exceptions as events, in line order, beside the blocks it is given: `block` (a
block is final), `update` (a `name:` line changed a diagram already given, or a `data NAME +=` or `NAME: a | b` line appended rows to that
data name) and `seal` (the first non-blank line that is not a statement of the diagram, or the end of the document: a blank line does
not seal, since writers space statements). A run of `NAME: a | b` lines for one data name is one `update`, given when the run ends (at
the first non-blank line that is not a row of that name, ahead of that line's own events, or at the end of the document), so a table
streamed row by row is drawn again once and not once per row; the rows are in the data, and in a snapshot, as each line is read. One line
gives at most one `update` per data name: a `data NAME +=` line that ends a run of the same name gives one. A bucket set has the same two events as kinds of their own, `bucket-update` (a
`NAME: ITEM | B` line added an item to a bucket set already given) and `bucket-seal`, so `update` and `seal` carry a diagram, as
they did before bucket sets. A decision has two more, `decision-update` (a `NAME: option`, `question` or `role` line added to a decision
already given) and `decision-seal`, and streams as a bucket set does. A bucket set streams as a diagram does: it is given on its declaration, each item line is a
`bucket-update` and the first other non-blank line seals it. A `name:` line that is rejected, or that repeats what the diagram or
set has (a bad item, an unknown bucket, an item text it already lists), is no update, but it is still a statement of it and does
not seal it. A statement after a seal that changes the diagram or set is an update again, and the next sealing line a second
seal. A diagram, bucket set or decision inside a `grid` or `cards` run that has not been given yet is not on screen, so its lines are no
update. A conforming streaming consumer may also read the open block (paragraph, list, quote, kpi row, step run, inline table, fence, grid or
cards run, as a block) without ending the document; a keyword line is never part of it, because it is a block or a diagnostic on
its own line, except that the fence a `template` line opened is read as the template block with the text so far (a `template` line
with no fence yet adds nothing), and the inline `table [options] =` line that opened a table with no rows of its own is read as the
table block with the `: a | b` rows so far. Reading it reports nothing: the table's option diagnostics come once, when it ends. A bucket set or a decision is in it only inside an open `grid` or `cards` run, with the items, questions and roles read so far; one
written anywhere else was given on its declaration.
`LedeStream.events`, `.tail` and `.end` in `@lede-lang/core` are this interface.

## 7. Rendering contract (`@lede-lang/html`)

- A complete page: `<!doctype html>`, `lang`, charset, viewport, one `<style>`; **no
  executable JavaScript**, so the output works under `script-src 'none'`. Question words (§4.18) draw
  plain controls (text, radio, text area) with no script, `button` or `form`, and leave the policy unchanged; the editor words (§4.19)
  add range, number and checkbox inputs, lists and a `pre`, on the same terms, and a decision (§4.20) is a static card with no control. That holds for every page built without `--shell`.
- With `--shell` (§9), a page that has a question and an `export` carries exactly two scripts after `<main>`: an inert
  `application/json` block (version 2: the title, each field's name and kind, for a `param` its default, unit, bounds and step, for a `toggle` its
  state and prerequisites, for a `bucket` its bucket names and item texts, for a `template` its body and slots, then the presets and the
  formats; `<`, `>`, `&`, U+2028 and U+2029 written as `\uXXXX`) and the compiler's one fixed runtime, under 8 KiB. The page policy is
  the ordinary one plus `script-src 'sha256-…'` naming the runtime's SHA-256, so nothing else can run. The runtime sends nothing, keeps
  nothing after the tab closes, and writes only `textContent` (the export, status text and the filled template), the `value` of a text,
  number or range control and the `checked` state of a radio or checkbox (both only to follow a twin control or apply a preset), the
  `hidden` attribute, `aria-invalid` on a toggle's checkbox, and the selection. It rejects a block whose version is not 2 or whose
  fields do not fit their kind, and then does nothing. The model never writes script, in either mode.
- Each page has one of three layout classes (D80), decided from its blocks and `@width` alone, so `--artifact` output and the incremental
  form see the same choice. `prose`: mostly long paragraphs and no data block, which is set as an essay (`<main class="doc prose">`).
  `dashboard`: not prose, at least one top-level `kpi`, `chart`, `table`, `diagram`, `cards`, `step` or `grid`, and no section of
  prose, a section being the blocks from a `#` or `##` heading to the next (the lead before the first heading is one) and a section of
  prose four or more paragraphs of 140 characters on average, 1,200 in all, that make up at least 60% of its text. `document`:
  everything else, in today's 46rem column. `@width wide` makes any page a dashboard; `@width narrow` makes a page that would be a
  dashboard a document (§4.3). A dashboard is `<main class="doc dash">` with a 64rem column (`min(64rem, 100%)`, so a narrow host frame
  never overflows), and its stylesheet differs from any other page's in the column and one added rule: a `grid` keeps as many columns as it names while each
  cell would be at least 420px wide, and has as many as fit below that, down to one, where a `grid` on any other page stacks at a 720px
  viewport whatever its count; so on the 64rem column `grid 2` is two across from a 888px viewport and `grid 3` or `grid 4` is two across
  and stacks to one below that. A flow diagram with no `dir=` on a dashboard page is drawn left to right when its layering, taken from
  the edge list with the longest path to each node as its rank and a cycle broken at the edge that closes it, has more ranks than nodes in
  its widest rank; the figure then carries `data-dir="LR"`, which no figure on another page does, and the phone drawing keeps the
  diagram's own direction (§4.17). Even then the renderer keeps the direction that fits the column better, as for any diagram. Every
  other page's `<main>` and `<style>` are the same bytes they were before D80.
- A complete page's head carries, after the description, tags that describe the page to whoever is handed its URL (D80): `og:title` (the
  page title) and `og:type` (`article`) always; from the meta keys (§4.3) `og:description`, `author` (the name before any `, role`),
  `article:published_time` (an ISO `@date` only), `og:image` with `twitter:card` (`summary_large_image`) from an `https:` `@image`, and
  `<link rel="canonical">` from an `https:` `@canonical`; then one `<meta name="lede:NAME">` per `@meta` fact. Every value is escaped, and
  the one `<link>` is a navigation, not a fetch: the CSP is unchanged and the page fetches nothing for these tags. `--artifact` writes none
  of them (§9).
- No remote fetches by default (system font stacks, no remote images).
- Contents bar (D94, first set out in D70). A page with four or more sections has a `<nav class="bar" aria-label="Contents">` after its masthead, one link to each. A section is
  a `##` heading drawn on its own (not one drawn inside a card or another grouped unit); `@toc on` asks for the bar from two sections and
  `@toc off` leaves it out. On a page wider than a phone it stays at the top while the reader scrolls (`bar sticky`) if it has ten links or fewer
  and they fit one line at the narrowest such page; otherwise it is a wrapped strip that scrolls away. Its first link, seen when it takes
  focus, passes the bar by. Print and a page of tabs, which has its own bar, have none.
  Its rules are in the stylesheet of a page that has one and no other.
- Faces and palettes (§4.3, D74, D94). A pairing sets three tokens, `--head`, `--body` and `--prose`; labels, chips, tables, charts and diagrams stay
  on `--ui` and code on `--mono` in every one, since the compiler measures that text. A palette replaces the twelve palette tokens below in
  the light block, the dark block and print. Every palette meets 4.5:1 for text on its page, card and tint, in both themes.
- Right-to-left pages (§4.3 `lang`, D94). `<html>` gets `dir="rtl"`, and the page is laid out from the right: margins, borders, lists, tables and
  the contents bar. Code, charts and diagrams keep their own left-to-right order. `--artifact` output has no `<html>`, so the host's page
  sets the direction there.
- Text in full-width scripts (Chinese, Japanese, Korean) is measured one em to a character where the compiler sizes a label, and a label
  breaks between two such characters, so boxes fit it.
- Brand tokens (D80). The stylesheet is written from one palette table in `@lede-lang/core` (`PALETTES`, the house palette is `paper`; the shared status,
  chart and heat colours are `FIXED_TOKENS`), so there is one copy of every colour. `render(doc, { theme })`, `compile(src, { theme })` and the incremental
  form take an optional validated `ThemeTokens`, which `parseTheme(text, { strict })` in `@lede-lang/core` returns with its diagnostics (§9). Its twelve
  palette tokens (`--bg`, `--surface`, `--fg`, `--fg2`, `--muted`, `--line`, `--line2`, `--accent`, `--accent-tint`, `--accent-line`, `--accent-ink`,
  `--info-bg`) replace the house ones in the light block, the dark block and print, and its chart colours replace `--c1`, `--c2`, ... from the first slot;
  the status, heat and remaining chart colours stay the house ones, and the page's `@accent` is not used. Only `#rrggbb` reaches the stylesheet: a
  theme that holds anything else is refused by the renderer (it throws), and one built by `parseTheme` cannot. The `<style>` under `artifact` is the full
  page's, as ever, and a page rendered without a theme is the house page byte for byte. `ParseOptions.themed` makes the parser warn about `@accent` as
  above.
- Code blocks (§4.9, D84). A fence is `<pre class="code" tabindex="0" role="region" aria-label="…">` holding one `<code>`, with
  `data-lang` when it has a language. A highlighted fence holds, inside that `<code>`, the fence's text as text nodes and
  `<span class="tk-K">` runs, K one of `kw` (keyword), `str` (string), `num` (number), `cm` (comment), `fn` (a called or declared
  name), `ty` (a type, key or attribute name), `op` (operator), `pn` (punctuation), `add`, `del` (an added or removed line of a
  diff) and `hd` (a diff's file and hunk headers, a TOML table, a Lede heading). A span carries that one class and no other
  attribute, never holds a line break, and nests in one case only: a diff's `add` or `del` line holds its sign as an `op` span,
  and a context line's leading space is a `pn` span, which is the diff's two-character gutter. A numbered fence (`lines`) has the
  class `code nums` (and `g3` to `g6` when its last line number has three to six digits), and each of its lines is a
  `<span class="ln">` with the line breaks as text between them; the numbers are CSS counters in generated content, so they are
  neither in the text nor in a selection. Nothing else is emitted: the security corpus (D49) runs every payload through a fence of
  every listed language, and its audit refuses any other element, class or attribute inside a code block. The text of the
  `<code>` (its `textContent`) is the fence's text exactly, highlighted, numbered or neither. The colours are seven custom
  properties, `--tk-kw`, `--tk-str`, `--tk-num`, `--tk-cm`, `--tk-fn`, `--tk-ty` and `--tk-op` (`SYNTAX_COLOURS` in
  `@lede-lang/core`), in the light block, the dark block and print, each at least 4.5:1 on the page and card of every palette;
  punctuation is `--fg2`, and an added or removed line is `--good` or `--bad` on its own tint across the whole line. The
  declarations and the rules are written only into the stylesheet of a page that has a highlighted or numbered fence (the
  incremental form adds them when the first one arrives, an open fence included), so a page with no fence, or with fences in no
  listed language and no `lines`, has the `<main>` and the `<style>` it had before D84, byte for byte. The class names and the
  `ln` line are the contract; the scanner behind them may be replaced.
- A page of tabs (§4.21, D85) is the manifest's masthead and lead, a `<nav class="tabbar">` of links and one `<section class="doc part
  pN">` per part, switched by `:target` and `:has()` with no script. Its stylesheet is the house one for the union of what the parts draw,
  plus the tab rules, which name panels by index only. A page with no tab line has the `<main>` and `<style>` it had before D85, byte for
  byte.
- Light and dark themes from CSS custom properties; `prefers-color-scheme` plus
  `data-theme="light|dark"` on `<html>` to override. Print uses the light tokens whatever the device or `@theme` says (paper is
  white), keeps a figure, card, note, quote or table row on one page where it fits, wraps code lines and table cells, opens every
  `<details>` but a chart's data table, which it leaves out, and asks the browser to print chips and chart colours as drawn.
- Usable at 360px wide without page-level horizontal scroll. Charts ship a narrow variant, and a chart that fills a dashboard's column is
  drawn for its width (820 units, against 640 in the 46rem column), so its text is the size of the page's;
  wide tables and diagrams scroll inside their own box.
- Every SVG has `role="img"` with `<title>` and `<desc>` (charts describe range and extremes;
  diagrams list groups and edges); every chart also carries its data as a table in
  `<details>`. Table headers use `<th scope>`. A diagram's `<desc>` names its nodes with their kinds and sub labels, its groups, its edges with
  their labels, and any node with no edge; a sequence's names its messages, notes and `alt`/`opt` frames in order.
- Colour is not the only cue (D94). The second and later lines of a line chart are dashed, each its own way, on the chart and in its legend;
  bars and slices carry a legend and the data table. Under forced colours (Windows high contrast) chips, bars and marks keep their outlines.
- Every box that can scroll sideways (tables, diagrams, code blocks, chart data) takes keyboard
  focus (`tabindex="0"`) and has an accessible name.
- The package also exposes an incremental form, `createIncremental(meta, data, opts)`, that takes the blocks of a
  `LedeStream` (§6) as they become final and returns DOM operations carrying the HTML of the unit each one touches; after
  the stream ends, the markup it has built equals the `<main>` that `render()` writes for the whole document, and it carries
  no script. The layout class is decided as the blocks arrive: `@width wide` is a dashboard from the first block, and otherwise
  the page becomes one at the first block a dashboard has, unless a section of prose, the prose layout or `@width narrow` came first;
  a `dash` operation sets the class of `<main>` (as `prose` does) and a `style` operation adds the dashboard rule. A `bar` operation carries the
  contents bar's HTML, or `''` for none, each time a section changes it; the host puts it after the masthead. A section of prose
  that arrives later takes the class off when the stream ends, and so does the settle. Question words (§4.18) stream as the controls `render()` draws, and so do the editor words (§4.19): `param`, `toggle`,
  `preset` and `template` are drawn when read, a `bucket` set is drawn again in place for each item line (the `bucket-update` of §6; its
  `bucket-seal` adds nothing, since every update drew it in full), and a `template` fence still open is drawn, with the text so far, in the open
  block the consumer reads. The page's stylesheet gains the controls' rules when the first field or `export` arrives and the editors' when
  the first editor word does. A `decision` (§4.20) is drawn when read and drawn again in place for each `NAME:` line (the `decision-update`
of §6; its `decision-seal` adds nothing), with the stylesheet gaining its rules when the first one arrives. An `export` lists the fields, the bucket items and the title read so far and is drawn again, in place,
  when a later field, item or the title changes what it lists. The `shell` option has no effect on this form, which draws the ordinary page. The layout engine for flow diagrams (elkjs) is loaded when the first flow diagram is laid
  out, and `setLayoutEngine(fn)` replaces it.
- `@lede-lang/stream` is the browser host of that form: `new LedeStreamView(container, options)` makes an `iframe` sandboxed with
  `allow-same-origin` only, whose document carries the policy above, and `write(chunk)`, `end()` and `reset()` apply the operations
  to it. `write` returns with every unit but a flow drawing on the page; `end` applies meta written after the first block (each
  reported to `onDiagnostic` as the viewer's warning `late-meta` `{key}`; the compiler reports none), settles the page against
  `render()` and resolves to the settle's report. Flow diagrams are laid out in a Web Worker started at the first one. The viewer is
  script and runs in the host page; the page it draws, like every page `render()` writes without `shell`, runs none. It takes no
  `allowRemote` and no `unsafeHtml`.

## 8. Versioning
The spec version is independent of package versions. 0.x minor versions may change grammar
with a migration note; once 1.0 ships, grammar changes follow an RFC process (to be published before 1.0).

## 9. Command line and diagnostics format (`@lede-lang/cli`)

The command is `lede`, the bin of the npm package `@lede-lang/cli` (Node 22.12+; it runs as compiled JavaScript). The library
packages are `@lede-lang/core` (parser) and `@lede-lang/html` (renderer). The three share one version (D48). On an older Node the command prints one line that names the version it needs and exits 70.

Limits (D94). A file past one is refused with a diagnostic or a one-line error, never read in part without saying so:

| What | Limit | Where it is said |
|---|---|---|
| a `.lede` source | 5 MiB | E `source-size` (§6) |
| a data file or a tab's part | 5 MiB | E `data-file`, E `tab-path` |
| nodes and edges of a flow diagram | 200, and §4.17's formula | E `diagram-size` |
| slices of a donut | 8 named, the rest as `Other` | W `chart-donut` |
| tabs on a page | 12 | E `tab-count` |
| one inlined image, and all of a page's | §9, Images | W `image-inline` |

Every file the command reads as text is UTF-8, with or without a byte order mark. One that is not (UTF-16, a legacy encoding, a binary file) is E
`encoding` with `detail {kind}`, `kind` one of `utf-16`, `binary` or `invalid`, and nothing is built from it, `--force` or not; a data file that is
not is E `data-file` with the same words. `--fix` leaves such a file alone.

`lede check FILE... [--json] [--fix [--dry-run]] [--artifact] [--image-max=SIZE] [--link-images] [--external [--allow=HOST,...]] [--theme TOKENS [--theme-strict]] [--icons DIR] [--pack FILE]` prints every diagnostic and exits 1 if any is an error, 0 otherwise (2 for
a usage error or a missing file). Without `--json`, its last line, on stderr, is `ok` only when no file had a diagnostic of either
severity; otherwise it is the counts summed over every file: `1 warning(s)`, `2 error(s)` or `1 error(s), 2 warning(s)`. A warning leaves
the exit code at 0 but never gets `ok`: read the diagnostics above that line, since the exit code does not carry them. With `--json` there
is no such line. `--artifact` adds the artifact checks (below) to the report; they are warnings, so the exit code is unchanged and the
last line is their count, never `ok`. `--external` adds the external check (below), whose findings are warnings that exit 1 all the same. `lede --help` lists every command and flag.

`check --external` (D80) reports what a page would give away if it left the building. It is a pass over the source text, line by line, and not over the
parsed blocks: prose, meta lines, code fences, `data` rows, table rows and diagram lines are all read the same, because a reader sees all of them. Each
finding is W `external` with `detail {kind, text}`, at the line and column of its first character; `text` is what was written, except
that a credential keeps only its first four characters and its length (`AKIA... (20 characters)`), in the message, the JSON and a repair line alike,
whether it is a `key` finding or sits inside a longer one (a URL with `?key=AKIA...`). Under `--external` the same masking applies to every other
diagnostic's message and to every string in its `detail` (W `meta-url` quoting such a URL, E `data-row-width` quoting a row), and to the
notes of the other `--fix` repairs, a credential quoted cut short included. Every echoed source line that holds one (under any diagnostic, or as the
old side of a `--dry-run` diff) is cut where the key starts, a line inside a private key block at its start, so a CI log never holds a credential
whole. `kind` is one of:

- `url`: an `http://`, `https://`, `ftp://` or `s3://` reference, or one that starts `www.`, with its path and query. A URL ends at white space, `<`,
  `>`, a quote, `,`, `;` or `|`, and sentence or link punctuation at its end is not part of it (a closing `)` or `]` is, if the URL opened one).
  `https://<host>/x`, `http://$HOST/x` and `https://{tenant}.<domain>/` name nothing and are not findings.
- `ip`: an IPv4 address (four canonical decimal octets) or an IPv6 literal, with a prefix length if one follows (`10.0.0.0/8`, `fd00::/8`). The
  documentation ranges 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 and 2001:db8::/32 are not findings. An IPv6 literal needs eight groups or a `::`,
  and a digit, so a time (`12:30:45`) and `Foo::bar` are not addresses; four-part version numbers such as `1.2.3.4` cannot be told from an address and are.
- `host`: a dotted name whose last label is `com`, `net`, `org`, `edu`, `gov`, `mil`, `io`, `dev`, `app`, `ai`, `co`, `cloud`, `biz`, `us`,
  `uk`, `eu`, `de`, `internal`, `local`, `corp`, `lan` or `intra`, and whose label before it has a letter (so `1.2.3.dev` is a version). The last label is
  compared in any case when it is one of the internal five or the name has three labels or more (`DB.CORP.INTERNAL`, `API.ACME.COM`, `Prod.Corp.Local`);
  a two-label name with a public suffix needs that suffix in lower case, so `ASP.NET` and `System.Net` are not hosts; a name that opens a run with a single dot (`.env.local`) is a dot file, and one followed at once by `(`
  (`log.info(`) is a call. File names (`chart.png`, `main.py`, `node.js`), `e.g.`, `i.e.` and numbers (`10.5 ms`, `v0.2.1`) are not hosts.
- `account`: a 12-digit AWS account id on its own (not part of a longer number, not a time stamp `YYYYMMDDhhmm`, not ending in five zeros), an ARN
  (`arn:aws...`), an Azure subscription GUID that follows the word `subscription` within 40 characters, and a 10 to 13 digit GCP project number that follows
  the word `project` (`project number: 1234567890`, `projects/1234567890`).
- `key`: an AWS access key id (`AKIA` or `ASIA` and 16 more), a GitHub token (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`), a Slack token
  (`xox?-`), a Stripe live key (`sk_live_`, `rk_live_`), an Anthropic key (`sk-ant-`), an OpenAI key (`sk-` and 20 or more characters that mix digits and both
  cases), a JWT, a PEM private key header (`-----BEGIN ... PRIVATE KEY-----`), and a run of 32 or more hex or base64 characters that follows `key`, `secret`,
  `token` or `password` (and the rest of that word: `aws_secret_access_key = ...`) after a separator, if it is hex or mixes digits and both cases.
  For a PEM header the finding's `text` is the header line, and its span runs on to the matching `-----END ... PRIVATE KEY-----` line, if there is one.
- `email`: `local@domain` with a dotted domain whose last label is letters.

Names that RFC 2606 reserves for documentation are never findings, in any kind: `example.com`, `example.org`, `example.net` and every name under them, and
names ending `.example`, `.test` or `.invalid`; an address in a documentation range likewise. Where two findings overlap (a host inside a URL, a host inside
an email address, a key inside a URL) the longer span is the one finding, and for equal spans `key`, then `url`, `email`, `account`, `ip` and `host`. The
scan is a set of heuristics with a short list of host suffixes, and is no substitute for a secret scanner: it errs towards reporting a name a writer can
list with `--allow`.

`--allow=HOST[,HOST...]` leaves host names and IP literals alone, along with the URLs on them. A name is compared whole and in lower case (`docs.acme.io`
does not allow `a.docs.acme.io`); the flag may repeat. A URL that carries credentials (`user:pw@host`) is reported whatever its host, a key or an email
address inside an allowed URL is still reported, and an email address is not a host name, so `--allow` does not exempt one. `--allow` with no list, or
without `--external`, is a usage error.

Any finding makes the exit code 1, as an error would, so the check can gate a publish step; the last line without `--json` counts the findings with the other
warnings (`3 warning(s)`), and is `ok` only when there are none. With `--json` the findings are records in the same array as the other diagnostics.
`check --external --fix` makes the repairs below first and then replaces each finding's span with its placeholder, `<url>`, `<ip>`, `<host>`, `<account>`,
`<key>` or `<email>`, in the same write, and prints one line per replacement, `FILE:LINE: fixed [external] replaced url https://... with <url>` (a long text
is cut); a PEM block is replaced with its line breaks kept, so the line count never changes. The result never has more errors than the text it
redacts: where a placeholder would break a line (a diagram node id, a `choose` option that would repeat another) the finding takes an
identifier-safe one instead, `host-1`, `ip-2` and so on, numbered per distinct text so two references to one host stay one node (a number the page
already uses is skipped). A finding no placeholder can replace without a new error (the file named by `data x < FILE`) is left as written, with a line
`FILE:LINE: not fixed [external] host left as written: ...`, and stays a finding, so the exit code is 1. `--dry-run` previews as for the
other repairs, and its exit code is that of the file as written. Replacements are not marked a guess. Reading the result finds nothing more than the
findings it left. `lede build`
does not read `--external` and never changes the text: redaction is an edit to the source, made once and reviewed, not a transform at build time.

`lede build FILE [-o OUT] [--force] [--unsafe-html] [--allow-remote] [--artifact] [--shell] [--image-max=SIZE] [--link-images] [--theme TOKENS [--theme-strict]] [--icons DIR] [--pack FILE]` compiles the first FILE to one page. Diagnostics go to stderr as
for `check`. With `-o` the page is written to OUT and a size line goes to stderr; without it the page goes to stdout. `-o=OUT` is the same as `-o OUT`; `-o` with
no name after it, or with another option after it, is a usage error, and so is a second `-o`. OUT must not be the same file as any FILE (a symlink or hard link to it
counts, and OUT need not exist yet): `lede` refuses with exit 2 instead of turning the source into HTML. A document with
an error is not written and exits 1, unless `--force`, which renders it anyway and exits 0. `--unsafe-html` keeps `html` blocks
unsanitized (§4.10); `--help` marks it for local files only, but nothing checks that. `--allow-remote` lets images load from remote
URLs (§4.16), in `image` blocks and as `<img>` in `html` blocks. Links render the same with or without it. It adds `https:`, and only
`https:`, to the page CSP's `img-src`, so an `http:` image is written into the page and the browser then blocks it. `--artifact` writes
only `<title>`, the page's `<style>` and its `<main>`, in that order: no doctype, `html`, `head` or `body`, and no `meta` tags or CSP. The
Claude Artifact tool wraps a file in a page of its own and sets those itself. The style and the main are the full page's, byte for byte, so
the light and dark tokens, the `data-theme` override and the zero-script output are the same; only the shell differs. `--artifact` also runs
the artifact checks: each `image` whose source is a local path (§4.16: relative, or starting with `/`) gets W `artifact-image` with
`detail {src, kind}` (`kind` is `local`), because the Artifact host serves the page from its own origin and has no copy of the file; the fix is a `data:` URI or an
uploaded asset. The check runs after the images are inlined (below), so it names only the paths that are still paths: those that could not be inlined, or all of
them under `--link-images`. `check --artifact` runs the same checks and nothing else new, so an agent can see them before building. A `data:` or
remote source raises nothing new. `--shell` adds the interaction shell (§7) to a page that has at least one field (`ask`, `choose`, `confirm`, `param`, `toggle`, `bucket`
or `template`) and an `export` line (`export json`, `export markdown` or `export prompt`); any other page is built as without the flag,
and stderr says so. With `--artifact` the data block and runtime follow `<main>` and the
meta tags are still omitted, so the Artifact host's own policy decides whether the runtime runs. `--shell` with `--unsafe-html` is a
usage error: raw `html` could plant its own controls and data block. Exit codes for every
command: 0 on success; 1 for `build` on errors without `--force` and for `check` on errors or, with `--external`, on any finding; 2 for a usage error (no command, an
unknown command, no FILE, an option no command knows, `-o` without a name, `--image-max` without a size, `--icons` without a folder, given twice or naming something that is not a folder, `--pack` without a file, given twice or naming a file that is not a pack, `--allow` without a list or without `--external`, `--theme` without a file or given twice, `--theme-strict` without
`--theme`, a tokens file that cannot be used (below), `--shell` with `--unsafe-html`, OUT the same file as a FILE, `-` misused as
below) or a FILE that is missing or is a directory; 70 for an internal error, such as OUT not being writable or its directory missing. An exit-70 failure
prints one line to stderr, `lede: MESSAGE`; with the environment variable `LEDE_DEBUG` set it prints the stack as well.
An option that no command knows (`--shel`, `-x`) is a usage error: stderr gets `lede: unknown option --shel; did you mean --shell?` (the
suggestion is there when a known flag is within two edits of it) and then the usage, so a typo never builds a different page without saying so. A flag that
some other command knows is still ignored: `lede watch x.lede --json` is `lede watch x.lede`. Options go after the command (`lede --force build x.lede`
is a usage error that says so), and after `--` every word is a FILE, so `lede check -- -draft.lede` reads a file whose name starts with `-`. `--help`, `-h` or `help` prints the help to stdout and exits 0.

`FILE` may be `-` in `build`, `check` and `ast`: the document is read from stdin, so a page can be piped in without a temporary file. Diagnostics call it
`<stdin>`, which is also its key under `check --json`, and a `data x < file.csv` load resolves against the current directory, with the same confinement to that
directory's tree as for a file. `-` may be given once, and not with `watch`, `--fix` or `--dry-run`, which need a file to watch or to rewrite: each is a usage error
(exit 2). `build -` without `-o` writes the page to stdout as for a file. `lede version`, `lede --version` and `lede -V` print the version of the CLI package, one
line, to stdout and exit 0; `lede --help` lists them.

**Brand tokens (D80).** `--theme TOKENS` (`build`, `watch` and `check`; `ast` ignores it) gives the page an operator's palette. TOKENS is a path named by the
operator, so it is not confined to the document's directory; it must be a regular file of at most 64 KiB and is read as JSON and nothing else. A
file that is missing, not a regular file, over the limit, not JSON, or not a JSON object is a usage error (exit 2, `lede: --theme TOKENS: REASON`, with the path as given). The
object may hold `accent`, `light`, `dark`, `series` and no other key; each is optional, and a token the file leaves out keeps the house palette's value.
- `accent`: the brand accent for both themes. It colours links and labels, so it is also the `accent-ink` of each theme unless that theme names one.
- `light` and `dark`: tokens named as the CSS custom properties of §7 are (`bg`, `surface`, `fg`, `fg2`, `muted`, `line`, `line2`, `accent`, `accent-tint`,
  `accent-line`, `accent-ink`, `info-bg`). A theme's `accent` wins over the file's. The design's `tint` and `fg3` are `accent-tint` and `muted`; naming them
  is W `theme-key` with the real name suggested.
- `series`: one to eight chart colours, `--c1`, `--c2`, ... in that order; the slots after them keep the house colours.
- `fonts` is W `theme-key` (`reason` `unsupported`) and ignored: there are no font pairings to name. Any other key is W `theme-key`, ignored.

A value must be `#rgb` or `#rrggbb`, in either case (written to the page as lower-case `#rrggbb`). Anything else, alpha forms included, is E `theme-value`
`{key, value}` at the key, and the value is ignored; `key` is the path (`light.bg`, `series.0`) and `value` is the text as JSON, cut at 40 characters. Nothing from the file reaches the
stylesheet but a validated hex colour, so a value cannot carry markup, a URL or a declaration. Surfaces (`bg`, `surface`, `accent-tint`, `info-bg`) and
rules are taken as written. The text colours are held to WCAG 2.x AA on the surfaces they sit on, in each theme, with ratios rounded down to two decimals:
`fg` at 7:1 on `bg`, `surface`, `accent-tint` and `info-bg`, and at 4.5:1 on the five heat steps (heat cells carry `fg`); `fg2` at 4.5:1 on the four surfaces;
`muted` at 4.5:1 on `bg` and `surface`; `accent` and `accent-ink` at 4.5:1 on `bg`, `surface` and `accent-tint`; and each `series` colour at 3:1 on `bg` and
`surface`. The pages' later parts need no rule of their own, because they read these same tokens: the `info` pill and edge tone are `accent-ink` on
`accent-tint`, the `neutral` ones `fg2` on `info-bg`, and the decision card, the callout kinds and the facts row use `fg`, `fg2` and `muted` on `bg` and
`surface`. The `good`, `warn` and `bad` colours are the house's and the file cannot name them, but they are text too (a pill, a callout label, a kpi
delta): each is held to 4.5:1 on `bg`, `surface` and its own tint (`good-bg`, `warn-bg`, `bad-bg`, on which it is drawn as a chip), and moved like the
others when the file's surfaces leave it short, reported at the theme (`token` `good`, `warn` or `bad`). Only a moved one is written over the house value. The seven
syntax colours of highlighted code (§4.9; `token` `tk-kw`, `tk-str`, `tk-num`, `tk-cm`, `tk-fn`, `tk-ty` or `tk-op`) are the house's in the same way: each is held
to 4.5:1 on `bg` and `surface`, moved and reported like a status colour, and written only into a page that highlights or numbers a fence. A colour that fails is moved, not refused, which is the opposite of the rule for a page's `@accent` (§4.3) and on purpose: a writer's accent is one
colour in a page they wrote and is used whole or not at all; a house palette is a brand to be matched as closely as AA allows. It is moved in OKLCH lightness only:
hue and chroma are kept (chroma is reduced only where sRGB has no colour of that lightness with it), the lightness is searched by halving on each side of the
colour, and the nearer passing value is used, tested as the 8-bit colour that is written. The colour moved is reported as W `theme-adjusted`
`{token, theme, from, to, ratio, required, against}` at its key (at `accent`, or at the theme, when the colour came from the file's `accent` or was not in the file):
`token` is the custom property's name without `--` (`c3` for the third series colour), `theme` is `light` or `dark`, `ratio` is the lowest ratio the new colour has
among the checks it was held to, relative to what each needs, `required` the ratio that check needs and `against` the surface or heat step (`h1` to `h5`) it
was on; an `accent` that came from the file's own `accent` is reported once per theme, with its ink moving with it. If no lightness can make a colour read on the surfaces
the file chose (a mid-grey `bg`), the colour stays as written and E `theme-surface` `{token, theme, required, against}` says to change the surfaces. `--theme-strict`
makes each W `theme-adjusted` an error (the page is still built with the moved colours under `--force`). `--theme-strict` without `--theme` is a usage error.

Under `--theme`, a page's `@accent` is ignored, with W `theme-override` `{key}` (`key` is `accent`) on each `@accent` line, and no `accent-value` or `accent-contrast` is raised for it.
The tokens file's diagnostics have the file's name, with line and column in it, and are printed before the document's; `check --json` carries them under the
file's path as a key of its own. Errors in them count like errors in a document: `build` does not write the page (unless `--force`), `check` exits 1. `watch`
reads the file again for every build, so a save of the page picks up a new one; a change to the tokens file alone does not rebuild, and one that cannot be used is one line on stderr
while watching goes on. `--artifact` writes the same `<style>` as the full page. Without `--theme` the output is what it was.

**Local images (D80).** `build`, `watch` and `check` write each `image` block whose source is a local path (§4.16) into the page as a `data:` URI of
the file, so a page with pictures is one file. `ast` and the libraries leave the path as written. The path is read as a browser reads it (§4.16) and resolved
against the document's directory (the current directory for `-`), with the same confinement as a `data x < file.csv` load: a path that leaves the tree, as written or through a
symlink, is not read, and it is `outside` whether or not the file is there. The path is the file a browser would load: a `?query` or `#fragment` is dropped and percent escapes are decoded
(`my%20pic.png` is `my pic.png`). The type comes from the file's first bytes, never from its name: PNG, JPEG, GIF, WebP,
AVIF, or SVG, which is a file whose root element is `<svg`, after an optional byte order mark, white space, XML declaration or other processing instruction, comments and
`<!DOCTYPE …>`. It is written as `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/avif` or `image/svg+xml`, in base64, and the page policy is unchanged
(`img-src` already allows `data:`; an SVG loaded by `<img>` runs no script and loads nothing). The limits are 512 KiB for one file and eight times that for all the images
of a page, counted once for each place an image is used, in document order. `--image-max=SIZE` (or `--image-max SIZE`) sets the first: bytes, or a number
followed by `k` or `m` (1024 and 1024 squared) and optionally `b`, as `300k`, `2m` or `524288`; the second follows it. Zero or anything else is a usage error. `--link-images`
turns inlining off: every path stays as written, with no `image-inline` warning, and `--image-max` has no effect. An image that is not inlined keeps its path as written
and gets W `image-inline` at its line, with `detail {src, reason}`: `size` (the file is over `--image-max`), `page-size` (it would take the page past eight times that;
a later, smaller image may still fit), `type` (not one of the six types, or empty), `missing` (no such file, a folder, or a file that cannot be read) or `outside`. The warning
is printed like any other diagnostic by `build`, `watch` and `check`, and `check --json` carries it, so `check` and `build` agree on every page. `http(s)` sources are never
fetched, with or without `--allow-remote`, and a `data:` source passes through unchanged, as does a path that starts with `/` (a web-root URL,
§4.16), with no `image-inline` warning.

**Icons and packs (D91, D92).** `--icons DIR` (or `--icons=DIR`) names a folder of SVG icons of the user's own; `--pack FILE` names a
pack, a JSON file that describes one icon set. `build`, `watch` and `check` take both. Lede ships no icon and no pack and fetches
neither: an icon set whose owner gives no licence to redistribute it (the AWS Architecture Icons are one) is a download the user makes,
and its pack is published by whoever maintains it.

With `--icons` and no pack, in a flow diagram, a node whose kind is the name of an SVG file in the folder, at any depth (kind `queue`,
file `queue.svg`), takes that icon: the node's `icon` becomes a `data:image/svg+xml` URI of the file, and the renderer draws it,
unmodified and scaled uniformly to 32 units, above the node's name in place of the kind tag, on a white square of the same size (so a
line-drawn icon stays readable on a dark page). A group with `kind=NAME` (§4.17) takes `NAME.svg` the same way: the renderer draws it in
the group's top left corner, 24 units square (16 in a phone drawing), with the label beside it. A kind with no file is a kind tag as
before, with no warning. When two files give the same name, the first in path order is used. A file that is not an SVG file of at most
64 KiB is not drawn and gets W `diagram-icon` with `reason` `type`. A document names an icon and never a path, so it reads no file
outside the folder.

A pack is a JSON object in a regular file of at most 64 KiB:

```
{ "lede-pack": 1, "name": "cloud", "prefix": "cl-",
  "icons": [ { "prefix": "Svc_", "suffix": "_48", "strip": ["Acme-"] } ],
  "aliases": { "db": "managed-database" },
  "groups": { "cl-network": { "stroke": "#8C4FFF", "dash": "6 4", "icon": "Network_32" } } }
```

`lede-pack` is 1. `prefix` is a lowercase word that ends in a hyphen; the pack speaks for the kinds that start with it, and only for
those. Each `icons` rule names files: a file whose name, without `.svg`, starts with the rule's `prefix` and ends with its `suffix` is
the icon named by what lies between, after one leading `strip` word is dropped, in lower case (`Svc_Acme-Managed-Database_48.svg` is
`managed-database`); the first rule that takes a file names it. A node of kind `cl-NAME` takes the icon NAME, or the icon `aliases`
maps NAME to. `groups` lists the pack's group kinds: `stroke` (`#RRGGBB`, or `fg` for the page's text color) and `dash` (`none`, or up
to four numbers) set the group's `line`, which the renderer draws with square corners in place of the plain boundary, and `icon` is
the file, without `.svg`, of its corner icon. A pack holds names and line styles and nothing else: no path, no pattern, no markup
and nothing that runs, and a value outside these forms makes the file unusable (exit 2). The renderer checks `line` again and draws
only a hex color or `fg` and a dash pattern.

Under a pack, a node or group whose kind has the pack's prefix and no icon gets W `diagram-icon` at its diagram's line. For a node
`detail` is `{node, kind, reason}`, with `reason` `unknown` (no such name in the folder; the message offers near names) or `type`; for a
group it is `{group, kind, reason}`, with `unknown` (not one of the pack's group kinds; drawn as a plain group), `missing` (the folder
has no such file) or `type`. A group kind the pack lists without an `icon` gets none and no warning. `--pack` without `--icons` draws
the group lines, encodes no icon and reports only `unknown` group kinds. `check` reports the same warnings and encodes nothing. A page
built with neither option is the bytes it was before them. Sequence diagrams take no icon. The page policy is
unchanged (`img-src` already allows `data:`), and a page holds one copy of an icon for each drawing of a node that shows it.

**Pages of tabs (D85).** When FILE is a manifest (§4.21), `build`, `watch` and `check` read each part a tab line names as a `data x <
file.csv` load is read: relative to FILE's directory and confined to its tree, symlinks resolved on both sides, at most 5 MB. A part that
cannot be read is E `tab-path` `{path, kind}` on its tab line, `kind` `outside` (the path, as written or through a symlink, leaves the tree)
or `missing` (not there, or not readable), and nothing of it is read. Each part is checked as a page of its own, with the same flags
(local images inlined against its own directory, `--artifact`, `--external`, `--theme`), and its diagnostics, the tab codes of §4.21
among them, are reported under its own path (FILE's directory joined with the path as written): after FILE's in text, and as keys of their
own under `check --json`. An error in any part counts as an error of the page: `build` does not write it (unless `--force`) and `check`
exits 1. `build` prints one line per tab on stderr, `FILE: tab LABEL < PATH #HASH`, HASH the first 12 hex digits of the SHA-256 of the
part's bytes, which is what a pin (§4.21) is taken from. `check --fix` rewrites FILE only; a part is repaired by checking it. `watch`
rebuilds on a change to FILE or to any part the last build read. `ast` prints the manifest alone and reads no part. `--shell` adds
nothing to a page of tabs, and stderr says so (`FILE: --shell had no effect: a page of tabs does not take the shell yet`).

`lede watch FILE [-o OUT] [--theme TOKENS [--theme-strict]] [--icons DIR] [--pack FILE]` builds FILE to OUT, or to `NAME.html` beside `NAME.lede`, then rebuilds on every change until stopped. It always
renders as if `--force` were given, and honours `--unsafe-html`, `--allow-remote`, `--shell`, `--image-max`, `--link-images`, `--icons`, `--pack`, `--theme` and `--theme-strict`; a change to an image file
does not rebuild, only a change to FILE (or, for a manifest, to one of its parts) does. With `--shell`, the note that the flag had no
effect is printed on the first build it holds for, and again only if a page that took the shell stops doing so; it is not repeated on every save. It watches FILE's
directory and picks FILE's events by name, so an editor's save that writes a temporary file and renames it over FILE is seen like an in-place write. Only the first
build is fatal (exit 70, as for `build`). After that nothing ends the process but a signal: if FILE is deleted, stderr gets `lede: FILE is gone; waiting for it to
come back` once and the page is rebuilt when FILE reappears, and any other failed rebuild (FILE unreadable, OUT no longer writable) prints one line, `lede: MESSAGE`,
and watching goes on. A change that lands during a build causes one more build after it. `lede ast FILE` prints the parsed document,
diagnostics included, as JSON on stdout and exits 0 even when the document has errors. A `diagram` block in it has `"dirExplicit": true`
when the writer gave a valid `dir=` (§4.17) and no such key otherwise.

`--json` prints one object keyed by file path; each value is an array of diagnostics:

```json
{ "page.lede": [ { "severity": "error", "code": "data-row-width", "message": "row ... has 5 fields; t has 4 columns (...)",
                   "line": 12, "col": 40, "detail": { "fields": 5, "want": 4, "name": "t" } } ] }
```

`severity` is `error` or `warning`; `line` and `col` are 1-based; `code` is stable and `message` is not (§4). The messages of
the common codes end with what to write instead (`...; put a cell that contains , in double quotes`, `...; did you mean
delay ms?`). `detail` is optional and machine-readable. Codes the fixer reads carry it: `unknown-column` `{column, columns}`,
`data-row-width` `{fields, want, name}`, `csv-thousands` `{fields, want, name}` (`fields` counted before the merge),
`name-clash` `{diagram}` (a diagram named like a data set; a clash with a bucket set carries `{bucket}` instead, and a clash that involves a decision (§4.20), whichever is declared first, carries
`{decision}`; `--fix` leaves both), and `edge-tone` `{value, allowed}` (§4.17; `--fix` leaves it). The question-word codes (§4.18) carry `detail` too (`choose-options` has `{count, empty, reserved}`, or `{kind, option, char}` with
`kind` `control` when an option holds a C0 control character other than tab), and so do the editor-word codes (§4.19): `param-range` `{value, min, max,
step, rule}` (`rule` is `order`, `step`, `range`, `grid`, `grid-max` or `count`), `toggle-needs` `{name, needs, toggles}`, `bucket-names`
`{count, empty, dup, reserved}`, `bucket-unknown` `{bucket, buckets}`, `bucket-item` `{name}`, `bucket-dup-item` `{text, first}`,
`bucket-empty` `{name}`, `template-fence` `{name}`, `template-slot` `{slot, fields}`, `template-empty` `{name}`, `preset-key`
`{key, fields}` and `preset-value` `{key, value, kind}`; so do the decision codes (§4.20): E `decision-syntax` `{word}` (`word` is `decision`, `option`,
`question`, `role` or `line`), E `decision-ref` `{name}` for a `NAME:` line of a decision that was never declared, `{name, first}` for a second
`decision` of the same name and `{name, id, first}` for an option id used twice, W `decision-status` `{kind, value}` (`kind` is `status` or
`verdict`) and W `decision-option`, which has none (as `diagram-option` and `chart-option` have none); `export-format` `{format}` now names `prompt` too. So does `accent-contrast` (§4.3) `{accent, theme, ratio, required, against}`:
`theme` is `light` or `dark`, `ratio` is the lowest contrast found rounded down to two decimals, `required` is `4.5`, and `against` names
the surface (`bg`, `surface` or `accent-tint`). So does `external` (above) `{kind, text}`. So does `status-value` (§4.3) `{word, tone, allowed}`: the entry as written, with `allowed`
the five tones. So does `note-kind` (§4.7) `{word, use}`. So does `meta-url` (§4.3) `{key, value, kind}`: `key` is `image` or `canonical`,
`value` the text as written and `kind` one of `relative`, `data`, `scheme` or `invalid`. So does `artifact-image` `{src, kind}`: `src` is the image path as written and `kind` is
`local`. So does `image-inline` `{src, reason}`: `src` is the path as written and `reason` is `size`, `page-size`, `type`, `missing` or `outside`. So does `diagram-icon` `{node, kind, reason}`: the node's id, its kind as written and `unknown` or `type`; for a group it is `{group, kind, reason}`, with the group's id and `unknown`, `missing` or `type` (§9, Icons and packs). The brand-token codes carry it too:
`theme-value` `{key, value}`, `theme-key` `{key}` (`fonts` also has `reason`), `theme-adjusted` `{token, theme, from, to, ratio, required, against}`, `theme-surface`
`{token, theme, required, against}` and `theme-override` `{key}`. So do the codes of D94: `meta-value` (§4.3) `{key, value, allowed}` (no `allowed` for `lang`), `diagram-size` (§4.17) `{name, what, count, max}`,
`source-size` (§6) `{max}` and `encoding` (above) `{kind}`; `grid-option` and `markdown-table` have none. So does `heading-skip` (§4.4) `{from, to}`: the level of the heading before and of this one, as written (`--fix` leaves it). So does the error
form of `data-redefined` (§4.11) `{name, columns, redefined}`; the warning of the same code has none. The tab codes (§4.21) carry it:
`tab-trailing` `{first}`, `tab-duplicate` `{path}`, `tab-count` `{count, max}`, `tab-path` `{path, kind}`, `tab-stale` `{path, pinned,
actual}`, `tab-nested` `{path}`, `tab-part-meta` `{key, part}` and `tab-field-clash` `{name, other}`.
`chart-donut` (§4.12) carries `{kind: "value", row, column, value}` for the error (the row as 1-based among the data's rows, the column
and the cell as written) and `{kind: "folded", folded}` for the warning (the number of rows summed into `Other`); `kpi-spark` (§4.15)
carries `{data, column}` as written after `spark=`; for a second `spark=` on a tile `data` is empty and `column` is the field as written. `--fix` leaves both.
New keys may be added; existing ones are not removed or retyped within 0.x.

`--fix` rewrites each file to repair mechanical slips and prints one line per repair. It repairs:
- a `####` or deeper heading (to `###`);
- an `x=`/`y=` column name that is the unique prefix of a column; a stray word after a column name in `x=`, `y=` or
  `focus=` (`y=customers sort`: the column is quoted, and the word is then reported as an ignored option);
- a diagram named like a data set (renamed `NAME-flow` with its body lines);
- in a `data` row or inline `table =` row (not a pipe row, `NAME: a | b` or `: a | b`, which has nothing to repair: nothing in it is
  split at `,` or `;`, and a wrong field count is left for the writer): an unquoted `,` inside a cell, an unquoted `;` inside a cell (the text either
  side of it rejoins, whether the `;` left a lone fragment or two short rows), and a header cell split at a thousands comma;
- a number the parser already read across an unquoted thousands comma (W `csv-thousands`; the number is quoted);
- `kpi L | 74 of 120 | 61.7% | bar` (W `kpi-bar` with a plain unsigned percent in the change field): the two fields swap;
- any other `kpi` line whose `bar` the compiler could not draw (`kpi L | ~75% | roughly three-quarters | bar`, a signed change, a
  reference value out of range): the `bar` field is dropped. Marked a guess: the page does not change, because no bar was drawn, but
  the writer may have wanted one and should give the value as a percent from 0 to 100;
- `grid N` followed by exactly N `###` sections (W `grid-unfilled`): the line becomes `cards`;
- a name on an inline table (`table vendors = ...`, W `table-option`): the word is dropped, unless another keyword line
  uses it or it is a table option name (`table bar = ...`).

A comma repair tries every run of neighbouring fields as the one cell. It drops a run that would put a non-number into a column
whose other well-formed rows are all numbers, that glues a bare number to text with `, ` (`then fixed, 3`), or that glues two
bare numbers that are not a thousands group (`8,5`); of the rest it
takes the first that reads as prose (a field with spaces, then one starting in lower case or with a digit), else the only one,
else the only one that leaves the row's first cell alone, else nothing. A `;` repair is likewise not made when it would put text
in a numeric column or glue a bare number to text (`3; Bo`). A repair that chooses between readings is marked "a guess": the `,` and `;` row repairs, the header repair,
the kpi swap, the stray-word split (the writer may have meant a column that does not exist) and `grid` to `cards` (cards choose
their own columns, so the grid's column count is not kept). Rules: a repair never changes the line count; it never touches a header row except to rejoin a split cell; each repair is
checked on its own and made only when it leaves fewer errors, or as many errors and fewer warnings; missing data is never invented.
`--dry-run` (with `--fix`) prints the changed lines as `-`/`+` pairs and writes nothing; its exit code is `check`'s on the file as written.

## Appendix A. Changes from the prototype (the original Python `lede.py`, not part of this repo)
- Keyword lines that fail to parse are errors instead of silently becoming prose; `\` escapes.
- `name:` diagram lines only bind to declared diagrams, and `x: a -> b` for an undeclared `x`
  is an error rather than prose.
- Added: `image`, `grid`, `data +=`, inline `table =`, kpi references, `hbar`, `stack`, `labels`,
  `unit`, `focus`, task lists, quote attribution, sequence diagrams, nested groups, edges to
  groups, `-->`/`<->`, fan-out, ```` ```=html ```` fences, HTML sanitizing, CSV quoting rules.
- Layout moved from Graphviz to elkjs (no native dependency; runs in the browser).

## Appendix B. Changes made after the Phase 0 benchmark (draft → 0.1)
Measured on 80 cold-model outputs (`bench/results/c-diagnostics-v0.1.json`):
- **Column names with spaces** (15 of 20 errors): `y=open bugs` now reads the whole name;
  matching is case-insensitive (§2, §4.13).
- **Unquoted thousands separators** in rows: repaired with a warning when unambiguous (§4.11).
- **Edges to groups** (`prodvpc -> tgw` with `prodvpc` a group): now allowed (§4.17).

## Appendix C. Changes after the visual judging round (0.1 → 0.1 + renderer round 2)
The blind judge preferred hand-written HTML in most pairs (report §5). Grammar additions:
`!!!` critical callouts and chart `target=`. Renderer changes (no syntax): status pills, bar
value labels when they fit, point markers on short lines, step-numbered ordered lists, chart and
diagram cards, diagram direction chosen to fit the desktop column, and two fixes (bars below a
raised `min=`; colliding first x-axis labels).

## Appendix D. Spike additions (2026-10)
Status: **spike**, on the `spike/renderer-parity` line. Three additions, chosen as the smallest
syntax that closes gaps found when comparing Lede pages with hand-written HTML. They follow the design rules in §1: one line
is one block, no nesting, no closing lines outside the one sequence-diagram exception below,
indentation never matters, and a malformed line is an error with a fix hint. Every new AST field is
optional and is **omitted** (not `null`, not `[]`) when unused, so documents that do not use these
features parse to exactly the AST they had before. Conformance cases 18 to 21 and errors e07 to e09
are normative.

### D.1 Chart event markers: `mark=`
```
chart line uptime y=rate target="99.9 SLO" mark="W2 deploy v2" mark="Week 3 incident"
```
`mark="CATEGORY label"` marks one x category with a short label. It follows `target="N label"`:
the quoted value starts with the thing being pointed at, then the label. The option repeats; each
occurrence is one marker, kept in source order.
- **Matching.** CATEGORY is a value of the chart's x column, compared exactly (case-sensitive,
  spaces significant). The longest category that is a prefix of the quoted value and is followed by
  a space or the end of the value wins, so `Week 3` beats `Week`, and `W1` never matches `W10 x`.
  The rest, trimmed, is the label and may be empty (`mark=W10`, a bare tick).
- **When.** Checked at the `chart` line against the rows declared so far (declare before use, §1.3);
  rows added later with `data +=` do not rescue an unknown category.
- **Kinds.** `line`, `area`, `bar`. On `hbar` the option is ignored with W `chart-option`.
- **AST.** `ChartBlock.marks?: { x: string; label: string }[]`, where `x` is the category exactly as
  it is spelled in the data. Absent when there are no valid markers.
- **Errors.** E `chart-mark`: no category of the x column starts the value (the message lists the
  first eight categories and says to quote `mark="CATEGORY label"`). The chart is still emitted
  with its valid markers.

### D.2 Sequence diagrams: `alt` / `opt` / `else` / `end`
```
login: alt "password ok"
login: app --> browser : 302 + cookie
login: else "bad password"
login: app --> browser : 401
login: end
login: opt remember me
login: app -> browser : long cookie
login: end
```
Statements in a `sequence` diagram only:

| Line | Meaning |
|---|---|
| `NAME: alt COND` | opens a block; the first branch is labeled COND |
| `NAME: opt COND` | opens a block with a single branch |
| `NAME: else [COND]` | starts the next branch of the open `alt` (COND optional) |
| `NAME: end` | closes the open block |

COND is a quoted string (`""` and `\"` escape as in §2) or the rest of the line, unquoted. Blocks
are **flat**: at most one is open at a time, and `alt`/`opt` while one is open is an error. The
statements may be interleaved with other blocks like any diagram line. Messages and notes between the
opener and `end` belong to the open branch.
- **Reserved words.** In sequence diagrams `alt`, `opt`, `else` and `end` at the start of a
  statement are block keywords, as `note` and `group` already are. A participant may still be
  *named* one of them in messages (`alt -> end : x` is an edge) but not declared (`end "Closer"`
  is no longer a node). **This is the only change to the meaning of input that was valid before
  Appendix D**, apart from D.3. Flow diagrams are unchanged: `flow: end "Done"` is still a node.
- **AST.** `DiagramBlock.frames?: DiagramFrame[]`, present only on a sequence diagram that has at
  least one block, in source order, never overlapping. Positions are indexes into `edges` taken when
  the line was read, as `DiagramNote.after` is; ranges are half-open.
  ```ts
  interface DiagramFrame {
    kind: 'alt' | 'opt';
    branches: { label: string; from: number; to: number | null; line: number }[]; // opt: exactly one
    from: number; to: number | null;   // edges[from .. to) are inside the block
    line: number; endLine: number | null;
  }
  ```
  `to` and `endLine` (and the last branch's `to`) are `null` while the block is open (streaming) or
  never closed. A renderer treats `null` as "through the last message".
- **Errors** (all E, all with a fix hint in the message):
  - `diagram-block-unclosed`: a block is still open at the end of the document (reported at its
    opening line; fix: add `NAME: end`).
  - `diagram-block-stray`: `end` or `else` with no block open, or `else` inside an `opt`.
  - `diagram-block-nested`: `alt`/`opt` while a block is open. The nested opener and its matching
    `end` are ignored (no frame, no second error), so one mistake gives one error.
  - `diagram-block-syntax`: `alt`/`opt` with no condition (the block is still opened).
  - W `diagram-block-syntax`: text after `end` (ignored).
- A snapshot of a partial document (§6) taken inside a block has `to: null` and the
  `diagram-block-unclosed` error; live previews should not show diagnostics for it.

### D.3 Sub-list items: `-- `
```
1. Roll back
-- check the canary
-- 1. drain traffic
2. Verify
```
`--`, a space, then text is a sub-item of the closest top-level item above it in the same list.
After the `--`, an optional `N.` or `N)` makes the sub-item *numbered*, and an optional `[ ]` or
`[x]` makes it a task. Whether the parent is bulleted, numbered or a task does not matter, and
sub-items do not interrupt the list (`1.` `--` `2.` is one list).
- **One level.** Sub-items cannot have sub-items. `---` is a rule (§4.8) and `--- text` stays a
  paragraph. `--text` (no space) and a bare `--` stay prose. `1.5 million` after `-- ` is text, not
  a number (a number needs the `.` or `)` followed by a space).
- **Escape.** `\-- text` is prose, as with any escape (§4.2). `> -- Name` quote attribution is
  unchanged.
- **AST.** Sub-items stay in the parent list's flat `items`, directly after their parent, so a
  renderer that knows nothing of them shows a flat list. A sub-item has `level: 2` and
  `ordered: boolean`; top-level items have neither key. The sub-list of an item is the run of
  consecutive `level: 2` items after it; its numbering (if the first one is `ordered`) starts at 1
  and the written number is not kept; a run that mixes `-- ` and `-- 1.` markers is one sub-list
  whose kind is the first item's.
- **Errors.** E `list-sub-orphan`: a `-- ` line with no list directly above it (after a paragraph,
  a blank line or any other block). It becomes a top-level bullet so rendering continues. Fix: put
  a `- item` or `1. item` line above it, or escape the line with `\`.
- **Compatibility.** A line that begins `-- ` followed by text used to be a paragraph line. That
  is the second change of meaning in this appendix. Searched for it: no benchmark output
  (`bench/gen`), example, prototype page, report or earlier conformance case used one.

### D.4 What changed for existing input
Exactly two meanings changed for input that parsed before: the reserved words in sequence diagrams
(D.2) and `-- text` lines (D.3). Nothing else: no existing diagnostic code, severity or position
changed, and the 40 original tests pass unedited. The model-facing text for these
additions is proposed in `packages/core/test/fixtures/model-spec-grammar-delta.md` (+86 tokens), and the
exact AST shapes for renderers are pinned by the conformance cases.

## Appendix E. Renderer-parity additions (2026-10, grammar v0.3)
Status: **spike**, second renderer-parity spike (D29). Same rules as
Appendix D: every new AST field is optional and **omitted** when unused, so documents that do not use
these features parse to exactly the AST they had before. Conformance cases 22 to 24 and errors e10 to
e12 are normative.

```
table-opt  = … | "heat" | "heat=" cols | "bar=" cols ;
edge-arrow = "->" | "-->" | "<->" | "-x-" | "-x->" ;
```

### E.1 Table `heat` and `bar=`
- `table DATA heat` tints every numeric column by rank; `heat=col,col` limits it to those columns.
  AST: `heat: true` or `heat: ["col", …]` on the table block.
- `table DATA bar=col,col` draws a proportional bar on a track beside the numbers of those columns (D79; before 0.2.4 the bar
  sat behind the number).
- A table's last row whose first cell is Total, Totals, Subtotal, Grand total, Sum or Overall (three rows or more) is its total
  row: it is ruled off, stays last through `sort=` and `limit=`, and takes no `heat` tint or bar. A cell that is one bold or
  italic number (`**5870**`) is read as that number by `heat`, `bar=`, `target=`, `sort=` and column alignment (D79).
  AST: `bars: ["col", …]`. Both options work on inline tables (`table heat = a,b; …`).
- **Errors.** E `unknown-column`: a named column does not exist (the table is not emitted).
  W `table-option`: a named column is not numeric; it is ignored, and the option is omitted if no
  column remains.

### E.2 Blocked edges: `-x-` and `-x->`
`a -x- b : label` and `a -x-> b : label` declare an edge that must not exist (a forbidden path).
AST: an edge with `style: "blocked"` and `both: false`; chains and fan-out work as for `->`. `-x-`
needs a space on both sides, so an id such as `a-x-b` is still an id. Both spellings parse to the
same edge. Errors are those of any edge (`diagram-syntax` for a missing target). The renderer draws the edge dashed, with a circled
X at the middle of its longest straight stretch (on a straight edge, halfway along); not halfway by total length, which can fall on a
bend of a routed edge, next to whatever else arrives there.

### E.3 Chart `focus="x value"`
`focus=` may name a value of the chart's x column as well as a series; the chart emphasizes that bar
or point. W `chart-option` only when it is neither a series nor an x value.

### E.4 Bold spans in inline rows
In inline `data` and `table` rows, a `**…**` span whose closing marker comes before the next `;`
is read as one piece: a comma inside it does not split the field. An unbalanced `**` is ordinary
text, so the comma splits as before (and a row-width error follows if the count is wrong).

### E.5 What changed for existing input
Input that parsed before parses identically except: a `**` pair containing a comma in an inline row
now keeps the comma inside its field (previously it split the field), and `chart … focus=VALUE`
no longer warns when VALUE is an x value.

## Appendix F. Vocabulary v0.4 (2026-10, grammar v0.4)
Status: **spike**, third renderer-parity spike (D33). Same rules as
Appendices D and E: every new AST field is optional and **omitted** when unused, so documents that do
not use these features parse to exactly the AST they had before. Misuse falls back with a warning
(the option or field is dropped, or the plain block is used); the only new errors are
`chart-range-kind` and `unknown-column` on `chart range`. Conformance cases 25 to 30 and errors e13 to
e18 are normative.

```ebnf
line         = … | keyword-line | … ;                    (* unchanged order *)
keyword-line = data | chart | table | kpi | diagram | image | grid | cards | step ;
cards        = "cards" ;                                 (* alone on the line; "cards TEXT" is text *)
step         = "step" , WS , title , [ "|" , due , [ "|" , note ] ] ;
chart-kind   = "line" | "area" | "bar" | "hbar" | "range" | "donut" ;
chart-range  = "chart" , WS , "range" , WS , ID , { WS , ( "from=" col | "to=" col | "at=" col
             | "bands=" value , { "," , value } | option ) } ;
chart-opt    = … | "labels=end" | "labels=all" | "hatch=" ( x-value | quoted-string ) ;
table-opt    = … | "target=" col ;
kpi          = "kpi" , WS , label , "|" , value , { "|" , field } ;   (* a field exactly "bar" after the value is the bar flag; "spark=" ID "." column is the sparkline (§4.15) *)
diagram-stmt = legend-stmt | group-stmt | note-stmt | edge-stmt | node-stmt ;
legend-stmt  = "legend" , { WS , ( "solid" | "dashed" | "both" | "blocked" ) , "=" , quoted-string } ;   (* D93 *)
group-stmt   = "group" , [ WS , NODE-ID ] , WS , quoted-string , WS , group-item , { ( "," | WS ) , group-item } ;
group-item   = member | "kind=" , KIND ;   (* D92 *)
```

The keywords are now `data chart table kpi diagram image grid cards step`, all lowercase at the start
of a line, and none can name a diagram (E `diagram-name`). `\cards` and `\step …` are prose (§4.2).

### F.1 `cards`
```
cards
### Managed queue (recommended)
Runs in two zones. **$380** a month.
### Self-hosted cluster
!! Needs a named owner.
```
`cards` alone on a line opens a run. Each following `### Title` starts a card that takes every block up
to the next `###`. The run ends at a `#` or `##` heading, `---`, another `cards` line, a `grid` line or
the end of the document; the closing line is then read as usual.
- **Before the first `###`.** Blocks between `cards` and the first `###` are emitted as usual, before
  the cards, and the run keeps waiting for a `###`. A run that ends with no `###`: W `cards-empty` (at
  the `cards` line); no block.
- **Content.** Paragraphs, lists, notes, quotes, code, images, kpi rows, tables, charts and steps go in
  the card. A `diagram` declared inside a card: W `cards-content`; the diagram is emitted right after
  the cards block and its `NAME:` lines still apply. A `grid` line inside a card: W `cards-content`; it
  ends the run and the grid follows as usual. `data` lines declare data as usual and their `data` blocks
  stay at the top level. A `cards` line while a grid is open closes the grid early (W `grid-unfilled`).
- **Recommended.** A title containing "recommended" is highlighted by the renderer (no AST field).
- **AST.** `{ type: 'cards', items: [{ title, blocks, line }], line }`. `line` is the `cards` line;
  each item's `line` is its `###` line. Headings never appear in `blocks`. `####`+ inside a run is a
  card too (after W `heading-depth`, as in §4.4).
- **Streaming.** The cards block is final, and emitted, when its run ends (§6); blocks before the run
  stream out as before. A snapshot (§6) shows the cards read so far.
- `cards TEXT` (anything after the word) is a paragraph line, so `cards on the table` stays prose.

### F.2 `chart range`
```
chart range plan from=start to=end at=checkpoint target="2026-05-15 code freeze"
chart range hops from=p50 to=p99 at=today bands=50,100 unit=ms
```
One horizontal bar per row from the `from` cell to the `to` cell, on a shared to-scale axis. The row
label is `x=` (default: the first column). `at=col` marks each row's value with a dot. `bands=a,b,c`
draws labelled threshold ticks. `target`, `title`, `unit` and `focus` (an x value) work as for other
charts; `hatch=` (F.6) works too.
- **Axis kind.** Every non-empty `from`, `to` and `at` cell is a number (§4.11), or every one is an ISO
  date `YYYY-MM-DD`; anything else, or a mix: E `chart-range-kind` (the chart is not emitted). Empty
  cells are allowed (the renderer leaves that bar or dot out).
- **Columns.** `from=` and `to=` are required; a missing option or an unknown column (also for `at=`
  and `x=`): E `unknown-column` (not emitted). The values span spaces like `x=` (§2).
- **target.** On a number axis as in §4.12. On a date axis it must start with an ISO date; the AST
  keeps `target.value` a number: **UTC epoch milliseconds of that date** (`Date.UTC(y, m-1, d)`).
  A target that is not of the axis kind: E `chart-option`.
- **bands.** Kept as written (strings), in order. A value not of the axis kind: W `chart-option`,
  dropped. More than 4: W `bands-limit`, the first 4 are kept.
- **Ignored.** `y=`, `stack`, `labels` and `labels=` mean nothing on a range (no diagnostic, and
  `labels` is always `false`). `min=`/`max=` are numbers on a number axis; on a date axis they are
  ignored with W `chart-option`. `mark=`: W `chart-option`, ignored (as on hbar).
- **AST.** A `ChartBlock` with `kind: 'range'`, `y: []`, `stack: false`, `labels: false`, plus `from`
  and `to` (canonical column names) and, when given, `at` and `bands`. Other chart kinds never carry
  these keys, and their option parsing is unchanged.

### F.3 Progress bars with targets
- `table DATA bar=col target=col`: each row gets a tick at its `target` cell on its `bar=` bar. AST:
  `targetCol: "col"` (canonical name). `target=` with no (surviving) `bar=` column, a non-numeric
  column, or an unknown column: W `table-option`, ignored (the table is still emitted). The value
  spans spaces like `cols=`.
- `kpi Label | 58% | | bar`: a field exactly `bar` anywhere after the value is removed from the
  fields and sets `bar: true` on that kpi; the remaining fields are read as in §4.15 (so
  `kpi L | 58% | +3 | good | bar` has delta `+3`, tone `good`, and no >4-fields warning). The value must
  be a number from 0 to 100, with or without `%` (`58%`, `58`, `0.5`); otherwise W `kpi-bar` and no
  `bar` key. For `=data.col` values the check uses the column's last non-empty cell at that line.

### F.4 `step`
```
step Announce the window | by 14:00 | Post in #platform
step Roll the verifiers | in progress
step Write the follow-up
```
`step`, a space, then `Title | due | note`. Consecutive step lines form one block (a blank line or any
other line ends it, as for kpi rows). Missing `due` and `note` are `''`; pipes after the third field
stay in the note. `step` with no title: W `step-syntax`, line ignored. `steps`, `stepwise` and other
words that merely start with "step" are prose; `\step …` is prose. Numbered lists are unchanged.
AST: `{ type: 'steps', items: [{ title, due, note, line }], line }`.

### F.5 Chips
Renderer only: a status word (built-in, or one the page defines with `@status`, §4.3) or a date/time phrase in a kpi delta or note, a step `due`, or a table
cell that is only a date/time renders as a chip. No grammar or AST change.

### F.6 Chart annotations
- `labels=end` and `labels=all` set `labels: true` and `labelMode: 'end' | 'all'`. Bare `labels` is
  unchanged and has no `labelMode`. Any other `labels=` value: W `chart-option`, ignored.
- `hatch="x value"` (repeatable; quote values with spaces) lists x values drawn striped, in source
  order without duplicates: `hatch: string[]`. A value that is not exactly a value of the x column:
  W `chart-option`, dropped.
- Semantic series colours: renderer only.

### F.7 Diagram `legend`
`NAME: legend` (the word alone) in a flow diagram sets `legend: true`. In a sequence diagram:
W `legend-kind`, ignored. When edges carry tones (§4.17), the key also lists each tone used, in the order first seen: a swatch
in the tone's color and the label of the first edge of that tone that has one (the tone word when none has). `NAME: legend "Key"` and edges such as `NAME: x -> legend` still declare or
use a node named `legend`.

`NAME: legend solid="request path" dashed="deploy path"` (D93) also names what an arrow style means in this diagram: the options
are the four style words `solid`, `dashed`, `both` and `blocked`, each with a quoted text that replaces the key's general words
for that style ("request / flow", "async / reply / optional", "both ways", "must not exist"). The AST's diagram gains
`legendText`, an object of the styles named; an empty text names nothing; a later line's text for a style replaces an earlier
one. A style that no edge uses is still left out of the key. Any other word after `legend` keeps the line a node named
`legend`, as before. When every group of the diagram is drawn with a line of its own (a pack's group kind, D92), the key
leaves out its `boundary` item: each such group's label and line already say what it is.

### F.8 Numerals
Model-spec text only; no grammar change.

### F.9 What changed for existing input
Input that parsed before parses identically except:
- lines that are exactly `cards`, or start with `step` and a space, were paragraph text and are now
  blocks; `diagram cards` and `diagram step` are now E `diagram-name`;
- `NAME: legend` alone in a flow diagram declared a node `legend`, and now sets the legend (in a
  sequence diagram it declared a participant and is now ignored with W `legend-kind`);
- a kpi field exactly `bar` after the value was a note and is now the bar flag;
- `labels=end|all`, `hatch=` and `chart range` were ignored or E `chart-kind`; table `target=` was
  silently ignored and now reads a column (with W `table-option` on misuse).

Searched for each across the 542 `.lede` files in the repository (benchmark outputs, examples,
conformance): none used a bare `cards` line, a `step ` line, `diagram cards|step`, `: legend`, a kpi
`| bar` field, `labels=`, `hatch=`, table `target=` or `chart range`. All 542 were parsed with the
v0.3 parser (`d89fc20`) and this one: identical ASTs and identical diagnostic codes, severities and
positions. Every earlier conformance case and test passes unedited.

## Appendix G. Question words (2026-10, grammar v0.5)
Status: **preview**, D63 and D64. `ask`, `choose`, `confirm` and `export` (§4.18) are new keywords, valid in every build mode. Every
new AST block is new; a document without them parses to exactly the AST it had before. Conformance cases 31 to 34 and errors e21 to
e26 are normative. `spec/model-spec.md` does not describe the words yet: models read them from the on-demand reference (D55 cap).

The keywords are now `data chart table kpi diagram image grid cards step ask choose confirm export`, all lowercase at the start of a
line, and none can name a diagram (E `diagram-name`).

### G.1 What changed for existing input
Input that parsed before parses identically except lines that start with a new word: a lowercase line that begins `ask`, `choose` or
`confirm` was paragraph text and is now a question line (an error when malformed), a line that is `export` or `export WORD` likewise,
and `diagram ask`, `choose`, `confirm` and `export` are now E `diagram-name`. Searched across the 803 `.lede` files tracked in the
repository (benchmark outputs, examples, conformance, fixtures), parsed with the v0.4 parser (`d7f43fd`) and this one: identical ASTs
and diagnostics for all 803, and byte-identical compiled pages for all 803. Every earlier conformance case and test passes unedited.

### G.2 Editor words
Status: **preview**, D65. `param`, `toggle`, `bucket`, `template` and `preset`, the `NAME: ITEM | B` lines of a bucket set, and `export
prompt` (§4.19) are new, valid in every build mode. The keywords are now `data chart table kpi diagram image grid cards step ask choose
confirm export param toggle bucket template preset`, and none can name a diagram (E `diagram-name`). Conformance cases 35 to 40 and
errors e27 to e43 are normative. `spec/model-spec.md` does not describe the words: models read them from the on-demand reference (D55
cap).

**What changed for existing input.** Input that parsed before parses identically except: a lowercase line that starts with one of the five
words, a name and then, later on the line, a `|` (for `param` also `unit=`, for `toggle` also `on`, `off` or `needs=`) was paragraph text
and is now an editor line (an error when malformed); `export prompt` was E `export-format` and is a block; the message of E `export-format` now names
`prompt`; and `diagram param`, `toggle`, `bucket`, `template` and `preset` are now E `diagram-name`. A `NAME:` line binds to a bucket set
only when a `bucket NAME` is above it, so a document without a bucket set binds nothing new. Searched across the 814 `.lede` files
tracked on `main` at `de5408c` (benchmark outputs, examples, conformance, fixtures), parsed with the parser at that commit and with this
one: none has a line that starts with one of the five words, and the ASTs and diagnostics (codes, severities, lines, columns and
`detail`) are identical for all 814. The only difference is the message of the E `export-format` in conformance error e24, which
now reads `json, markdown or prompt`. Every earlier conformance case passes unedited.

**What changed for existing pages.** A page built without `--shell` is unchanged; the `--shell` build of a question page changes in its
scripts. The same 814 files, none of which has an editor word, were compiled in seven modes (plain, `--shell`, `--artifact`, `--shell
--artifact`, fragment, `--allow-remote` and `--unsafe-html`) with the renderer at `de5408c` and with the renderer that draws the editor
words: 5,698 pages, of which 5,682 are byte-identical, every page in the five modes that carry no script among them. The other 16 are the
`--shell` and `--shell --artifact` builds of the eight files that ask a question and have an export: `conformance/cases/31-ask`,
`32-choose`, `33-confirm` and `34-export`, `conformance/errors/e22-question-names`, `e23-choose-options` and `e24-ask-lines-export`, and
`examples/parity/questions`. They carry the new runtime, so their data block (version 2 on every shell page, §7), their script and the
hash in their page policy change; with the two script elements and that hash taken out, each is byte-identical to the old build, and any
other file builds as without `--shell` (D64). The markup, the CSS and the `prompt` note exist only on a page that has an editor word or
`export prompt`. A page with an editor word draws the controls of §4.19, and under `--shell` the runtime acts on them. The shell's
behaviour on a question-only page is unchanged.

### G.3 Control characters in `choose` options
A `choose` option that holds a C0 control character other than tab is now E `choose-options` with `detail {kind: "control", option, char}`
(§4.18, issue #22). It parsed before, with the character kept, and a browser then rewrote it in the radio's `value` (NUL became U+FFFD,
CR became LF), so a `--shell` page exported text that the AST did not hold. A question name is unchanged: `[A-Za-z][\w-]*` has never
allowed a control character (E `question-name`), and an editor word whose name has one is not an editor line. None of the 858 `.lede`
files tracked on `main` at `0184535` holds a C0 control character other than tab and line feed, so none can reach the new error.
Conformance error e44 is normative.

## Appendix H. Decision blocks (2026-11)
Status: **preview**, D80. `decision` and its `NAME: option`, `question` and `role` lines (§4.20) are new, valid in every build mode. The
keywords are now `data chart table kpi diagram image grid cards step ask choose confirm export param toggle bucket template preset
decision`, and none can name a diagram (E `diagram-name`). Conformance case 45 and errors e53 to e56 are normative.
`spec/model-spec.md` does not describe the block: models read it from the on-demand reference (D55 cap).

**What changed for existing input.** Input that parsed before parses identically except: a lowercase line that starts with `decision`, a
name and then a `"`, `status=` or `by=` was paragraph text and is now a decision line (an error when malformed), `diagram decision` is now
E `diagram-name`, and a `data`, `diagram` or `bucket` named like a decision is E `name-clash` (the namespace of §4.20). A `NAME:` line binds
to a decision only when a `decision NAME` is above it, and a `NAME: option "…"`-shaped line with no such decision is E `decision-ref`
where it was text, so a document without a decision binds nothing new, except for that line. Searched across the 866 `.lede` files
tracked on `main` at `e55800b` (benchmark outputs, examples, conformance, fixtures), parsed with the parser at that commit and with this
one: none has a line that starts with `decision`, and the ASTs and diagnostics are identical for all 866. Compiled with the renderer at
that commit and with this one, every one of those pages is byte-identical in the four modes the render-hashes fixture holds (plain,
fragment, `--artifact` and, for a page with a question and an `export`, `--shell`): the card's markup and its CSS exist only for a
document that has a decision, and so do the `decision-update` and `decision-seal` events. Every earlier conformance case passes
unedited.

## Appendix I. Highlighted and numbered code fences (2026-11)
Status: **preview**, D84 (RFC #35). A fence in a listed language is highlighted when the page is built, and `lines` after the language
numbers its lines (§4.9, §7). The grammar gains one optional word on the fence line and the AST one optional key, `lines:true` on a
`code` block; there is no new diagnostic, keyword or command-line flag. Conformance case 49 is normative. `spec/model-spec.md` does
not describe either: a model that writes ```` ```ts ```` already gets the colours, and `lines` is taught by the on-demand reference
(D55 cap, D72).

**What changed for existing input.** Input that parsed before parses identically except one line shape: three or more backticks, a
language, white space and the word `lines` was paragraph text (and the lines after it were read as Lede) and is now a fence opener.
Searched across the 889 `.lede` files tracked at `1081a7e` (benchmark outputs, examples, conformance, fixtures), parsed with the
parser at that commit and with this one: none has such a line, and the ASTs and diagnostics are identical for all 889. Compiled with
the renderer at that commit and with this one in the plain, `fragment` and `--artifact` modes, 871 pages are byte-identical and 18
change: exactly the 18 that hold a fence in a listed language (14 under `examples/article/`, 2 under `bench/article/`,
`examples/spike-c/04-runbook.lede` and conformance case 04), 46 fences in all. A changed page gains 1,710 bytes of stylesheet once
(the seven colours in three blocks and the code rules) and, on those 46 fences, 1,446 bytes of markup a fence on average (231 to
3,373 on the article pages; `examples/article/03-pr-review.lede` goes from 85,790 to 91,379 bytes). A page with no fence, or with
fences in no listed language, has the same `<main>` and the same `<style>` as before. Under `--theme`, a tokens file whose page or
card is too close to one of the seven syntax colours now draws W `theme-adjusted` for it (E with `--theme-strict`), as it already
does for the status colours; the house palettes and a file that keeps their surfaces draw none. Every earlier conformance case
passes unedited.

## Appendix J. Pages of tabs (2026-11)
Status: **preview**, D85. A manifest's `tab` lines (§4.21) build one page with a tab per Lede file, switched with no script. The
grammar gains one line shape and the AST one block, `{type: "tab", label, path, pin, line}`; the diagnostics gain the eight tab codes
of §4.21 and §9; the command line gains no flag. Conformance case 50 and error case e63 are normative. `spec/model-spec.md` does not
describe it (D55 cap): a page of tabs is composed by whoever splits the work, who learns it from the on-demand reference (D72).

**What changed for existing input.** Input that parsed before parses identically except one line shape: `tab`, optional text, `<` and a
path ending in `.lede` was paragraph text and is now a tab line. Searched across the 891 `.lede` files tracked at `be053d7` (benchmark
outputs, examples, conformance, fixtures): none starts a line with `tab`, and parsed and compiled with the parser and renderer at that
commit and with this one, all 891 have identical ASTs, diagnostics and pages, byte for byte. Every earlier conformance case passes
unedited.
