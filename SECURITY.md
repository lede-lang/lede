# Security policy

Lede's safety claim is that a page built without `--shell` contains no script and fetches nothing from the network by
default, and that a page built with `--shell` runs only the compiler's own fixed runtime, pinned by SHA-256 in its CSP meta, which
receives page content only as inert JSON. A report that breaks either claim is a vulnerability: a payload that survives the
sanitizer, an output that runs script (or, with `--shell`, a second script, or page text reaching the runtime other than through
its data block) or loads a remote resource without `--unsafe-html` or `--allow-remote`, or a way around the CSP meta. A change to
the runtime changes its hash; the current value is `RUNTIME_SHA256` in `@lede-lang/html`. The hash changes only when the runtime does, and
a release whose runtime changed says so in its notes with a `Shell runtime SHA-256:` line (hex; `RUNTIME_SHA256` is the same digest in
base64), so a host that pins it by hand moves the pin then and at no other time. A service that renders pages from others builds without
`--shell` (see [docs/when-not-to-use.md](docs/when-not-to-use.md)).

What a page can reach on the machine that builds it: `lede build` reads files a document names (`data x < file.csv`, local images, the
parts of a page of tabs) only in the document's own folder and below, with symbolic links resolved, and says "outside" without saying whether the file
exists. A document that reads anything else is a vulnerability too. `@lede-lang/html` reads no files at all.

What a page can cost: a source and each file it names are held to 5 MiB, and a flow diagram to 200 nodes and a bounded number of edges
([spec](spec/lede-0.1.md) §9, Limits), so a hostile page is refused rather than run for minutes. A source inside those limits that takes more than a few
seconds or runs out of memory is a bug we want to hear about. A service that builds pages from others should still run each build in its own process with a time
limit, and accept less than 5 MiB if its pages are shorter.

Report privately through GitHub's "Report a vulnerability" on this repository's Security tab, or email security@ledelang.dev. Do not open a
public issue. Include the `.lede` source, the compiled HTML and the browser you saw it in. Expect a first
reply within 3 working days.

Supported: the latest release only.
