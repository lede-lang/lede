// The flow-diagram layout engine of the viewer: elkjs in a Web Worker, so a layout never blocks the page that is being written
// (internal spec, lede-lang/meta). Nothing here is loaded or started until the first layout is asked for: a page without a flow
// diagram fetches no chunk and starts no Worker. Where a Worker cannot start (a page opened from `file:`), the layout runs on the
// main thread from the chunk `@lede-lang/html` loads for itself.
import { setLayoutEngine, type LayoutFn } from '@lede-lang/html';

type Elk = new (o?: { workerFactory: () => Worker }) => { layout: LayoutFn };

async function mainThread(): Promise<LayoutFn> {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  const elk = new (ELK as unknown as Elk)();
  return (g) => elk.layout(g);
}

async function start(workerUrl: string | URL): Promise<LayoutFn> {
  let worker: Worker;
  try {
    worker = new Worker(workerUrl);
  } catch {
    return mainThread();
  }
  // A worker whose script did not load answers nothing; its error event is the only sign.
  const failed = new Promise<never>((_, reject) => {
    worker.addEventListener('error', () => reject(new Error('the layout worker failed')), { once: true });
  });
  failed.catch(() => {});
  const { default: ELK } = await import('elkjs/lib/elk-api.js');
  const elk = new (ELK as unknown as Elk)({ workerFactory: () => worker });
  let fallback: Promise<LayoutFn> | undefined;
  return (g) => Promise.race([elk.layout(g), failed]).catch(() => (fallback ??= mainThread()).then((run) => run(g)));
}

let engine: Promise<LayoutFn> | undefined;

/**
 * From now on every flow diagram in this page is laid out in one Worker, created at the first layout and reused. The engine is
 * page-wide (`setLayoutEngine` is one per module), so an ordinary `render()` in the same page uses it too. The first call decides
 * the worker's URL.
 */
export function installWorkerEngine(workerUrl: string | URL): void {
  setLayoutEngine((g) => (engine ??= start(workerUrl)).then((run) => run(g)));
}
