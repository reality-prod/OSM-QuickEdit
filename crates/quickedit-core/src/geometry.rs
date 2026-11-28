//! Geospatial calculations used by validation and the editor's status bar.
use crate::osm::{Element, Id};

const EARTH_RADIUS_M: f64 = 6_371_008.8;

fn to_rad(degrees: f64) -> f64 {
    degrees * std::f64::consts::PI / 180.0
}

pub fn haversine(a: (f64, f64), b: (f64, f64)) -> f64 {
    let d_lat = to_rad(b.0 - a.0);
    let d_lon = to_rad(b.1 - a.1);
    let lat1 = to_rad(a.0);
    let lat2 = to_rad(b.0);
    let h = (d_lat / 2.0).sin().powi(2) + lat1.cos() * lat2.cos() * (d_lon / 2.0).sin().powi(2);
    2.0 * EARTH_RADIUS_M * h.sqrt().min(1.0).asin()
}

pub fn way_length(points: &[(f64, f64)]) -> f64 {
    points
        .windows(2)
        .map(|pair| haversine(pair[0], pair[1]))
        .sum()
}

/// Absolute area of a polygon in square metres (local tangent plane approximation).
pub fn polygon_area(points: &[(f64, f64)]) -> f64 {
    if points.len() < 3 {
        return 0.0;
    }
    let origin = points[0];
    let local = |point: (f64, f64)| {
        (
            to_rad(point.1 - origin.1) * EARTH_RADIUS_M * to_rad(origin.0).cos(),
            to_rad(point.0 - origin.0) * EARTH_RADIUS_M,
        )
    };
    let mut twice_area = 0.0;
    for i in 1..points.len() - 1 {
        let (ax, ay) = local(points[i]);
        let (bx, by) = local(points[i + 1]);
        twice_area += ax * by - bx * ay;
    }
    (twice_area / 2.0).abs()
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Bounds {
    pub min_lat: f64,
    pub min_lon: f64,
    pub max_lat: f64,
    pub max_lon: f64,
}

impl Bounds {
    pub fn from_points(points: &[(f64, f64)]) -> Option<Self> {
        let first = *points.first()?;
        let mut bounds = Self {
            min_lat: first.0,
            min_lon: first.1,
            max_lat: first.0,
            max_lon: first.1,
        };
        for &(lat, lon) in points {
            bounds.min_lat = bounds.min_lat.min(lat);
            bounds.max_lat = bounds.max_lat.max(lat);
            bounds.min_lon = bounds.min_lon.min(lon);
            bounds.max_lon = bounds.max_lon.max(lon);
        }
        Some(bounds)
    }

    pub fn area(&self) -> f64 {
        (self.max_lat - self.min_lat) * (self.max_lon - self.min_lon)
    }

    pub fn contains(&self, lat: f64, lon: f64) -> bool {
        lat >= self.min_lat && lat <= self.max_lat && lon >= self.min_lon && lon <= self.max_lon
    }
}

pub fn element_bounds(element: &Element) -> Option<Bounds> {
    match element {
        Element::Node { lat, lon, .. } => Bounds::from_points(&[(*lat, *lon)]),
        Element::Way { .. } => None,
        Element::Relation { .. } => None,
    }
}

pub fn graph_bounds(points: &[(Id, f64, f64)]) -> Option<Bounds> {
    Bounds::from_points(
        &points
            .iter()
            .map(|(_, lat, lon)| (*lat, *lon))
            .collect::<Vec<_>>(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn haversine_known_distance() {
        // London to Paris ≈ 343,600 m.
        let distance = haversine((51.5074, -0.1278), (48.8566, 2.3522));
        assert!((distance - 343_600.0).abs() < 2_000.0, "{distance}");
    }

    #[test]
    fn way_length_and_area() {
        let line = [(0.0, 0.0), (0.0, 0.01), (0.01, 0.01)];
        assert!((way_length(&line) - 2224.0).abs() < 5.0);
        let square = [
            (0.0, 0.0),
            (0.0, 0.01),
            (0.01, 0.01),
            (0.01, 0.0),
            (0.0, 0.0),
        ];
        // 0.01° × 0.01° near the equator ≈ 1.24 km².
        assert!((polygon_area(&square) - 1_236_000.0).abs() < 5_000.0);
    }

    #[test]
    fn bounds_checks() {
        let bounds = Bounds::from_points(&[(1.0, 2.0), (3.0, 4.0)]).unwrap();
        assert!(bounds.contains(2.0, 3.0));
        assert!(!bounds.contains(5.0, 3.0));
        assert!((bounds.area() - 4.0).abs() < f64::EPSILON);
    }
}
