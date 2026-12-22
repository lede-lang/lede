// The streaming viewer (internal spec, lede-lang/meta): model output goes in as it arrives, and the page grows inside a sandboxed
// frame. A chunk goes from `write()` to the parser (`LedeStream.events`), each event to the incremental renderer, and the
// renderer's operations to the frame (`frame.ts` holds every DOM write). Everything but a flow diagram's drawing is on the page
// before `write()` returns; a drawing arrives when its layout resolves and is applied in source order.
import { LedeStream, walkBlocks, type Block, type Diagnostic, type ParseOptions, type StreamEvent } from '@lede-lang/core';
import { createIncremental, css, type Incremental, type IncrementalEnd, type Pushed } from '@lede-lang/html';
import { Frame } from './frame.ts';
import { installWorkerEngine } from './worker-engine.ts';

export interface LedeStreamViewOptions {
  /** The frame's accessible name. Default "Page preview". */
  title?: string;
  /** Where `elk-worker.js` is served. Default: next to this module. */
  workerUrl?: string | URL;
  /** Every parser diagnostic as it is reported, and the viewer's own `late-meta` warning. */
  onDiagnostic?: (d: Diagnostic) => void;
  /** Every block as it becomes final. */
  onBlock?: (b: Block) => void;
  /** Correct the page against the whole-page render at `end()`. Default true; a measurement of the incremental path passes false. */
  settle?: boolean;
  /** Parser options (`loadFile` for `data NAME < file`, which a browser host must supply to allow at all). */
  parse?: ParseOptions;
}

/** What `end()` reports: the settle (children replaced, the first that differed, why) and the counts of the stream. */
export type StreamEnd = Omit<IncrementalEnd, 'ops'>;

/** Meta keys the page is drawn from. One written after the first block is applied at `end()`, as one reflow, and reported. */
const DRAWN_META = ['accent', 'theme', 'width', 'title', 'subtitle', 'author', 'date', 'meta', 'status'];

export class LedeStreamView {
  readonly frame: HTMLIFrameElement;
  /** Resolves when the frame has loaded. Chunks written before then are parsed and rendered at once and shown at that moment. */
  readonly ready: Promise<void>;

  private readonly opts: LedeStreamViewOptions;
  private readonly page: Frame;
  private stream!: LedeStream;
  private inc!: Incremental;
  /** Drawings are applied one after another in the order they were asked for, whatever order their layouts resolve in. */
  private chain: Promise<void> = Promise.resolve();
  /** Raised by `reset()`: a drawing or an `end()` of the stream before it has nowhere to go. */
  private generation = 0;
  private line = 0;
  private reported = 0;
  /** The drawn meta as it stood at the first block; null until then. */
  private startMeta: Record<string, string> | null = null;
  private engineSet = false;

  constructor(container: HTMLElement, opts: LedeStreamViewOptions = {}) {
    this.opts = opts;
    this.page = new Frame(container, opts.title ?? 'Page preview', css({}));
    this.frame = this.page.el;
    this.ready = this.page.ready;
    this.begin();
  }

  private begin(): void {
    const stream = new LedeStream(this.opts.parse);
    this.stream = stream;
    // No `allowRemote` and no `unsafeHtml`: the viewer draws untrusted text, and an `html:` block always goes through the sanitizer.
    this.inc = createIncremental(
      () => stream.doc.meta,
      () => stream.doc.data,
      { settle: this.opts.settle ?? true },
    );
    this.chain = Promise.resolve();
    this.line = 0;
    this.reported = 0;
    this.startMeta = null;
  }

  write(chunk: string): void {
    // Line by line, so a diagnostic of the viewer's own can name its line.
    let at = 0;
    for (let nl = chunk.indexOf('\n'); nl >= 0; nl = chunk.indexOf('\n', at)) {
      for (const e of this.stream.events(chunk.slice(at, nl + 1))) this.handle(e);
      at = nl + 1;
      this.line++;
      this.lateMeta();
    }
    if (at < chunk.length) this.stream.events(chunk.slice(at));
    // The parser reads whole lines, so a chunk that ends none leaves the open blocks as they are drawn.
    if (at > 0) this.show(this.inc.tail(this.stream.tail()));
    this.report(this.stream.doc.diagnostics);
  }

  /** Finishes the page: the last line, the held sections, the open diagrams, late meta, then the settle. */
  async end(): Promise<StreamEnd> {
    const generation = this.generation;
    const doc = this.stream.end((e) => this.handle(e));
    this.line++;
    this.lateMeta();
    this.report(doc.diagnostics);
    try {
      const { ops, ...result } = await this.inc.end();
      await this.chain;
      if (generation === this.generation) this.page.apply(ops);
      return result;
    } finally {
      if (generation === this.generation) this.page.setBusy(false);
    }
  }

  /** Empties the frame and starts a new stream. */
  reset(): void {
    this.generation++;
    this.page.clear();
    this.begin();
  }

  private handle(e: StreamEvent): void {
    if (e.kind === 'block') {
      if (!this.engineSet) this.setEngine(e.block);
      this.take(this.inc.push(e.block));
      this.opts.onBlock?.(e.block);
    } else if (e.kind === 'seal' || e.kind === 'bucket-seal' || e.kind === 'decision-seal') this.take(this.inc.seal(e.block));
    else if ('data' in e) this.take(this.inc.update({ data: e.data }));
    else this.take(this.inc.update(e.block));
  }

  /** At the first flow diagram of the page: from here on layouts go to the Worker, which starts with the first of them. */
  private setEngine(block: Block): void {
    walkBlocks([block], (b) => {
      if (b.type === 'diagram' && b.kind !== 'sequence') this.engineSet = true;
    });
    if (this.engineSet) installWorkerEngine(this.opts.workerUrl ?? new URL('./elk-worker.js', import.meta.url));
  }

  private take(r: Pushed): void {
    this.show(r.ops);
    const { pending } = r;
    if (!pending) return;
    const generation = this.generation;
    this.chain = this.chain
      .then(() => pending)
      .then((ops) => (generation === this.generation ? this.page.apply(ops) : undefined))
      // A layout that failed leaves its placeholder; `end()` rejects with the same error from the renderer.
      .catch(() => {});
  }

  private show(ops: Pushed['ops']): void {
    if (!ops.length) return;
    this.startMeta ??= { ...this.stream.doc.meta };
    this.page.apply(ops);
  }

  private lateMeta(): void {
    const start = this.startMeta;
    if (!start) return;
    const meta = this.stream.doc.meta;
    for (const key of DRAWN_META) {
      if ((meta[key] ?? '') === (start[key] ?? '')) continue;
      start[key] = meta[key] ?? '';
      this.opts.onDiagnostic?.({
        severity: 'warning',
        code: 'late-meta',
        message: `@${key} after the first block is applied when the stream ends; write the page's @ lines first`,
        line: this.line,
        col: 1,
        detail: { key },
      });
    }
  }

  private report(diagnostics: Diagnostic[]): void {
    const { onDiagnostic } = this.opts;
    if (onDiagnostic) for (const d of diagnostics.slice(this.reported)) onDiagnostic(d);
    this.reported = diagnostics.length;
  }
}
