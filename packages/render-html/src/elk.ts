// The flow-diagram layout engine (elkjs), loaded the first time a flow diagram is laid out, so that a page without one never
// fetches or evaluates it. A host that wants the layout somewhere else (a Web Worker in a browser) installs its own with
// `setLayoutEngine`. The engine is one per module, shared by every render in the page or process (internal spec, lede-lang/meta).
export type LayoutFn = (graph: unknown) => Promise<unknown>;

let engine: LayoutFn | null = null;

/** Lay out with `fn` from now on. `fn` takes an ELK graph and resolves to the laid-out graph, as `elk.layout` does. */
export function setLayoutEngine(fn: LayoutFn): void {
  engine = fn;
  recent.clear();
}

/**
 * The last few layouts, by the graph asked for. Drawing one diagram asks for up to 14, and the second pass for its decisions and the
 * phone's tighter tiers often ask for the same graph again; layout is nearly all of a diagram's render time.
 */
const recent = new Map<string, Promise<string>>();
const RECENT = 16;

/** Lays out `graph`. The result is the caller's own copy. */
export async function layout(graph: unknown): Promise<unknown> {
  const key = JSON.stringify(graph);
  let made = recent.get(key);
  if (!made) {
    made = run(graph).then((g) => JSON.stringify(g));
    recent.set(key, made);
    // A layout that failed is asked for again.
    made.catch(() => recent.delete(key));
    if (recent.size > RECENT) recent.delete(recent.keys().next().value!);
  }
  return JSON.parse(await made) as unknown;
}

async function run(graph: unknown): Promise<unknown> {
  let fn = engine;
  if (!fn) {
    // elkjs ships a bundled build with no worker; it runs the same in Node and the browser. It is CommonJS, so under
    // NodeNext its typings miss the default-export constructor.
    const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
    const elk = new (ELK as unknown as new () => { layout: LayoutFn })();
    // Two layouts may race to load it: the first to resolve keeps its engine.
    fn = engine ??= (g) => elk.layout(g);
  }
  return fn(graph);
}
