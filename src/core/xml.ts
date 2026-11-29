import { Graph } from './graph';
import {
  type Change,
  type ElementRef,
  type OsmElement,
  type OsmId,
  type RelationMember,
  type Tags,
  createNode,
  createRelation,
  createWay,
} from './types';

/** XML helpers for the OSM API v0.6. Parsing uses the browser's DOMParser. */

export function escapeXml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function metaAttributes(element: Element): {
  version: number;
  changeset?: number;
  timestamp?: string;
  user?: string;
  uid?: number;
  visible?: boolean;
} {
  const attr = (name: string) => element.getAttribute(name) ?? undefined;
  return {
    version: Number(attr('version') ?? 0),
    ...(attr('changeset') ? { changeset: Number(attr('changeset')) } : {}),
    ...(attr('timestamp') ? { timestamp: attr('timestamp') } : {}),
    ...(attr('user') ? { user: attr('user') } : {}),
    ...(attr('uid') ? { uid: Number(attr('uid')) } : {}),
    ...(attr('visible') ? { visible: attr('visible') === 'true' } : {}),
  };
}

function tagsFrom(element: Element, allowedChildren: string[] = []): Tags {
  const tags: Tags = {};
  for (const child of Array.from(element.children)) {
    if (child.tagName === 'tag') {
      const key = child.getAttribute('k');
      const value = child.getAttribute('v');
      if (key === null || value === null) throw new Error('Invalid OSM XML: tag is missing k or v.');
      tags[key] = value;
    } else if (!allowedChildren.includes(child.tagName)) {
      throw new Error(`Invalid OSM XML: unexpected <${child.tagName}> inside <${element.tagName}>.`);
    }
  }
  return tags;
}

function tagsToXml(tags: Tags, indent: string): string {
  return Object.entries(tags)
    .map(([key, value]) => `${indent}<tag k="${escapeXml(key)}" v="${escapeXml(value)}"/>`)
    .join('\n');
}

export function parseOsmXml(text: string): Graph {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  const error = doc.querySelector('parsererror');
  if (error) throw new Error(`Invalid OSM XML: ${error.textContent?.slice(0, 200) ?? 'parse error'}`);
  const root = doc.documentElement;
  if (root.tagName !== 'osm') throw new Error(`Expected <osm> root, got <${root.tagName}>`);

  const integerAttribute = (element: Element, name: string, context: string): number => {
    const raw = element.getAttribute(name);
    if (raw === null || raw.trim() === '') throw new Error(`Invalid OSM XML: ${context} is missing ${name}.`);
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) throw new Error(`Invalid OSM XML: ${context} has an invalid ${name}.`);
    return value;
  };
  const finiteAttribute = (element: Element, name: string, context: string): number => {
    const raw = element.getAttribute(name);
    if (raw === null || raw.trim() === '') throw new Error(`Invalid OSM XML: ${context} is missing ${name}.`);
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error(`Invalid OSM XML: ${context} has an invalid ${name}.`);
    return value;
  };
  const metadata = (element: Element) => {
    const parsed = metaAttributes(element);
    if (!Number.isSafeInteger(parsed.version) || parsed.version < 0) {
      throw new Error('Invalid OSM XML: element has an invalid version.');
    }
    for (const name of ['version', 'changeset', 'uid']) {
      const raw = element.getAttribute(name);
      if (raw !== null && raw.trim() === '') throw new Error(`Invalid OSM XML: element has an empty ${name}.`);
    }
    const visible = element.getAttribute('visible');
    if (visible !== null && visible !== 'true' && visible !== 'false') {
      throw new Error('Invalid OSM XML: visible must be true or false.');
    }
    if (parsed.changeset !== undefined && !Number.isSafeInteger(parsed.changeset)) {
      throw new Error('Invalid OSM XML: element has an invalid changeset ID.');
    }
    if (parsed.uid !== undefined && !Number.isSafeInteger(parsed.uid)) {
      throw new Error('Invalid OSM XML: element has an invalid user ID.');
    }
    return parsed;
  };
  const graph = new Graph();
  const insert = (element: OsmElement): void => {
    if (graph.has(element.type, element.id)) {
      throw new Error(`Invalid OSM XML: duplicate ${element.type} ID ${element.id}.`);
    }
    graph.set(element);
  };

  // OSM primitives are direct children of <osm>; their nd/member/tag records
  // are direct children of each primitive. Restricting traversal to those
  // levels avoids accidentally accepting nested or unrelated XML elements.
  for (const child of Array.from(root.children)) {
    if (child.tagName === 'node') {
      const context = 'node';
      const id = integerAttribute(child, 'id', context);
      const lat = finiteAttribute(child, 'lat', context);
      const lon = finiteAttribute(child, 'lon', context);
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        throw new Error(`Invalid OSM XML: node ${id} has coordinates outside WGS84 bounds.`);
      }
      insert({ ...createNode(id, lat, lon, tagsFrom(child)), ...metadata(child) });
    } else if (child.tagName === 'way') {
      const id = integerAttribute(child, 'id', 'way');
      const nodes = Array.from(child.children)
        .filter((element) => element.tagName === 'nd')
        .map((nd) => integerAttribute(nd, 'ref', `way ${id} node reference`));
      insert({ ...createWay(id, nodes, tagsFrom(child, ['nd'])), ...metadata(child) });
    } else if (child.tagName === 'relation') {
      const id = integerAttribute(child, 'id', 'relation');
      const members: RelationMember[] = Array.from(child.children)
        .filter((element) => element.tagName === 'member')
        .map((member) => {
          const type = member.getAttribute('type');
          if (type !== 'node' && type !== 'way' && type !== 'relation') {
            throw new Error(`Invalid OSM XML: relation ${id} has an invalid member type.`);
          }
          return {
            type,
            ref: integerAttribute(member, 'ref', `relation ${id} member`),
            role: member.getAttribute('role') ?? '',
          };
        });
      insert({ ...createRelation(id, members, tagsFrom(child, ['member'])), ...metadata(child) });
    }
  }
  return graph;
}

export function elementToXml(element: OsmElement, indent = '    ', includeVersion = true): string {
  const meta = `id="${element.id}"${includeVersion ? ` version="${element.version}"` : ''}${
    element.changeset ? ` changeset="${element.changeset}"` : ''
  }`;
  const tags = tagsToXml(element.tags, `${indent}  `);
  if (element.type === 'node') {
    return `${indent}<node ${meta} lat="${element.lat.toFixed(7)}" lon="${element.lon.toFixed(7)}">${
      tags ? `\n${tags}\n${indent}` : ''
    }</node>`;
  }
  if (element.type === 'way') {
    const nds = element.nodes.map((ref) => `${indent}  <nd ref="${ref}"/>`).join('\n');
    return `${indent}<way ${meta}>${nds ? `\n${nds}` : ''}${tags ? `\n${tags}` : ''}\n${indent}</way>`;
  }
  const members = element.members
    .map((m) => `${indent}  <member type="${m.type}" ref="${m.ref}" role="${escapeXml(m.role)}"/>`)
    .join('\n');
  return `${indent}<relation ${meta}>${members ? `\n${members}` : ''}${tags ? `\n${tags}` : ''}\n${indent}</relation>`;
}

/** Build the <osmChange> document for changeset upload. */
export function serializeOsmChange(changes: Change[], changesetId: number): string {
  const sections = ([['create', 'create'], ['update', 'modify'], ['delete', 'delete']] as const)
    .map(([action, section]) => {
      const typeOrder: ElementRef['type'][] =
        action === 'delete' ? ['relation', 'way', 'node'] : ['node', 'way', 'relation'];
      const elements = changes
        .filter((change) => change.action === action)
        .sort((a, b) => typeOrder.indexOf(a.element.type) - typeOrder.indexOf(b.element.type));
      if (elements.length === 0) return '';
      const withChangeset = elements.map((change) => ({
        ...change.element,
        changeset: changesetId,
      })) as OsmElement[];
      const attributes = action === 'delete' ? ' if-unused="true"' : '';
      return `  <${section}${attributes}>\n${withChangeset
        .map((element) => elementToXml(element, '    ', action !== 'create'))
        .join('\n')}\n  </${section}>`;
    })
    .filter(Boolean);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<osmChange version="0.6" generator="QuickEdit">\n${sections.join('\n')}\n</osmChange>`;
}

export function serializeChangesetTags(tags: Tags): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6" generator="QuickEdit">\n  <changeset>\n${tagsToXml(tags, '    ')}\n  </changeset>\n</osm>`;
}

/** Full OSM document, used for local file export and import round-trips. */
export function serializeOsmDocument(graph: Graph): string {
  const elements = [...graph.all()]
    .map((element) => elementToXml(element, '  '))
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6" generator="QuickEdit">\n${elements}\n</osm>`;
}

export interface DiffResult {
  type: ElementRef['type'];
  oldId: OsmId;
  newId?: OsmId;
  version?: number;
}

/** Parse the <diffResult> returned by changeset upload. */
export function parseDiffResult(text: string): DiffResult[] {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('Invalid diffResult XML from OSM API');
  const root = doc.documentElement;
  if (root.tagName !== 'diffResult') {
    throw new Error(`Expected <diffResult> response, got <${root.tagName}>.`);
  }

  const integerAttribute = (element: Element, name: string, required: boolean): number | undefined => {
    const raw = element.getAttribute(name);
    if (raw === null) {
      if (required) throw new Error(`diffResult entry is missing ${name}.`);
      return undefined;
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) throw new Error(`diffResult entry has an invalid ${name}.`);
    return value;
  };

  const seen = new Set<string>();
  return Array.from(root.children).map((child) => {
    if (child.tagName !== 'node' && child.tagName !== 'way' && child.tagName !== 'relation') {
      throw new Error(`Unexpected <${child.tagName}> in diffResult.`);
    }
    const type = child.tagName as ElementRef['type'];
    const oldId = integerAttribute(child, 'old_id', true)!;
    const key = `${type}/${oldId}`;
    if (seen.has(key)) throw new Error(`Duplicate diffResult entry for ${key}.`);
    seen.add(key);
    const newId = integerAttribute(child, 'new_id', false);
    const version = integerAttribute(child, 'new_version', false) ?? integerAttribute(child, 'version', false);
    if (version !== undefined && version < 1) throw new Error(`diffResult entry for ${key} has an invalid version.`);
    return {
      type,
      oldId,
      ...(newId !== undefined ? { newId } : {}),
      ...(version !== undefined ? { version } : {}),
    };
  });
}

/** Apply diffResult ids/versions to a graph (new objects get their server ids). */
export function applyDiffResult(graph: Graph, result: DiffResult[]): Graph {
  const next = new Graph();
  const idMap = new Map<string, OsmId>();
  for (const entry of result) {
    if (entry.newId !== undefined) idMap.set(`${entry.type}/${entry.oldId}`, entry.newId);
  }
  const mapRef = (type: RelationMember['type'], id: OsmId): OsmId => idMap.get(`${type}/${id}`) ?? id;
  const versionOf = (element: OsmElement): number =>
    result.find((entry) => entry.type === element.type && entry.oldId === element.id)?.version ?? element.version;

  for (const element of graph.all()) {
    const id = mapRef(element.type, element.id);
    if (next.has(element.type, id)) {
      throw new Error(`diffResult maps more than one ${element.type} to server ID ${id}.`);
    }
    if (element.type === 'node') {
      next.set({ ...element, id, version: versionOf(element) });
    } else if (element.type === 'way') {
      next.set({ ...element, id, version: versionOf(element), nodes: element.nodes.map((ref) => mapRef('node', ref)) });
    } else {
      next.set({
        ...element,
        id,
        version: versionOf(element),
        members: element.members.map((member) => ({ ...member, ref: mapRef(member.type, member.ref) })),
      });
    }
  }
  return next;
}
