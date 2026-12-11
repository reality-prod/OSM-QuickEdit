import { describe, expect, it } from 'vitest';
import { pointInPolygon, simplifyPolylineIndices } from '../src/core/geometry';

describe('vector geometry', () => {
  const square = [
    { lat: 0, lon: 0 },
    { lat: 0, lon: 0.01 },
    { lat: 0.01, lon: 0.01 },
    { lat: 0.01, lon: 0 },
  ];

  it('classifies polygon interior, exterior and boundary points', () => {
    expect(pointInPolygon({ lat: 0.005, lon: 0.005 }, square)).toBe(true);
    expect(pointInPolygon({ lat: 0.02, lon: 0.005 }, square)).toBe(false);
    expect(pointInPolygon({ lat: 0, lon: 0.005 }, square)).toBe(true);
    expect(pointInPolygon({ lat: 0, lon: 0 }, [])).toBe(false);
  });

  it('simplifies near-collinear vertices while preserving endpoints and bends', () => {
    const points = [
      { lat: 0, lon: 0 },
      { lat: 0.0003333, lon: 0.001 },
      { lat: 0.0007, lon: 0.002 },
      { lat: 0.001, lon: 0.003 },
    ];
    const kept = simplifyPolylineIndices(points, 2);
    expect(kept).toEqual([0, 2, 3]);
    expect(simplifyPolylineIndices(points, 0)).toEqual([0, 1, 2, 3]);
  });
});
