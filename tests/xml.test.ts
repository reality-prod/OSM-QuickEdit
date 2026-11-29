// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Graph } from '../src/core/graph';
import {
  applyDiffResult,
  parseDiffResult,
  parseOsmXml,
  serializeChangesetTags,
  serializeOsmChange,
  serializeOsmDocument,
} from '../src/core/xml';
import { createNode, createWay } from '../src/core/types';

const osm = `<?xml version="1.0"?><osm version="0.6">
  <node id="1" version="2" lat="48.1" lon="2.2"><tag k="name" v="Café &amp; Co"/></node>
  <node id="2" version="1" lat="48.2" lon="2.3"/>
  <way id="3" version="4"><nd ref="1"/><nd ref="2"/><tag k="highway" v="footway"/></way>
</osm>`;

describe('OSM XML', () => {
  it('parses nodes, ways, tags and metadata', () => {
    const graph = parseOsmXml(osm);
    expect(graph.size).toBe(3);
    expect(graph.node(1)!.tags.name).toBe('Café & Co');
    expect(graph.node(1)!.version).toBe(2);
    expect(graph.way(3)!.nodes).toEqual([1, 2]);
  });

  it('writes an osmChange document with the API-correct sections', () => {
    const base = Graph.from([createNode(1, 0, 0), createNode(2, 0, 1), createWay(3, [1, 2], {})]);
    const head = base.clone();
    head.node(1)!.lat = 1;
    head.delete('way', 3);
    head.set(createNode(-1, 9, 9));

    const changes = [
      { action: 'create' as const, element: head.node(-1)! },
      { action: 'update' as const, element: head.node(1)! },
      { action: 'delete' as const, element: base.way(3)! },
    ];
    const xml = serializeOsmChange(changes, 77);
    expect(xml).toContain('<osmChange version="0.6" generator="QuickEdit">');
    expect(xml).toContain('<create>');
    expect(xml).toContain('<modify>');
    expect(xml).toContain('<delete if-unused="true">');
    expect(xml).toContain('changeset="77"');
    expect(xml).not.toContain('<update>');
  });

  it('parses diffResult and remaps new IDs and versions', () => {
    const result = parseDiffResult(
      `<diffResult version="0.6"><node old_id="-1" new_id="101" new_version="1"/><node old_id="1" new_id="1" new_version="3"/></diffResult>`,
    );
    expect(result).toEqual([
      { type: 'node', oldId: -1, newId: 101, version: 1 },
      { type: 'node', oldId: 1, newId: 1, version: 3 },
    ]);
    const graph = Graph.from([createNode(-1, 1, 1), createNode(1, 0, 0), createWay(-2, [-1, 1], {})]);
    const reconciled = applyDiffResult(graph, result);
    expect(reconciled.has('node', -1)).toBe(false);
    expect(reconciled.node(101)!.version).toBe(1);
    expect(reconciled.node(1)!.version).toBe(3);
    expect(reconciled.way(-2)!.nodes).toEqual([101, 1]);
  });

  it('round-trips a full OSM document and writes changeset tags', () => {
    const graph = parseOsmXml(osm);
    const exported = serializeOsmDocument(graph);
    expect(parseOsmXml(exported).size).toBe(3);
    const changeset = serializeChangesetTags({ comment: 'Fixed a café', imagery_used: 'Esri World Imagery' });
    expect(changeset).toContain('k="imagery_used" v="Esri World Imagery"');
  });
});

describe('strict OSM XML import', () => {
  it('rejects unrelated roots, malformed IDs, missing references and invalid coordinates', () => {
    expect(() => parseOsmXml('<not-osm/>')).toThrow(/Expected <osm>/);
    expect(() => parseOsmXml('<osm><node lat="0" lon="0"/></osm>')).toThrow(/missing id/);
    expect(() => parseOsmXml('<osm><way id="1"><nd/></way></osm>')).toThrow(/missing ref/);
    expect(() => parseOsmXml('<osm><node id="1" lat="91" lon="0"/></osm>')).toThrow(/WGS84/);
    expect(() => parseOsmXml('<osm><node id="1" lat="0" lon="0"/><node id="1" lat="1" lon="1"/></osm>')).toThrow(/duplicate/);
  });
});
