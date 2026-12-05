# Lede reference: pages the reader changes
Nine words make a page the reader edits and sends back; `--shell` makes it live.

````lede
ask owner | Who signs off?
choose risk | low, medium, high
confirm migration | Rolled back cleanly on staging
param press unit=x | Press depth | 0.94 0.85 1 0.01
toggle v2 on | New checkout
toggle express needs=v2 | Express checkout
bucket triage | Now, Next, Later
triage: ENG-2041 Fix emails | Now
template prompt | System prompt
```text
You are the checkout assistant for {owner}.
```
preset snappy | Snappy | press=0.96; v2=on
export prompt
````

Write your proposal into each line: the value, the switch, the bucket. A `{name}` in a template is a slot only for a field declared
above it. Names are unique. `export` takes `json`, `markdown` or `prompt`.

Build with `lede build page.lede --shell -o page.html` only when the reader will decide, approve, triage, rank, tune, edit or fill in
something and send it back. Never by default: not for a report, a status page or a page a service renders from other people's text.
Without `--shell` the page is a static review. For a Claude Artifact add `--artifact`: checked in the Artifact viewer, the runtime runs
and Copy works; if a host refuses the clipboard the reader selects the text.

A `prompt` export lists only what changed: apply each line and ignore `Unchanged`.
```text
Apply these changes to Checkout:

- press: 0.96 x (was 0.94 x)
- triage: "ENG-2041 Fix emails" moved to Next (was Now)

Open: owner
Unchanged: risk, migration
```
`name: value (was old)` sets a field; `set: "item" moved to B (was A)` moves an item. `Open` is undecided; `Blocked` is a toggle on
while one it needs is off: ask the reader.
<!-- teaches: ask, choose, confirm, param, toggle, bucket, template, preset, export -->
