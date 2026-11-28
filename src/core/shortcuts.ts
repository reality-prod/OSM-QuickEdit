export interface Shortcut {
  id: string;
  keys: string[];
  label: string;
  group: 'Tools' | 'Edit' | 'View' | 'Panels' | 'Map';
}

/** Central shortcut registry: data-driven, like iD and JOSM. */
export const shortcuts: Shortcut[] = [
  { id: 'select', keys: ['V'], label: 'Select / move', group: 'Tools' },
  { id: 'node', keys: ['N'], label: 'Add node', group: 'Tools' },
  { id: 'line', keys: ['L'], label: 'Draw line', group: 'Tools' },
  { id: 'area', keys: ['A'], label: 'Draw area', group: 'Tools' },
  { id: 'delete', keys: ['⌫'], label: 'Delete tool', group: 'Tools' },
  { id: 'undo', keys: ['Z'], label: 'Undo', group: 'Edit' },
  { id: 'redo', keys: ['⇧Z'], label: 'Redo', group: 'Edit' },
  { id: 'save', keys: ['S'], label: 'Save / upload', group: 'Edit' },
  { id: 'search', keys: ['F'], label: 'Search features', group: 'Panels' },
  { id: 'tags', keys: ['T'], label: 'Tag editor', group: 'Panels' },
  { id: 'validation', keys: ['E'], label: 'Validation issues', group: 'Panels' },
  { id: 'changes', keys: ['C'], label: 'Changes panel', group: 'Panels' },
  { id: 'layers', keys: ['B'], label: 'Imagery & layers', group: 'Panels' },
  { id: 'help', keys: ['?'], label: 'Keyboard shortcuts', group: 'View' },
  { id: 'theme', keys: ['D'], label: 'Toggle light / dark', group: 'View' },
  { id: 'zoom-in', keys: ['+'], label: 'Zoom in', group: 'Map' },
  { id: 'zoom-out', keys: ['-'], label: 'Zoom out', group: 'Map' },
  { id: 'finish', keys: ['Enter'], label: 'Finish drawing', group: 'Tools' },
  { id: 'cancel', keys: ['Esc'], label: 'Cancel drawing / deselect', group: 'Tools' },
];

export function shortcutLabel(id: string): string {
  const found = shortcuts.find((shortcut) => shortcut.id === id);
  if (!found) return '';
  return found.keys[0].replace('⌫', 'Del').replace('⇧', 'Shift+').replace('?', '?');
}
