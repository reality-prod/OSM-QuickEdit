import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import { History } from '../src/core/history';
import { EditorState } from '../src/core/state';
import { createNode, createWay } from '../src/core/types';

describe('History', () => {
  it('supports undo and redo with labels', () => {
    const base = Graph.from([createNode(1, 1, 1)]);
    const history = new History(base);
    const before = base.clone();
    const current = before.clone();
    current.set(createNode(-1, 2, 2));

    history.record(before, 'Add node');
    expect(history.canUndo).toBe(true);
    expect(history.undoLabel).toBe('Add node');
    expect(history.undo(current)!.toArray()).toEqual(base.toArray());
    expect(history.canRedo).toBe(true);
    expect(history.redo(base)!.toArray()).toEqual(current.toArray());
  });

  it('computes a deterministic upload diff', () => {
    const base = Graph.from([
      createNode(1, 0, 0),
      createNode(2, 0, 1),
      createWay(3, [1, 2], { highway: 'service' }),
    ]);
    const head = base.clone();
    head.node(1)!.lat = 0.5;
    head.delete('way', 3);
    head.set(createNode(-1, 5, 5));

    const changes = new History(base).changes(head);
    expect(changes.map((change) => change.action)).toEqual(['create', 'update', 'delete']);
    expect(changes[0].element.id).toBe(-1);
    expect(changes[1].element.id).toBe(1);
    expect(changes[2].element.id).toBe(3);
  });

  it('clears history when the server baseline is accepted', () => {
    const history = new History(new Graph());
    history.record(new Graph(), 'Add node');
    history.accept(new Graph());
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });
});

describe('server data merging', () => {
  it('adds downloaded objects to the baseline so they are not reported as changes', async () => {
    const { EditorState } = await import('../src/core/state');
    const { Graph } = await import('../src/core/graph');
    const { createNode } = await import('../src/core/types');
    const { addNode } = await import('../src/core/operations');
    const state = new EditorState(new Graph());
    state.perform('Add node', (graph) => {
      addNode(graph, 1, 1);
    });
    const downloaded = Graph.from([{ ...createNode(100, 2, 2), version: 4 }]);
    expect(state.mergeServerData(downloaded)).toBe(1);
    expect(state.history.changes(state.graph).map((change) => change.action)).toEqual(['create']);

    // Undoing the earlier edit must not make downloaded data look deleted.
    state.undo();
    expect(state.graph.has('node', 100)).toBe(true);
    expect(state.history.changes(state.graph)).toEqual([]);

    // Re-downloading never overwrites or duplicates.
    expect(state.mergeServerData(downloaded)).toBe(0);
  });

  it('leaves objects the user deleted locally alone', async () => {
    const { EditorState } = await import('../src/core/state');
    const { Graph } = await import('../src/core/graph');
    const { createNode } = await import('../src/core/types');
    const server = Graph.from([{ ...createNode(7, 3, 3), version: 2 }]);
    const state = new EditorState(server);
    state.perform('Delete', (graph) => graph.delete('node', 7));
    expect(state.mergeServerData(server)).toBe(0);
    expect(state.graph.has('node', 7)).toBe(false);
    expect(state.history.changes(state.graph).map((change) => change.action)).toEqual(['delete']);
  });
});

describe('atomic editor transactions', () => {
  it('does not expose a partially applied graph when an operation throws', () => {
    const state = new EditorState(Graph.from([createNode(1, 1, 1)]));
    const before = state.graph.toArray();

    expect(() =>
      state.perform('Broken operation', (graph) => {
        graph.node(1)!.lat = 42;
        graph.set(createNode(-1, 2, 2));
        throw new Error('operation failed');
      }),
    ).toThrow('operation failed');

    expect(state.graph.toArray()).toEqual(before);
    expect(state.history.canUndo).toBe(false);
  });

  it('does not create history entries for operations that do not change the graph', () => {
    const state = new EditorState(Graph.from([createNode(1, 1, 1)]));
    state.perform('No-op', (graph) => {
      graph.node(1)!.lat = 1;
    });
    expect(state.history.canUndo).toBe(false);
  });
});
