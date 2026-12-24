// The frame the viewer draws into, and every write to its document (internal spec, lede-lang/meta). The frame is sandboxed with
// `allow-same-origin` and popups: this module, in the host page, can reach its document, and no script or form can run inside it.
// A link opens in a new tab (`<base target="_blank">`, popups escaping the sandbox), so the frame never navigates away mid-stream. Its own policy is the one a built page carries, so markup that asked for a remote resource could
// not fetch it. The HTML applied here is the renderer's, the same text `lede build` writes into a page.
import type { IncrementalOp } from '@lede-lang/html';

/** The policy of an ordinary built page (spec §7). */
export const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'";

const shell = (css: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><base target="_blank"><meta name="viewport" content="width=device-width,initial-scale=1">` +
  `<meta http-equiv="Content-Security-Policy" content="${POLICY}"><title></title><style>${css}</style></head>` +
  `<body><main class="doc" aria-busy="true"></main></body></html>`;

export class Frame {
  readonly el: HTMLIFrameElement;
  /** Resolves when the frame's document has loaded; ops applied before then are kept and applied at that moment, in order. */
  readonly ready: Promise<void>;
  private doc: Document | null = null;
  private main: HTMLElement | null = null;
  private style: HTMLStyleElement | null = null;
  private waiting: IncrementalOp[] = [];
  private busy = true;
  /** The reader has had a frame with something of this page in it; until then nothing they have seen can move. */
  private seen = false;
  private nextFrame = 0;
  private readonly css: string;

  /** A unit's nodes by its id, in source order (a Map keeps insertion order, and units are appended in order). */
  private units = new Map<number, Node[]>();
  private header: Node[] = [];
  private bar: Node[] = [];
  private tail: Node[] = [];

  constructor(container: HTMLElement, title: string, css: string) {
    this.css = css;
    const el = container.ownerDocument.createElement('iframe');
    el.setAttribute('sandbox', 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    el.title = title;
    el.setAttribute('aria-busy', 'true');
    el.style.cssText = 'width:100%;height:100%;border:0';
    el.srcdoc = shell(css);
    this.el = el;
    this.ready = new Promise((resolve) => {
      el.addEventListener(
        'load',
        () => {
          const doc = el.contentDocument;
          if (!doc) return;
          this.doc = doc;
          this.main = doc.querySelector('main');
          this.style = doc.querySelector('style');
          this.setBusy(this.busy);
          this.apply(this.waiting.splice(0));
          resolve();
        },
        { once: true },
      );
    });
    container.append(el);
  }

  /** `<main>` of the page, once the frame has loaded. */
  get mainElement(): HTMLElement | null {
    return this.main;
  }

  setBusy(on: boolean): void {
    this.busy = on;
    for (const e of [this.el, this.main]) {
      if (on) e?.setAttribute('aria-busy', 'true');
      else e?.removeAttribute('aria-busy');
    }
  }

  /** The page as it was before the first block. */
  clear(): void {
    this.waiting = [];
    this.units = new Map();
    this.header = [];
    this.bar = [];
    this.tail = [];
    cancelAnimationFrame(this.nextFrame);
    this.nextFrame = 0;
    this.seen = false;
    if (this.main) {
      this.main.replaceChildren();
      this.main.className = 'doc';
    }
    if (this.style) this.style.textContent = this.css;
    this.setBusy(true);
  }

  apply(ops: IncrementalOp[]): void {
    const main = this.main;
    if (!main || !this.style) {
      this.waiting = this.waiting.concat(ops);
      return;
    }
    let hold: (() => void) | undefined;
    for (const op of ops) {
      switch (op.op) {
        case 'style':
          this.style.textContent = op.css;
          break;
        case 'prose':
          main.classList.toggle('prose', op.on);
          break;
        case 'dash':
          main.classList.toggle('dash', op.on);
          break;
        case 'masthead':
          this.header = this.swap(this.header, op.html, main.firstChild);
          break;
        case 'bar':
          // Taken here, not at the first op: the units this step appends are in, so the text in view is where the reader has it.
          if (this.seen) hold ??= this.anchor();
          this.bar = this.swap(this.bar, op.html, this.header.at(-1)?.nextSibling ?? (this.header.length ? null : main.firstChild));
          break;
        case 'append':
        case 'placeholder':
          this.units.set(op.id, this.swap([], op.html, this.tail[0] ?? null));
          break;
        case 'replace': {
          const old = this.units.get(op.id);
          // Not on the page: a drawing that resolved after a settle removed its unit.
          if (!old) break;
          this.units.set(op.id, this.swap(old, op.html, old[0] ?? this.after(op.id)));
          break;
        }
        case 'remove':
          for (const id of op.ids) {
            this.swap(this.units.get(id) ?? [], '', null);
            this.units.delete(id);
          }
          break;
        case 'tail':
          this.tail = this.swap(this.tail, op.html, null);
          break;
      }
    }
    hold?.();
    this.nextFrame ||= requestAnimationFrame(() => (this.seen = true));
  }

  /**
   * The contents bar arrives, and gains lines, above text the reader has already seen (D97). This finds the first unit in view (else
   * the last one above it), and returns a function that scrolls the frame by however far its bottom edge has moved since: a heading
   * straight after a bar loses the space over it, so its top moves further than its text. The tail is no anchor, since its elements
   * are drawn again as units. A page too short to scroll moves by the rest.
   */
  private anchor(): (() => void) | undefined {
    const skip = new Set<Node>([...this.header, ...this.bar, ...this.tail]);
    const units = [...this.main!.children].filter((c) => !skip.has(c));
    const el = units.find((c) => c.getBoundingClientRect().bottom > 0) ?? units.at(-1);
    if (!el) return undefined;
    const { bottom } = el.getBoundingClientRect();
    return () => {
      // A unit drawn again in the same step has no place to compare.
      if (el.isConnected) this.el.contentWindow?.scrollBy({ top: el.getBoundingClientRect().bottom - bottom, behavior: 'instant' });
    };
  }

  /** Where a unit that has no element goes when it gains one: before the next unit that has one, else before the tail. */
  private after(id: number): Node | null {
    let past = false;
    for (const [k, nodes] of this.units) {
      if (past && nodes.length) return nodes[0];
      if (k === id) past = true;
    }
    return this.tail[0] ?? null;
  }

  /** Puts the nodes of `html` before `before` (at the end of `<main>` when null), takes `old` out, and returns the new nodes. */
  private swap(old: Node[], html: string, before: Node | null): Node[] {
    const doc = this.doc!;
    const t = doc.createElement('template');
    t.innerHTML = html;
    const nodes = [...t.content.childNodes];
    this.main!.insertBefore(t.content, before);
    for (const n of old) n.parentNode?.removeChild(n);
    return nodes;
  }
}
