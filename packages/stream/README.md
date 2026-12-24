# @lede-lang/stream

A browser viewer for [Lede](https://ledelang.dev), a line-oriented page format that AI models write instead of HTML. Hand it
model output as it arrives and the page grows inside a frame, block by block: the title as soon as its line ends, each
paragraph, table and chart when its block is final, a diagram first as a placeholder of about its height and then as the
drawing. When the stream ends, the frame holds the page `lede build` writes for the same source.

Every page `lede build` writes is script-free; `@lede-lang/stream` is a viewer that carries script and shows those pages as
they are written. The viewer's script runs in your page. The page it draws is inside an `iframe` sandboxed with
`allow-same-origin` and no `allow-scripts`, under the policy a built page carries, so nothing in the model's output can run.

The package is not on npm yet. Until it is, use it from a checkout of [the repository](https://github.com/lede-lang/lede); this is the command once it is there:

```sh
npm install @lede-lang/stream     # brings @lede-lang/html and @lede-lang/core
```

```js
import { LedeStreamView } from '@lede-lang/stream';

const view = new LedeStreamView(document.getElementById('preview'), {
  title: 'Draft report',                         // the frame's accessible name; default "Page preview"
  onDiagnostic: (d) => console.warn(d.line, d.code, d.message),
});
for await (const chunk of modelOutput) view.write(chunk);
const end = await view.end();                    // { settled, firstDiff, causes, regroups, repicks, reseals, lateMeta, … }
```

Without a bundler, load the built module, `dist/browser/lede-stream.js` (the package's `./browser` export), and serve the
other files of `dist/browser/` beside it; `manifest.json` there names each file and its size.

## What it does

- `write(chunk)` returns when the chunk is on the page. Only a flow diagram's drawing arrives later, when its layout
  resolves, and drawings are applied in source order whatever order they resolve in. The frame loads asynchronously: chunks
  written before `view.ready` resolves are parsed at once and shown at that moment.
- `end()` finishes the page, applies any `@` line that came after the first block, and compares the frame with the
  whole-page render, replacing only the children that differ (the settle). It resolves to what it found. `settle: false`
  reports without correcting.
- The contents bar of a long page arrives with its fourth section, above text the reader has already seen. The viewer scrolls
  the frame by the bar's height at that moment, so that text stays where it was; a page handed over in one go opens at its top.
  A frame your page sizes to its whole content has nothing to scroll, so there the text moves down.
- `reset()` empties the frame and starts a new stream in it.
- `onBlock` receives each block as it becomes final. `onDiagnostic` receives the parser's diagnostics as they are
  reported, and one of the viewer's own: `late-meta` (a warning) for an `@accent`, `@theme`, `@width`, `@title` or other
  drawn `@` line written after the first block, which is applied only at `end()`.
- `view.frame` is the `iframe`. It has `aria-busy="true"` while the page is being written, and so does its `<main>`; the
  viewer adds no live region, so status text is yours to write. Size the frame with CSS (it fills its container).

## Safety

- There is no `allowRemote` and no `unsafeHtml` option. Raw `html` fences go through the sanitizer and remote images are
  never fetched.
- The frame's policy is `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none';
  form-action 'none'` (exported as `POLICY`). A frame made from `srcdoc` also inherits your page's policy, so a host policy
  must allow inline styles in the frame for the page to be styled.
- A `data NAME < file` line is an error unless you pass `parse: { loadFile }`.
- Question words (`ask`, `choose`, `confirm`, `export`) are drawn as their static controls. The `--shell` runtime does
  not run in the viewer.

## Flow diagrams and the Worker

Flow diagrams are laid out by elkjs in a Web Worker, so a layout never blocks the page. The Worker and the chunk that talks
to it are fetched at the first flow diagram: a page of text, tables, charts and sequence diagrams starts no Worker and
fetches nothing. The Worker script is `elk-worker.js` next to the module; pass `workerUrl` if you serve it elsewhere, and
allow it in your policy (`worker-src`, or `script-src` where that is what the browser reads). Where a Worker cannot start,
for example in a page opened from `file:`, the layout runs on the main thread instead.

Once a viewer has met a flow diagram, the Worker is the layout engine for the whole page: `setLayoutEngine` in
`@lede-lang/html` is one per module, so an ordinary `render()` or `compile()` in the same page uses the Worker too.

- Site, reference and playground: https://ledelang.dev
- Source, specification and issues: https://github.com/lede-lang/lede
- Apache-2.0. An early 0.x release: it will change.
