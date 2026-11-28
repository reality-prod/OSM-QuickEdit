import { Graph } from './graph';
import { type Change, type ElementRef, type OsmElement, cloneElement, elementKey } from './types';

export interface HistoryEntry {
  graph: Graph;
  label: string;
  at: number;
}

const LIMIT = 200;

/** Undo/redo with a stable server baseline for diffing. */
export class History {
  base: Graph;
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private listeners = new Set<() => void>();

  constructor(base: Graph) {
    this.base = base.clone();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  record(before: Graph, label: string): void {
    this.past.push({ graph: before, label, at: Date.now() });
    if (this.past.length > LIMIT) this.past.shift();
    this.future = [];
    this.emit();
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoLabel(): string | undefined {
    return this.past.at(-1)?.label;
  }

  get redoLabel(): string | undefined {
    return this.future.at(-1)?.label;
  }

  get depth(): number {
    return this.past.length;
  }

  undo(current: Graph): Graph | undefined {
    const entry = this.past.pop();
    if (!entry) return undefined;
    this.future.push({ graph: current.clone(), label: entry.label, at: Date.now() });
    this.emit();
    return entry.graph;
  }

  redo(current: Graph): Graph | undefined {
    const entry = this.future.pop();
    if (!entry) return undefined;
    this.past.push({ graph: current.clone(), label: entry.label, at: Date.now() });
    this.emit();
    return entry.graph;
  }

  /**
   * Adopt freshly downloaded server objects into the baseline *and* every undo/redo
   * snapshot, so undoing an earlier edit never makes downloaded data look deleted.
   */
  adoptServerElements(elements: OsmElement[]): void {
    const targets = [this.base, ...this.past.map((entry) => entry.graph), ...this.future.map((entry) => entry.graph)];
    for (const target of targets) {
      for (const element of elements) {
        if (!target.has(element.type, element.id)) target.set(cloneElement(element));
      }
    }
  }

  /** Reset the server baseline after a successful upload. */
  accept(base: Graph): void {
    this.base = base.clone();
    this.past = [];
    this.future = [];
    this.emit();
  }

  /** Changes between the baseline and a graph, ready for OSM upload. */
  changes(current: Graph): Change[] {
    const changes: Change[] = [];
    for (const element of current.all()) {
      const original = this.base.get(element.type, element.id);
      if (!original) {
        changes.push({ action: 'create', element });
      } else if (JSON.stringify(original) !== JSON.stringify(element)) {
        changes.push({ action: 'update', element });
      }
    }
    for (const element of this.base.all()) {
      if (!current.has(element.type, element.id)) {
        changes.push({ action: 'delete', element });
      }
    }
    // Creates must be uploaded before updates; deletes last.
    const order = { create: 0, update: 1, delete: 2 };
    return changes.sort((a, b) => order[a.action] - order[b.action]);
  }

  /** Whether a specific element differs from the baseline. */
  isChanged(ref: ElementRef, current: Graph): boolean {
    const before = this.base.get(ref.type, ref.id);
    const after = current.get(ref.type, ref.id);
    return JSON.stringify(before) !== JSON.stringify(after);
  }

  changedRefs(current: Graph): Set<string> {
    const refs = new Set<string>();
    for (const change of this.changes(current)) refs.add(elementKey(change.element.type, change.element.id));
    return refs;
  }
}
