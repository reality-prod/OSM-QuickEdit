import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import { History } from '../src/core/history';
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
