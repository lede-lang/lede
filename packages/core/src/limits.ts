// The sizes past which a document is refused (D94). They are checked in the parser, so the command line, the libraries and the
// streaming viewer stop at the same points, and a render never sets out on work it cannot finish. Spec section 9 lists them.
import type { DiagramBlock } from './ast.ts';

/** The longest document read, in characters. The command line holds each file a document names to as many bytes. */
export const SOURCE_MAX = 5 * 1024 * 1024;

/** The most nodes a flow diagram is laid out with. */
export const DIAGRAM_NODES_MAX = 200;

/**
 * The most edges a flow diagram of `nodes` nodes is laid out with. The layout's time grows with the edges beyond a tree's and with
 * the ranks they cross, not with the size of the drawing: 200 nodes in a tree take about a second, and 100 nodes with 150 edges take
 * twelve. The bound keeps the worst drawing to about ten seconds, and past it no reader can follow the lines anyway.
 */
export const diagramEdgesMax = (nodes: number): number => nodes + Math.floor(4000 / (nodes + 20));

/** What a flow diagram has too many of to be laid out, or null. A sequence diagram has no layout to run and no limit. */
export function diagramExcess(
  d: Pick<DiagramBlock, 'kind' | 'nodes' | 'edges'>,
): { what: 'nodes' | 'edges'; count: number; max: number } | null {
  if (d.kind === 'sequence') return null;
  const nodes = d.nodes.length;
  if (nodes > DIAGRAM_NODES_MAX) return { what: 'nodes', count: nodes, max: DIAGRAM_NODES_MAX };
  const max = diagramEdgesMax(nodes);
  return d.edges.length > max ? { what: 'edges', count: d.edges.length, max } : null;
}
