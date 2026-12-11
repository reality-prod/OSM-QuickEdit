//! Deterministic vector geometry primitives shared by the editor and WASM core.

const EARTH_RADIUS_M: f64 = 6_371_008.8;

fn project(point: (f64, f64), origin: (f64, f64), cos_lat: f64) -> (f64, f64) {
    (
        (point.1 - origin.1).to_radians() * EARTH_RADIUS_M * cos_lat,
        (point.0 - origin.0).to_radians() * EARTH_RADIUS_M,
    )
}

fn point_segment_distance_squared(p: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let dx = b.0 - a.0;
    let dy = b.1 - a.1;
    let length_squared = dx * dx + dy * dy;
    let t = if length_squared <= f64::EPSILON {
        0.0
    } else {
        (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / length_squared).clamp(0.0, 1.0)
    };
    (p.0 - a.0 - t * dx).powi(2) + (p.1 - a.1 - t * dy).powi(2)
}

/// Ray-casting point-in-polygon test. Points are (latitude, longitude); boundary is inside.
pub fn point_in_polygon(point: (f64, f64), ring: &[(f64, f64)]) -> bool {
    if ring.len() < 3 || !point.0.is_finite() || !point.1.is_finite() {
        return false;
    }

    let mean_lat = ring.iter().map(|p| p.0).sum::<f64>() / ring.len() as f64;
    let cos_lat = mean_lat.to_radians().cos();
    let origin = ring[0];
    let projected_point = project(point, origin, cos_lat);
    let projected_ring: Vec<(f64, f64)> = ring
        .iter()
        .map(|&vertex| project(vertex, origin, cos_lat))
        .collect();

    let mut inside = false;
    for (index, a) in projected_ring.iter().copied().enumerate() {
        let b = projected_ring[(index + 1) % projected_ring.len()];

        if point_segment_distance_squared(projected_point, a, b) <= 1e-12 {
            return true;
        }

        if (a.1 > projected_point.1) != (b.1 > projected_point.1) {
            let crossing_x =
                (b.0 - a.0) * (projected_point.1 - a.1) / (b.1 - a.1) + a.0;
            if projected_point.0 < crossing_x {
                inside = !inside;
            }
        }
    }

    inside
}

/// Ramer-Douglas-Peucker simplification. Returns original point indices.
/// The first and last points are always retained; tolerance is in metres.
pub fn simplify_polyline_indices(points: &[(f64, f64)], tolerance_m: f64) -> Vec<usize> {
    let count = points.len();
    if count <= 2 || !tolerance_m.is_finite() || tolerance_m <= 0.0 {
        return (0..count).collect();
    }

    let mean_lat = points.iter().map(|p| p.0).sum::<f64>() / count as f64;
    let cos_lat = mean_lat.to_radians().cos();
    let origin = points[0];
    let projected: Vec<(f64, f64)> = points
        .iter()
        .map(|&point| project(point, origin, cos_lat))
        .collect();

    let mut keep = vec![false; count];
    keep[0] = true;
    keep[count - 1] = true;

    let mut stack = vec![(0usize, count - 1)];
    let threshold = tolerance_m * tolerance_m;

    while let Some((start, end)) = stack.pop() {
        if end <= start + 1 {
            continue;
        }

        let mut farthest = 0.0;
        let mut farthest_index = None;
        for (index, point) in projected.iter().copied().enumerate().take(end).skip(start + 1) {
            let distance = point_segment_distance_squared(
                point,
                projected[start],
                projected[end],
            );
            if distance > farthest {
                farthest = distance;
                farthest_index = Some(index);
            }
        }

        if farthest > threshold {
            if let Some(index) = farthest_index {
                keep[index] = true;
                stack.push((start, index));
                stack.push((index, end));
            }
        }
    }

    keep.iter()
        .enumerate()
        .filter_map(|(index, retained)| retained.then_some(index))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn point_in_polygon_handles_inside_outside_and_boundary() {
        let ring = [
            (0.0, 0.0),
            (0.0, 0.01),
            (0.01, 0.01),
            (0.01, 0.0),
        ];
        assert!(point_in_polygon((0.005, 0.005), &ring));
        assert!(!point_in_polygon((0.02, 0.005), &ring));
        assert!(point_in_polygon((0.0, 0.005), &ring));
        assert!(!point_in_polygon((0.0, 0.0), &[]));
    }

    #[test]
    fn simplify_keeps_endpoints_and_removes_near_collinear_vertices() {
        let line = [
            (0.0, 0.0),
            (0.0003333, 0.001),
            (0.0007, 0.002),
            (0.001, 0.003),
        ];
        let indices = simplify_polyline_indices(&line, 0.2);
        assert_eq!(indices.first(), Some(&0));
        assert_eq!(indices.last(), Some(&3));
        assert!(indices.len() < line.len());
        assert_eq!(
            simplify_polyline_indices(&line, 0.0),
            vec![0, 1, 2, 3]
        );
    }
}
