import type { Tags } from '../core/types';

/** Cartographic classification of OSM tags, in the spirit of iD's feature styling. */

export interface WayStyle {
  /** CSS class suffix; colours live in editor.css. */
  kind: string;
  /** Stroke width at zoom 17, in px. */
  width: number;
  /** Draw a darker casing under the line. */
  casing: boolean;
  /** Stacking order: lower is drawn first. */
  layer: number;
  /** True when closed ways of this kind are filled areas. */
  areaLike: boolean;
}

const ROADS: Record<string, { width: number; layer: number }> = {
  motorway: { width: 9, layer: 70 },
  motorway_link: { width: 6, layer: 69 },
  trunk: { width: 8.5, layer: 68 },
  trunk_link: { width: 6, layer: 67 },
  primary: { width: 8, layer: 66 },
  primary_link: { width: 5.5, layer: 65 },
  secondary: { width: 7.5, layer: 64 },
  secondary_link: { width: 5.5, layer: 63 },
  tertiary: { width: 7, layer: 62 },
  tertiary_link: { width: 5, layer: 61 },
  unclassified: { width: 6, layer: 60 },
  residential: { width: 6, layer: 59 },
  living_street: { width: 5, layer: 58 },
  service: { width: 3.6, layer: 57 },
  pedestrian: { width: 4.5, layer: 56 },
  track: { width: 3.4, layer: 55 },
};
const PATHS = new Set(['footway', 'path', 'cycleway', 'bridleway', 'steps', 'corridor']);
const WATER_AREAS = new Set(['water', 'bay', 'wetland']);

export function classifyWay(tags: Tags, closed: boolean): WayStyle {
  const highway = tags.highway;
  if (highway && ROADS[highway]) {
    const road = ROADS[highway];
    // Closed pedestrian ways are plazas.
    if (closed && (highway === 'pedestrian' || highway === 'service') && tags.area === 'yes') {
      return { kind: 'area-paved', width: 1.5, casing: false, layer: 12, areaLike: true };
    }
    return { kind: `hw-${highway.replace('_link', '')}${highway.endsWith('_link') ? ' hw-link' : ''}`, width: road.width, casing: true, layer: road.layer, areaLike: false };
  }
  if (highway && PATHS.has(highway)) {
    return { kind: `hw-path hw-${highway}`, width: highway === 'steps' ? 4 : 2.6, casing: false, layer: 54, areaLike: false };
  }
  if (highway) return { kind: 'hw-other', width: 3, casing: true, layer: 53, areaLike: false };
  if (tags.railway && tags.railway !== 'platform') return { kind: 'railway', width: 3, casing: true, layer: 50, areaLike: false };
  if (tags.waterway) return { kind: 'waterway', width: tags.waterway === 'river' || tags.waterway === 'canal' ? 6 : 3, casing: false, layer: 40, areaLike: false };
  if (tags.building || tags['building:part']) return { kind: 'building', width: 2, casing: false, layer: 30, areaLike: true };
  if (tags.natural && WATER_AREAS.has(tags.natural) || tags.landuse === 'reservoir' || tags.landuse === 'basin') {
    return { kind: 'water', width: 2, casing: false, layer: 10, areaLike: true };
  }
  if (tags.natural === 'wood' || tags.landuse === 'forest') return { kind: 'wood', width: 2, casing: false, layer: 8, areaLike: true };
  if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.landuse === 'grass' || tags.landuse === 'meadow' || tags.natural === 'grassland' || tags.leisure === 'playground') {
    return { kind: 'park', width: 2, casing: false, layer: 9, areaLike: true };
  }
  if (tags.leisure === 'pitch' || tags.leisure === 'sports_centre' || tags.leisure === 'stadium') return { kind: 'pitch', width: 2, casing: false, layer: 14, areaLike: true };
  if (tags.amenity === 'parking' || tags.highway === 'services') return { kind: 'parking', width: 2, casing: false, layer: 12, areaLike: true };
  if (tags.landuse === 'farmland' || tags.landuse === 'orchard' || tags.landuse === 'vineyard' || tags.landuse === 'allotments') return { kind: 'farm', width: 2, casing: false, layer: 6, areaLike: true };
  if (tags.landuse) return { kind: 'landuse', width: 2, casing: false, layer: 5, areaLike: true };
  if (tags.barrier) return { kind: 'barrier', width: 1.8, casing: false, layer: 52, areaLike: false };
  if (tags.power) return { kind: 'power', width: 1.5, casing: false, layer: 51, areaLike: false };
  if (tags.amenity || tags.shop || tags.leisure || tags.tourism || tags.natural || tags.place) {
    return { kind: 'feature-area', width: 2, casing: false, layer: 15, areaLike: true };
  }
  return { kind: Object.keys(tags).length ? 'tagged' : 'untagged', width: 2.4, casing: false, layer: 20, areaLike: true };
}

/** Scale line widths with zoom so roads stay legible when zoomed out and not bloated up close. */
export function zoomScale(zoom: number): number {
  if (zoom <= 14) return 0.45;
  if (zoom >= 21) return 2.3;
  return Math.pow(2, (zoom - 17) * 0.42);
}

/** Zoom level at which vertices of unselected ways stop being hidden clutter. */
export const VERTEX_ZOOM = 17;
