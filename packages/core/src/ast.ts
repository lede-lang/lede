// Lede 0.1 AST. Every block records the 1-based source line it started on.
import type { StatusTone } from './meta.ts';

export type Severity = 'error' | 'warning';

export interface Diagnostic {
  severity: Severity;
  code: string;
  message: string;
  line: number;
  col: number;
  /** Machine-readable facts for `lede check --fix`; the message stays the human text. */
  detail?: Record<string, unknown>;
}

export interface DataSet {
  name: string;
  columns: string[];
  rows: string[][];
  line: number;
}

export type ChartKind = 'line' | 'area' | 'bar' | 'hbar' | 'range' | 'donut';

export interface HeadingBlock {
  type: 'heading';
  level: 1 | 2 | 3;
  text: string;
  line: number;
}
export interface ParagraphBlock {
  type: 'paragraph';
  text: string;
  line: number;
}
/**
 * `level` and `ordered` exist only on sub-items (`-- text`, `-- 1. text`), which sit flat in `items`
 * right after their parent. Absent means a top-level item. Sub-lists are one level deep and number from 1.
 */
export interface ListItem {
  text: string;
  checked: boolean | null;
  level?: 2;
  ordered?: boolean;
}
export interface ListBlock {
  type: 'list';
  ordered: boolean;
  start: number;
  items: ListItem[];
  line: number;
}
export interface QuoteBlock {
  type: 'quote';
  text: string;
  cite: string | null;
  line: number;
}
export interface NoteBlock {
  type: 'note';
  tone: 'note' | 'warn' | 'danger';
  /**
   * The callout kind (D80): the kind word that opened a `!` note (`! Recommendation: ...`), as written with a capital letter, and
   * `text` is what follows its `:`. Absent on a note without one, and always on `!!` and `!!!`, whose severity no word changes.
   */
  kind?: string;
  text: string;
  line: number;
}
export interface RuleBlock {
  type: 'rule';
  line: number;
}
export interface CodeBlock {
  type: 'code';
  lang: string;
  text: string;
  /** The fence was opened as ` ```lang lines `: its lines are numbered (§4.9). Absent otherwise. */
  lines?: true;
  line: number;
}
export interface HtmlBlock {
  type: 'html';
  html: string;
  line: number;
}
export interface DataBlock {
  type: 'data';
  name: string;
  line: number;
}
export interface ChartBlock {
  type: 'chart';
  kind: ChartKind;
  data: string;
  x: string;
  y: string[];
  title: string | null;
  stack: boolean;
  labels: boolean;
  unit: string | null;
  min: number | null;
  max: number | null;
  focus: string | null;
  target: { value: number; label: string } | null;
  /** Event markers (`mark="W3 deploy"`), in source order. Omitted when there are none. Never on hbar. */
  marks?: ChartMark[];
  /** `chart range` (v0.4): column names for the span start/end and an optional marker value; `bands` are threshold tick values as written. */
  from?: string;
  to?: string;
  at?: string;
  bands?: string[];
  /** `labels=end` / `labels=all` (v0.4); `labels` stays true for both. Omitted for bare `labels`. */
  labelMode?: 'end' | 'all';
  /** `hatch="x value"` (v0.4): x values drawn striped. */
  hatch?: string[];
  line: number;
}
/** `x` is a category exactly as it appears in the chart's x column; `label` may be empty. */
export interface ChartMark {
  x: string;
  label: string;
}
export interface TableBlock {
  type: 'table';
  data: string;
  cols: string[] | null;
  sort: { col: string; desc: boolean } | null;
  limit: number | null;
  title: string | null;
  /** `heat` / `heat=a,b`: tint numeric cells by rank. Omitted when unused. */
  heat?: string[] | true;
  /** `bar=a,b`: a proportional bar behind these columns' numbers. Omitted when unused. */
  bars?: string[];
  /** `target=col` (v0.4): column giving each row's tick on its `bar=` bar. */
  targetCol?: string;
  line: number;
}
export interface Kpi {
  label: string;
  value: string;
  delta: string;
  tone: 'good' | 'bad' | 'neutral' | null;
  note: string;
  ref: string | null;
  /** v0.4: a field exactly `bar` draws a progress bar. Omitted when unused. */ bar?: boolean;
  /** D89: `spark=DATA.col` draws a sparkline of that column after the value. `column` is the declared spelling. Omitted when unused or refused. */
  spark?: { data: string; column: string };
}
export interface KpiBlock {
  type: 'kpis';
  items: Kpi[];
  line: number;
}
export interface ImageBlock {
  type: 'image';
  src: string;
  alt: string;
  caption: string | null;
  line: number;
}
/** v0.4 `cards`: consecutive `### Title` sections as cards. */
export interface CardItem {
  title: string;
  blocks: Block[];
  line: number;
}
export interface CardsBlock {
  type: 'cards';
  items: CardItem[];
  line: number;
}
/** v0.4 `step Title | deadline | note`: consecutive lines form numbered step cards. Missing fields are ''. */
export interface Step {
  title: string;
  due: string;
  note: string;
  line: number;
}
export interface StepsBlock {
  type: 'steps';
  items: Step[];
  line: number;
}
export interface GridBlock {
  type: 'grid';
  columns: number;
  count: number;
  children: Block[];
  line: number;
}

export interface DiagramNode {
  id: string;
  label: string;
  kind: string | null;
  sub: string | null;
  focus: boolean;
  /** A data: URI of the icon drawn in place of the kind tag. Never parsed: the command line sets it from a local icon folder (`--icons`). */
  icon?: string;
}
export type EdgeStyle = 'solid' | 'dashed' | 'blocked';
/** The status tones an edge or a sequence message may take (D80): `a -> b : allow | good`. */
export type EdgeTone = StatusTone;
export interface DiagramEdge {
  from: string;
  to: string;
  label: string;
  style: EdgeStyle;
  both: boolean;
  /** The line's last ` | ` field when it is a tone word; every edge a chain or a fan-out makes has it. Omitted when the line has none. */
  tone?: EdgeTone;
  line: number;
}
export interface DiagramGroup {
  id: string;
  label: string;
  members: string[];
  /** `kind=WORD` on the group line (D92): what the boundary stands for, such as `vpc`. Omitted when the line has none. */
  kind?: string;
  /** The boundary's line, in place of the plain group's: `stroke` is `#RRGGBB` or `fg` (the text color), `dash` is `none` or a dash pattern. Never parsed: the command line sets it from a pack file (`--pack`). */
  line?: { stroke: string; dash: string };
  /** A data: URI of the icon drawn in the group's corner. Never parsed: the command line sets it from a local icon folder (`--icons`). */
  icon?: string;
}
export interface DiagramNote {
  over: string[];
  text: string;
  after: number;
  line: number;
}
/**
 * An `alt` or `opt` region of a sequence diagram. `from`/`to` are half-open indexes into the diagram's
 * `edges`, taken when the line was read (as `DiagramNote.after` is). `to` and `endLine` are null while the
 * frame is open (streaming) or never closed (an error). Frames never overlap or nest.
 */
export interface DiagramBranch {
  label: string;
  from: number;
  to: number | null;
  line: number;
}
export interface DiagramFrame {
  kind: 'alt' | 'opt';
  /** `alt`: the condition, then one entry per `else`. `opt`: exactly one entry. */
  branches: DiagramBranch[];
  from: number;
  to: number | null;
  line: number;
  endLine: number | null;
}
export interface DiagramBlock {
  type: 'diagram';
  name: string;
  kind: 'flow' | 'sequence';
  dir: 'LR' | 'TB' | 'RL' | 'BT';
  /** The writer gave a valid `dir=`. Omitted when `dir` is the default, which a renderer may replace (D80). */
  dirExplicit?: true;
  title: string | null;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: DiagramGroup[];
  notes: DiagramNote[];
  /** Sequence diagrams only; omitted when the diagram has no alt/opt. */
  frames?: DiagramFrame[];
  /** v0.4: `NAME: legend` draws a key of the node kinds and arrow styles used. Omitted when unused. */
  legend?: boolean;
  /** D93: what the key calls each arrow style, from `NAME: legend solid="…" dashed="…"`. Omitted when none is named. */
  legendText?: Partial<Record<'solid' | 'dashed' | 'both' | 'blocked', string>>;
  line: number;
}

/** v0.5 question words (spec §4.18). `lines` 1 is a one-line field; `text` of a `choose` is null when the question is its name. */
export interface AskBlock {
  type: 'ask';
  name: string;
  text: string;
  lines: number;
  line: number;
}
export interface ChooseBlock {
  type: 'choose';
  name: string;
  text: string | null;
  options: string[];
  line: number;
}
export interface ConfirmBlock {
  type: 'confirm';
  name: string;
  text: string;
  line: number;
}
/**
 * v0.5 editor words (spec §4.19). `param`: a number on a grid (`value` is the proposed one); `unit` is omitted when unused.
 * `toggle`: `on` is the proposed state, `needs` the toggles it requires (omitted when none).
 */
export interface ParamBlock {
  type: 'param';
  name: string;
  text: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  line: number;
}
export interface ToggleBlock {
  type: 'toggle';
  name: string;
  text: string;
  on: boolean;
  needs?: string[];
  line: number;
}
/** A bucket set: `buckets` are its B1 to Bn, `items` the `NAME: text | B` lines that followed, in source order. They arrive after the block is emitted. */
export interface BucketBlock {
  type: 'bucket';
  name: string;
  text: string | null;
  buckets: string[];
  items: { text: string; bucket: string; line: number }[];
  line: number;
}
/** `body` is the fence text, `lang` its info string (omitted when empty), `slots` the ordered unique `{name}` fields it fills. */
export interface TemplateBlock {
  type: 'template';
  name: string;
  text: string;
  body: string;
  lang?: string;
  slots: string[];
  line: number;
}
/** Sets fields declared above it; it has a name but no value in the export, so it is not a field. */
export interface PresetBlock {
  type: 'preset';
  name: string;
  text: string;
  values: { name: string; value: string }[];
  line: number;
}
export type QuestionBlock = AskBlock | ChooseBlock | ConfirmBlock | ParamBlock | ToggleBlock | BucketBlock | TemplateBlock;
export type DecisionStatus = 'open' | 'settled' | 'deferred';
export interface DecisionOption {
  id: string;
  label: string;
  why: string;
  verdict: 'chosen' | 'rejected' | null;
  line: number;
}
export interface DecisionQuestion {
  text: string;
  /** Null while the question is open. */
  answer: string | null;
  line: number;
}
export interface DecisionRole {
  role: string;
  who: string;
  line: number;
}
/**
 * A decision (spec §4.20, D80): the question, its status, the options with their verdicts, the open and answered questions and the
 * roles that settle it, drawn as one static card. The `NAME:` lines that follow the declaration add `options`, `questions` and
 * `roles` to the emitted block, as a diagram gains statements. A decision is not a field: it has no value in the export. `by` is the
 * date as written (an ISO date or any text), null when absent; an option's `verdict` is null while it is still under consideration.
 */
export interface DecisionBlock {
  type: 'decision';
  name: string;
  text: string;
  status: DecisionStatus;
  by: string | null;
  options: DecisionOption[];
  questions: DecisionQuestion[];
  roles: DecisionRole[];
  line: number;
}
export type ExportFormat = 'json' | 'markdown' | 'prompt';
export interface ExportBlock {
  type: 'export';
  format: ExportFormat;
  line: number;
}

/**
 * `tab [LABEL] < PATH.lede [#PIN]` (spec §4.21, D85): a manifest's line that names a part, another Lede file drawn as one tab of the
 * page. `label` is the text as written, or null when the line has none (the part's title stands in); `pin` is the lower-case hex
 * written after `#`, or null.
 */
export interface TabBlock {
  type: 'tab';
  label: string | null;
  path: string;
  pin: string | null;
  line: number;
}

export type Block =
  | HeadingBlock
  | ParagraphBlock
  | ListBlock
  | QuoteBlock
  | NoteBlock
  | RuleBlock
  | CodeBlock
  | HtmlBlock
  | DataBlock
  | ChartBlock
  | TableBlock
  | KpiBlock
  | ImageBlock
  | GridBlock
  | DiagramBlock
  | CardsBlock
  | StepsBlock
  | AskBlock
  | ChooseBlock
  | ConfirmBlock
  | ParamBlock
  | ToggleBlock
  | BucketBlock
  | TemplateBlock
  | PresetBlock
  | DecisionBlock
  | ExportBlock
  | TabBlock;

export interface LedeDocument {
  meta: Record<string, string>;
  blocks: Block[];
  data: Record<string, DataSet>;
  diagnostics: Diagnostic[];
}
