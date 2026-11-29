import type { Graph } from './graph';
import { type Bounds, type ElementRef, elementKey } from './types';

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  id: string;
  severity: Severity;
  message: string;
  detail?: string;
  refs: ElementRef[];
}

export type ValidationRule = (graph: Graph, bounds?: Bounds) => Issue[];

const ref = (type: ElementRef['type'], id: number): ElementRef => ({ type, id });

/** Guard against malformed tag keys; OSM keys are lower-case-ish and cannot be empty. */
const invalidKeys: ValidationRule = (graph) => {
  const issues: Issue[] = [];
  for (const element of graph.all()) {
    for (const key of Object.keys(element.tags)) {
      if (!key.trim() || /\s/.test(key) || key.length > 255 || key.startsWith('=')) {
        issues.push({
          id: `invalid-key-${elementKey(element.type, element.id)}-${key}`,
          severity: 'error',
          message: `Invalid tag key “${key}” on ${element.type} #${Math.abs(element.id)}.`,
          detail: 'Tag keys must be non-empty and must not contain spaces.',
          refs: [ref(element.type, element.id)],
        });
      }
    }
  }
  return issues;
};

const invalidCoordinates: ValidationRule = (graph) =>
  [...graph.ofType('node')]
    .filter((node) => !Number.isFinite(node.lat) || !Number.isFinite(node.lon) || Math.abs(node.lat) > 90 || Math.abs(node.lon) > 180)
    .map((node) => ({
      id: `invalid-coordinates-${node.id}`,
      severity: 'error' as const,
      message: 'Node coordinates are outside valid WGS84 bounds.',
      refs: [ref('node', node.id)],
    }));

const orphanNodes: ValidationRule = (graph) => {
  const issues: Issue[] = [];
  for (const node of graph.ofType('node')) {
    const used = graph.parentWays(node.id).length > 0 || graph.parentRelations({ type: 'node', id: node.id }).length > 0;
    if (!used && Object.keys(node.tags).length === 0) {
      issues.push({
        id: `orphan-node-${node.id}`,
        severity: 'warning',
        message: 'Unconnected, untagged node.',
        detail: 'Connect it to a way, add tags, or delete it.',
        refs: [ref('node', node.id)],
      });
    }
  }
  return issues;
};

const shortWays: ValidationRule = (graph) => {
  const issues: Issue[] = [];
  for (const way of graph.ofType('way')) {
    if (way.nodes.length < 2) {
      issues.push({
        id: `short-way-${way.id}`,
        severity: 'error',
        message: `Way ${Math.abs(way.id)} has fewer than two nodes.`,
        refs: [ref('way', way.id)],
      });
    }
    for (let i = 1; i < way.nodes.length; i++) {
      if (way.nodes[i] === way.nodes[i - 1]) {
        issues.push({
          id: `duplicate-node-${way.id}-${i}`,
          severity: 'error',
          message: `Way ${Math.abs(way.id)} visits the same node twice in a row.`,
          refs: [ref('way', way.id), ref('node', way.nodes[i])],
        });
      }
    }
  }
  return issues;
};

const untaggedFeatures: ValidationRule = (graph) => {
  const issues: Issue[] = [];
  for (const element of graph.all()) {
    if (element.type !== 'node' && Object.keys(element.tags).length === 0) {
      issues.push({
        id: `untagged-${elementKey(element.type, element.id)}`,
        severity: 'warning',
        message: `Untagged ${element.type} #${Math.abs(element.id)}.`,
        detail: 'What is it? Add tags with a preset so other mappers understand it.',
        refs: [ref(element.type, element.id)],
      });
    }
  }
  return issues;
};

const unclosedBuilding: ValidationRule = (graph) => {
  const issues: Issue[] = [];
  for (const way of graph.ofType('way')) {
    if (way.tags.building && !graph.isClosed(way)) {
      issues.push({
        id: `open-building-${way.id}`,
        severity: 'warning',
        message: 'Building outline is not closed.',
        detail: 'The last node should be the same as the first node.',
        refs: [ref('way', way.id)],
      });
    }
  }
  return issues;
};

const namedHighway: ValidationRule = (graph) => {
  const issues: Issue[] = [];
  for (const way of graph.ofType('way')) {
    const highway = way.tags.highway;
    if (highway && !['footway', 'path', 'cycleway', 'service', 'track', 'steps'].includes(highway) && !way.tags.name && !way.tags.ref) {
      issues.push({
        id: `unnamed-highway-${way.id}`,
        severity: 'info',
        message: `Major ${highway} has no name or reference.`,
        refs: [ref('way', way.id)],
      });
    }
  }
  return issues;
};

const missingNodes: ValidationRule = (graph) => {
  const issues: Issue[] = [];
  for (const way of graph.ofType('way')) {
    const missing = way.nodes.filter((id) => !graph.has('node', id));
    if (missing.length > 0) {
      issues.push({
        id: `missing-nodes-${way.id}`,
        severity: 'error',
        message: `Way ${Math.abs(way.id)} references ${missing.length} missing node(s).`,
        detail: 'Download the missing nodes before uploading this way.',
        refs: [ref('way', way.id)],
      });
    }
  }
  for (const relation of graph.ofType('relation')) {
    const missing = relation.members.filter((m) => !graph.has(m.type, m.ref));
    if (missing.length > 0) {
      issues.push({
        id: `missing-members-${relation.id}`,
        severity: 'error',
        message: `Relation ${Math.abs(relation.id)} references ${missing.length} missing member(s).`,
        refs: [ref('relation', relation.id)],
      });
    }
  }
  return issues;
};

const emptyRelations: ValidationRule = (graph) =>
  [...graph.ofType('relation')]
    .filter((relation) => relation.members.length === 0)
    .map((relation) => ({
      id: `empty-relation-${relation.id}`,
      severity: 'warning' as const,
      message: `Relation ${Math.abs(relation.id)} has no members.`,
      refs: [ref('relation', relation.id)],
    }));

const suspiciousValues: ValidationRule = (graph) => {
  const issues: Issue[] = [];
  for (const element of graph.all()) {
    for (const [key, value] of Object.entries(element.tags)) {
      if (/^(none|unknown|fixme|todo)$/i.test(value.trim())) {
        issues.push({
          id: `suspicious-${elementKey(element.type, element.id)}-${key}`,
          severity: 'info',
          message: `${key}=${value} may need a more specific value.`,
          refs: [ref(element.type, element.id)],
        });
      }
    }
  }
  return issues;
};

const edgeNodes: ValidationRule = (graph, bounds) => {
  if (!bounds) return [];
  return [...graph.ofType('node')]
    .filter((node) => {
      const margin = 0.00005;
      return (
        node.lat <= bounds.minLat + margin ||
        node.lat >= bounds.maxLat - margin ||
        node.lon <= bounds.minLon + margin ||
        node.lon >= bounds.maxLon - margin
      );
    })
    .map((node) => ({
      id: `edge-node-${node.id}`,
      severity: 'info' as const,
      message: 'Node lies at the edge of the downloaded area.',
      detail: 'Check beyond the boundary before connecting features.',
      refs: [ref('node', node.id)],
    }));
};

const deprecatedTags: ValidationRule = (graph) => {
  const deprecated: Record<string, string> = {
    'created_by': 'Use changeset tags instead.',
    'tiger:county': 'TIGER import tag; usually not needed on new objects.',
    'source:ref': 'Consider a more descriptive source tag.',
  };
  const issues: Issue[] = [];
  for (const element of graph.all()) {
    for (const key of Object.keys(element.tags)) {
      if (key in deprecated) {
        issues.push({
          id: `deprecated-${elementKey(element.type, element.id)}-${key}`,
          severity: 'info',
          message: `Tag “${key}” is deprecated.`,
          detail: deprecated[key],
          refs: [ref(element.type, element.id)],
        });
      }
    }
  }
  return issues;
};

export const rules: ValidationRule[] = [
  invalidKeys,
  invalidCoordinates,
  missingNodes,
  shortWays,
  orphanNodes,
  untaggedFeatures,
  unclosedBuilding,
  namedHighway,
  emptyRelations,
  suspiciousValues,
  deprecatedTags,
  edgeNodes,
];

const missingRelationType: ValidationRule = (graph) =>
  [...graph.ofType('relation')]
    .filter((relation) => !relation.tags.type)
    .map((relation) => ({
      id: `missing-type-${relation.id}`,
      severity: 'info' as const,
      message: `Relation ${Math.abs(relation.id)} has no type tag.`,
      refs: [ref('relation', relation.id)],
    }));

export function validateGraph(graph: Graph, bounds?: Bounds): Issue[] {
  return [...rules.flatMap((rule) => rule(graph, bounds)), ...missingRelationType(graph)].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
}

export function issuesFor(issues: Issue[], target: ElementRef): Issue[] {
  const key = elementKey(target.type, target.id);
  return issues.filter((issue) => issue.refs.some((r) => elementKey(r.type, r.id) === key));
}

export function countBySeverity(issues: Issue[]): Record<Severity, number> {
  return issues.reduce(
    (counts, issue) => ({ ...counts, [issue.severity]: counts[issue.severity] + 1 }),
    { error: 0, warning: 0, info: 0 },
  );
}
