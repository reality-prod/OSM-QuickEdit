import { Graph } from './graph';
import { History } from './history';
import { type Issue, validateGraph } from './validation';
import { type Bounds, type ElementRef, cloneElement, elementKey, refKey } from './types';
import { validateWithCore } from '../wasm/bridge';

export type Tool = 'select' | 'node' | 'line' | 'area' | 'delete';

export interface EditorSnapshot {
  version: 1;
  graph: ReturnType<Graph['toArray']>;
  base: ReturnType<Graph['toArray']>;
  view?: { lat: number; lon: number; zoom: number };
  savedAt: string;
}

type Listener = () => void;

/** Single source of truth for the editor's data and UI state. */
export class EditorState {
  graph: Graph;
  readonly history: History;
  selection = new Set<string>();
  tool: Tool = 'select';
  issues: Issue[] = [];
  bounds?: Bounds;
  private listeners = new Set<Listener>();
  private messageListeners = new Set<(message: string) => void>();

  constructor(base = new Graph()) {
    this.graph = base.clone();
    this.history = new History(base);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onMessage(listener: (message: string) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  notify(message?: string): void {
    for (const listener of this.listeners) listener();
    if (message) for (const listener of this.messageListeners) listener(message);
  }

  /**
   * Apply an operation as one atomic undoable step.
   *
   * Mutations run against a private working graph. A failed operation therefore
   * cannot leave half-applied edits in the live graph without a history entry.
   */
  perform(label: string, mutation: (graph: Graph) => void): void {
    const before = this.graph;
    const working = before.clone();
    mutation(working);

    // Avoid noisy undo entries and redundant redraws for no-op operations.
    if (JSON.stringify(before.toArray()) === JSON.stringify(working.toArray())) return;

    this.graph = working;
    this.history.record(before, label);
    this.validate();
    this.notify();
  }

  undo(): boolean {
    const graph = this.history.undo(this.graph);
    if (!graph) return false;
    this.graph = graph;
    this.selection.clear();
    this.validate();
    this.notify('Undid last change');
    return true;
  }

  redo(): boolean {
    const graph = this.history.redo(this.graph);
    if (!graph) return false;
    this.graph = graph;
    this.selection.clear();
    this.validate();
    this.notify('Redid change');
    return true;
  }

  select(refs: ElementRef[]): void {
    this.selection = new Set(refs.map(refKey));
    this.notify();
  }

  toggleSelection(ref: ElementRef): void {
    const key = refKey(ref);
    if (this.selection.has(key)) this.selection.delete(key);
    else this.selection.add(key);
    this.notify();
  }

  clearSelection(): void {
    if (this.selection.size === 0) return;
    this.selection.clear();
    this.notify();
  }

  get selectedRefs(): ElementRef[] {
    return [...this.selection].map((key) => {
      const [type, id] = key.split('/');
      return { type: type as ElementRef['type'], id: Number(id) };
    });
  }

  get firstSelection(): ElementRef | undefined {
    return this.selectedRefs[0];
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.notify();
  }

  setBounds(bounds: Bounds): void {
    this.bounds = bounds;
    this.validate();
    this.notify();
  }

  validate(): void {
    // The bridge picks Rust/WASM after initCore(), otherwise the same TS rules.
    this.issues = validateWithCore(this.graph, this.bounds);
  }

  /**
   * Merge objects downloaded from the server (or imported from an OSM file) into
   * the working copy. They become part of the server baseline, so they are never
   * reported as local changes. Objects already present, including ones the user
   * edited or deleted, are left untouched. Returns how many objects were added.
   */
  mergeServerData(downloaded: Graph): number {
    const fresh = [...downloaded.all()].filter(
      (element) => !this.history.base.has(element.type, element.id) && !this.graph.has(element.type, element.id),
    );
    if (fresh.length === 0) return 0;
    this.history.adoptServerElements(fresh);
    for (const element of fresh) this.graph.set(cloneElement(element));
    this.validate();
    this.notify();
    return fresh.length;
  }

  acceptServerState(graph: Graph): void {
    this.history.accept(graph.clone());
    this.graph = graph.clone();
    this.selection.clear();
    this.validate();
    this.notify();
  }

  serialize(view?: EditorSnapshot['view']): EditorSnapshot {
    return {
      version: 1,
      graph: this.graph.toArray(),
      base: this.history.base.toArray(),
      ...(view ? { view } : {}),
      savedAt: new Date().toISOString(),
    };
  }

  static restore(snapshot: EditorSnapshot): EditorState {
    const base = Graph.from(snapshot.base);
    const state = new EditorState(base);
    state.graph = Graph.from(snapshot.graph);
    state.validate();
    return state;
  }

  isSelected(ref: ElementRef): boolean {
    return this.selection.has(elementKey(ref.type, ref.id));
  }
}
