import type { Bounds, OsmNode, OsmWay } from './types';

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (degrees: number): number => (degrees * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pointsLength(points: Array<{ lat: number; lon: number }>): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += haversine(points[i - 1], points[i]);
  return length;
}

export function wayLength(_way: OsmWay, nodes: OsmNode[]): number {
  return pointsLength(nodes);
}

/** Signed area in square metres (positive for counter-clockwise rings). */
export function polygonArea(nodes: Array<{ lat: number; lon: number }>): number {
  if (nodes.length < 3) return 0;
  const origin = nodes[0];
  let twiceArea = 0;
  for (let i = 1; i < nodes.length - 1; i++) {
    const a = localXY(origin, nodes[i]);
    const b = localXY(origin, nodes[i + 1]);
    twiceArea += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twiceArea) / 2;
}

function localXY(
  origin: { lat: number; lon: number },
  point: { lat: number; lon: number },
): { x: number; y: number } {
  return {
    x: toRad(point.lon - origin.lon) * EARTH_RADIUS_M * Math.cos(toRad(origin.lat)),
    y: toRad(point.lat - origin.lat) * EARTH_RADIUS_M,
  };
}

export function boundsOf(points: Array<{ lat: number; lon: number }>): Bounds | undefined {
  if (points.length === 0) return undefined;
  return points.reduce<Bounds>(
    (bounds, p) => ({
      minLat: Math.min(bounds.minLat, p.lat),
      minLon: Math.min(bounds.minLon, p.lon),
      maxLat: Math.max(bounds.maxLat, p.lat),
      maxLon: Math.max(bounds.maxLon, p.lon),
    }),
    { minLat: Infinity, minLon: Infinity, maxLat: -Infinity, maxLon: -Infinity },
  );
}

export function centroid(points: Array<{ lat: number; lon: number }>): { lat: number; lon: number } | undefined {
  if (points.length === 0) return undefined;
  const sum = points.reduce((acc, p) => ({ lat: acc.lat + p.lat, lon: acc.lon + p.lon }), { lat: 0, lon: 0 });
  return { lat: sum.lat / points.length, lon: sum.lon / points.length };
}

export function inBounds(bounds: Bounds, point: { lat: number; lon: number }): boolean {
  return (
    point.lat >= bounds.minLat && point.lat <= bounds.maxLat && point.lon >= bounds.minLon && point.lon <= bounds.maxLon
  );
}

/** Area of a bbox in square degrees, used to guard API map downloads. */
export function bboxArea(bounds: Bounds): number {
  return (bounds.maxLat - bounds.minLat) * (bounds.maxLon - bounds.minLon);
}

export function formatCoordinate(value: number): string {
  return value.toFixed(6).replace(/\.?0+$/, '');
}

export function formatDistance(metres: number): string {
  return metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(2)} km`;
}

export function formatArea(squareMetres: number): string {
  return squareMetres < 10_000
    ? `${Math.round(squareMetres)} m²`
    : `${(squareMetres / 10_000).toFixed(2)} ha`;
}

/** Point-in-polygon test in WGS84 coordinates. Boundary points count as inside. */
export function pointInPolygon(
  point: { lat: number; lon: number },
  ring: Array<{ lat: number; lon: number }>,
): boolean {
  if (ring.length < 3 || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return false;

  const meanLat = ring.reduce((sum, vertex) => sum + vertex.lat, 0) / ring.length;
  const scale = Math.cos(toRad(meanLat)) * EARTH_RADIUS_M;
  const origin = ring[0];
  const project = (vertex: { lat: number; lon: number }) => ({
    x: toRad(vertex.lon - origin.lon) * scale,
    y: toRad(vertex.lat - origin.lat) * EARTH_RADIUS_M,
  });
  const projectedPoint = project(point);
  const polygon = ring.map(project);
  let inside = false;

  for (let index = 0; index < polygon.length; index++) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared <= Number.EPSILON
      ? 0
      : Math.max(0, Math.min(1, (
        (projectedPoint.x - a.x) * dx + (projectedPoint.y - a.y) * dy
      ) / lengthSquared));

    if (Math.hypot(
      projectedPoint.x - a.x - t * dx,
      projectedPoint.y - a.y - t * dy,
    ) <= 1e-6) return true;

    if ((a.y > projectedPoint.y) !== (b.y > projectedPoint.y)) {
      const crossingX = ((b.x - a.x) * (projectedPoint.y - a.y)) / dy + a.x;
      if (projectedPoint.x < crossingX) inside = !inside;
    }
  }

  return inside;
}

/** Ramer-Douglas-Peucker simplification. Returns retained original point indices. */
export function simplifyPolylineIndices(
  points: Array<{ lat: number; lon: number }>,
  toleranceMeters: number,
): number[] {
  const count = points.length;
  if (count <= 2 || !Number.isFinite(toleranceMeters) || toleranceMeters <= 0) {
    return points.map((_, index) => index);
  }

  const meanLat = points.reduce((sum, point) => sum + point.lat, 0) / count;
  const scale = Math.cos(toRad(meanLat)) * EARTH_RADIUS_M;
  const origin = points[0];
  const projected = points.map((point) => ({
    x: toRad(point.lon - origin.lon) * scale,
    y: toRad(point.lat - origin.lat) * EARTH_RADIUS_M,
  }));
  const keep = new Array<boolean>(count).fill(false);
  keep[0] = true;
  keep[count - 1] = true;

  const distanceSquared = (
    point: { x: number; y: number },
    start: { x: number; y: number },
    end: { x: number; y: number },
  ): number => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared <= Number.EPSILON
      ? 0
      : Math.max(0, Math.min(1, (
        (point.x - start.x) * dx + (point.y - start.y) * dy
      ) / lengthSquared));
    return (point.x - start.x - t * dx) ** 2 + (point.y - start.y - t * dy) ** 2;
  };

  const stack: Array<[number, number]> = [[0, count - 1]];
  const threshold = toleranceMeters * toleranceMeters;
  while (stack.length) {
    const [start, end] = stack.pop()!;
    if (end <= start + 1) continue;

    let farthest = 0;
    let farthestIndex = -1;
    for (let index = start + 1; index < end; index++) {
      const distance = distanceSquared(projected[index], projected[start], projected[end]);
      if (distance > farthest) {
        farthest = distance;
        farthestIndex = index;
      }
    }

    if (farthest > threshold && farthestIndex >= 0) {
      keep[farthestIndex] = true;
      stack.push([start, farthestIndex], [farthestIndex, end]);
    }
  }

  return keep.flatMap((retained, index) => retained ? [index] : []);
}
