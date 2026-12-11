//! WebAssembly bridge used by the TypeScript editor, with a pure-TS fallback.
use crate::diff::Change;
use crate::geometry;
use crate::osm::Graph;
use crate::validation;
use crate::vector;
use crate::xml;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn version() -> String {
    concat!(env!("CARGO_PKG_VERSION"), " (Rust + wasm-bindgen)").to_string()
}

#[wasm_bindgen(js_name = pointInPolygon)]
pub fn point_in_polygon_json(
    point_json: &str,
    polygon_json: &str,
) -> Result<bool, JsValue> {
    let point: (f64, f64) = serde_json::from_str(point_json)
        .map_err(|error| JsValue::from_str(&format!("Invalid point: {error}")))?;
    let polygon: Vec<(f64, f64)> = serde_json::from_str(polygon_json)
        .map_err(|error| JsValue::from_str(&format!("Invalid polygon: {error}")))?;
    Ok(vector::point_in_polygon(point, &polygon))
}

#[wasm_bindgen(js_name = simplifyPolylineIndices)]
pub fn simplify_polyline_indices_json(
    points_json: &str,
    tolerance_m: f64,
) -> Result<String, JsValue> {
    let points: Vec<(f64, f64)> = serde_json::from_str(points_json)
        .map_err(|error| JsValue::from_str(&format!("Invalid points: {error}")))?;
    serde_json::to_string(&vector::simplify_polyline_indices(&points, tolerance_m))
        .map_err(|error| JsValue::from_str(&error.to_string()))
}

#[wasm_bindgen(js_name = haversineMeters)]
pub fn haversine_meters(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    geometry::haversine((lat1, lon1), (lat2, lon2))
}

#[wasm_bindgen(js_name = wayLengthMeters)]
pub fn way_length_meters(points_json: &str) -> Result<f64, JsValue> {
    let points: Vec<(f64, f64)> = serde_json::from_str(points_json)
        .map_err(|error| JsValue::from_str(&format!("Invalid points: {error}")))?;
    Ok(geometry::way_length(&points))
}

#[wasm_bindgen(js_name = polygonAreaSquareMeters)]
pub fn polygon_area_square_meters(points_json: &str) -> Result<f64, JsValue> {
    let points: Vec<(f64, f64)> = serde_json::from_str(points_json)
        .map_err(|error| JsValue::from_str(&format!("Invalid points: {error}")))?;
    Ok(geometry::polygon_area(&points))
}

#[wasm_bindgen(js_name = diffJson)]
pub fn diff_json(base_json: &str, head_json: &str) -> Result<String, JsValue> {
    let base =
        Graph::from_json(base_json).map_err(|error| JsValue::from_str(&error.to_string()))?;
    let head =
        Graph::from_json(head_json).map_err(|error| JsValue::from_str(&error.to_string()))?;
    let changes = crate::diff::diff(&base, &head);
    serde_json::to_string(&changes).map_err(|error| JsValue::from_str(&error.to_string()))
}

#[wasm_bindgen(js_name = diffSummaryJson)]
pub fn diff_summary_json(changes_json: &str) -> Result<String, JsValue> {
    let changes: Vec<Change> = serde_json::from_str(changes_json)
        .map_err(|error| JsValue::from_str(&error.to_string()))?;
    serde_json::to_string(&crate::diff::summary(&changes))
        .map_err(|error| JsValue::from_str(&error.to_string()))
}

#[wasm_bindgen(js_name = validateJson)]
pub fn validate_json(graph_json: &str, bounds_json: &str) -> Result<String, JsValue> {
    let graph =
        Graph::from_json(graph_json).map_err(|error| JsValue::from_str(&error.to_string()))?;
    let bounds = if bounds_json.trim().is_empty() {
        None
    } else {
        Some(
            serde_json::from_str::<validation::Bounds>(bounds_json).map_err(|error| {
                JsValue::from_str(&format!("Invalid validation bounds: {error}"))
            })?,
        )
    };
    serde_json::to_string(&validation::validate(&graph, bounds.as_ref()))
        .map_err(|error| JsValue::from_str(&error.to_string()))
}

#[wasm_bindgen(js_name = osmChangeXml)]
pub fn osm_change_xml(changes_json: &str, changeset_id: i64) -> Result<String, JsValue> {
    let changes: Vec<Change> = serde_json::from_str(changes_json)
        .map_err(|error| JsValue::from_str(&error.to_string()))?;
    Ok(xml::osm_change_xml(&changes, changeset_id, "QuickEdit"))
}

#[wasm_bindgen(js_name = changesetXml)]
pub fn changeset_xml(tags_json: &str) -> Result<String, JsValue> {
    let tags =
        serde_json::from_str(tags_json).map_err(|error| JsValue::from_str(&error.to_string()))?;
    Ok(xml::changeset_xml(&tags))
}

#[wasm_bindgen(js_name = parseOsmXml)]
pub fn parse_osm_xml(xml_text: &str) -> Result<String, JsValue> {
    let graph = xml::parse_osm_xml(xml_text).map_err(|error| JsValue::from_str(&error))?;
    Ok(graph.to_json())
}

#[wasm_bindgen(js_name = escapeXml)]
pub fn escape_xml(value: &str) -> String {
    xml::escape_xml(value)
}
