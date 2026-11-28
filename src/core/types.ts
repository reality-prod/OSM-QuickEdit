/** Core OSM types shared by the editor, API client and tests. */

export type ElementType = 'node' | 'way' | 'relation';
export type OsmId = number;
export type Tags = Record<string, string>;

export interface OsmMeta {
  version: number;
  changeset?: number;
  timestamp?: string;
  user?: string;
  uid?: number;
  visible?: boolean;
}

export interface OsmNode extends OsmMeta {
  type: 'node';
  id: OsmId;
  lat: number;
  lon: number;
  tags: Tags;
}

export interface OsmWay extends OsmMeta {
  type: 'way';
  id: OsmId;
  nodes: OsmId[];
  tags: Tags;
}

export interface RelationMember {
  type: ElementType;
  ref: OsmId;
  role: string;
}

export interface OsmRelation extends OsmMeta {
  type: 'relation';
  id: OsmId;
  members: RelationMember[];
  tags: Tags;
}

export type OsmElement = OsmNode | OsmWay | OsmRelation;

export interface Bounds {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

export interface Change {
  action: 'create' | 'update' | 'delete';
  element: OsmElement;
}

export interface ElementRef {
  type: ElementType;
  id: OsmId;
}

export const elementKey = (type: ElementType, id: OsmId): string => `${type}/${id}`;
export const refKey = (ref: ElementRef): string => elementKey(ref.type, ref.id);
export const isNew = (element: OsmElement): boolean => element.id < 0;

export function createNode(id: OsmId, lat: number, lon: number, tags: Tags = {}): OsmNode {
  return { type: 'node', id, lat, lon, tags: { ...tags }, version: 0 };
}

export function createWay(id: OsmId, nodes: OsmId[] = [], tags: Tags = {}): OsmWay {
  return { type: 'way', id, nodes: [...nodes], tags: { ...tags }, version: 0 };
}

export function createRelation(id: OsmId, members: RelationMember[] = [], tags: Tags = {}): OsmRelation {
  return { type: 'relation', id, members: members.map((m) => ({ ...m })), tags: { ...tags }, version: 0 };
}

export function cloneElement<T extends OsmElement>(element: T): T {
  return {
    ...element,
    tags: { ...element.tags },
    ...(element.type === 'way' ? { nodes: [...element.nodes] } : {}),
    ...(element.type === 'relation' ? { members: element.members.map((m) => ({ ...m })) } : {}),
  } as T;
}

export function displayName(element: OsmElement): string {
  const name = element.tags.name || element.tags['name:en'];
  if (name) return name;
  const kind = element.tags.highway || element.tags.building || element.tags.amenity || element.tags.natural || element.tags.type;
  return kind ? `${kind} ${element.type} #${Math.abs(element.id)}` : `${element.type} #${Math.abs(element.id)}`;
}
