export interface Shortcut {
  id: string;
  keys: string[];
  label: string;
  group: 'Tools' | 'Drawing' | 'Edit' | 'View' | 'Panels' | 'Map';
}

/** Central shortcut registry: data-driven, like iD and JOSM. */
export const shortcuts: Shortcut[] = [
  { id: 'select', keys: ['V'], label: 'Select / browse', group: 'Tools' },
  { id: 'node', keys: ['1', 'N'], label: 'Add a point', group: 'Tools' },
  { id: 'line', keys: ['2', 'L'], label: 'Draw a line', group: 'Tools' },
  { id: 'area', keys: ['3', 'A'], label: 'Draw an area', group: 'Tools' },
  { id: 'finish', keys: ['Enter'], label: 'Finish drawing', group: 'Drawing' },
  { id: 'back', keys: ['⌫'], label: 'Remove last point', group: 'Drawing' },
  { id: 'cancel', keys: ['Esc'], label: 'Cancel / deselect', group: 'Drawing' },
  { id: 'nosnap', keys: ['Alt'], label: 'Hold to turn off snapping', group: 'Drawing' },
  { id: 'delete', keys: ['⌫'], label: 'Delete selection', group: 'Edit' },
  { id: 'split', keys: ['X'], label: 'Split line at vertex', group: 'Edit' },
  { id: 'reverse', keys: ['R'], label: 'Reverse line', group: 'Edit' },
  { id: 'merge', keys: ['M'], label: 'Merge two lines', group: 'Edit' },
  { id: 'square', keys: ['Q'], label: 'Square a four-corner area', group: 'Edit' },
  { id: 'multi', keys: ['⇧ Click'], label: 'Add to selection', group: 'Edit' },
  { id: 'undo', keys: ['Z'], label: 'Undo', group: 'Edit' },
  { id: 'redo', keys: ['⇧Z'], label: 'Redo', group: 'Edit' },
  { id: 'save', keys: ['S'], label: 'Review and upload', group: 'Edit' },
  { id: 'search', keys: ['F'], label: 'Search features', group: 'Panels' },
  { id: 'tags', keys: ['T'], label: 'Features and tags', group: 'Panels' },
  { id: 'validation', keys: ['E'], label: 'Issues', group: 'Panels' },
  { id: 'changes', keys: ['C'], label: 'Changes', group: 'Panels' },
  { id: 'layers', keys: ['B'], label: 'Background and map data', group: 'Panels' },
  { id: 'help', keys: ['?'], label: 'Keyboard shortcuts', group: 'View' },
  { id: 'theme', keys: ['D'], label: 'Toggle light / dark', group: 'View' },
  { id: 'zoom-in', keys: ['+'], label: 'Zoom in', group: 'Map' },
  { id: 'zoom-out', keys: ['-'], label: 'Zoom out', group: 'Map' },
];

export function shortcutLabel(id: string): string {
  const found = shortcuts.find((shortcut) => shortcut.id === id);
  if (!found) return '';
  return found.keys[0].replace('⌫', 'Del').replace('⇧', 'Shift+').replace('?', '?');
}
