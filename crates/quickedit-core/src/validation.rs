//! JOSM/iD-inspired validation rules shared with the TypeScript fallback.
use crate::osm::{Element, Graph};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Error,
    Warning,
    Info,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ElementRef {
    #[serde(rename = "type")]
    pub kind: String,
    pub id: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Issue {
    pub id: String,
    pub severity: Severity,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    pub refs: Vec<ElementRef>,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bounds {
    pub min_lat: f64,
    pub min_lon: f64,
    pub max_lat: f64,
    pub max_lon: f64,
}

impl Issue {
    fn new(
        id: String,
        severity: Severity,
        message: String,
        detail: Option<&str>,
        refs: Vec<ElementRef>,
    ) -> Self {
        Self {
            id,
            severity,
            message,
            detail: detail.map(str::to_string),
            refs,
        }
    }
}

fn element_ref(kind: &str, id: i64) -> ElementRef {
    ElementRef {
        kind: kind.to_string(),
        id,
    }
}

fn is_used_by_relation(graph: &Graph, kind: &str, id: i64) -> bool {
    graph.values().any(|element| {
        matches!(element, Element::Relation { members, .. }
            if members.iter().any(|member| member.kind == kind && member.ref_id == id))
    })
}

/// OSM node coordinates must be finite WGS84 latitude/longitude values.
fn valid_coordinates(lat: f64, lon: f64) -> bool {
    lat.is_finite()
        && lon.is_finite()
        && (-90.0..=90.0).contains(&lat)
        && (-180.0..=180.0).contains(&lon)
}

/// Ignore malformed download bounds rather than emitting misleading edge warnings.
fn valid_bounds(bounds: &Bounds) -> bool {
    bounds.min_lat.is_finite()
        && bounds.min_lon.is_finite()
        && bounds.max_lat.is_finite()
        && bounds.max_lon.is_finite()
        && (-90.0..=90.0).contains(&bounds.min_lat)
        && (-90.0..=90.0).contains(&bounds.max_lat)
        && (-180.0..=180.0).contains(&bounds.min_lon)
        && (-180.0..=180.0).contains(&bounds.max_lon)
        && bounds.min_lat < bounds.max_lat
        && bounds.min_lon < bounds.max_lon
}

/// Keep the same angular edge tolerance as the TypeScript fallback so both
/// validators report identical issues for the same graph and bounds.
fn is_near_bounds_edge(lat: f64, lon: f64, bounds: &Bounds) -> bool {
    const EDGE_MARGIN_DEGREES: f64 = 0.00005;

    if !valid_coordinates(lat, lon) || !valid_bounds(bounds) {
        return false;
    }

    lat <= bounds.min_lat + EDGE_MARGIN_DEGREES
        || lat >= bounds.max_lat - EDGE_MARGIN_DEGREES
        || lon <= bounds.min_lon + EDGE_MARGIN_DEGREES
        || lon >= bounds.max_lon - EDGE_MARGIN_DEGREES
}

/// Validate the graph. Rule IDs, severities, messages and ordering intentionally
/// mirror src/core/validation.ts so WASM and the TS fallback are interchangeable.
pub fn validate(graph: &Graph, bounds: Option<&Bounds>) -> Vec<Issue> {
    let mut issues = Vec::new();

    for element in graph.values() {
        for key in element.tags().keys() {
            if key.trim().is_empty()
                || key.chars().any(char::is_whitespace)
                || key.encode_utf16().count() > 255
                || key.starts_with('=')
            {
                issues.push(Issue::new(
                    format!("invalid-key-{}-{}", element.key(), key),
                    Severity::Error,
                    format!(
                        "Invalid tag key “{key}” on {} #{}.",
                        element.kind(),
                        element.id().abs()
                    ),
                    Some("Tag keys must be non-empty and must not contain spaces."),
                    vec![element_ref(element.kind(), element.id())],
                ));
            }
        }
    }

    for element in graph.values() {
        match element {
            Element::Node {
                id, lat, lon, tags, ..
            } => {
                let used_by_way = !graph.parent_ways(*id).is_empty();
                let used_by_relation = is_used_by_relation(graph, "node", *id);
                if !used_by_way && !used_by_relation && tags.is_empty() {
                    issues.push(Issue::new(
                        format!("orphan-node-{id}"),
                        Severity::Warning,
                        "Unconnected, untagged node.".into(),
                        Some("Connect it to a way, add tags, or delete it."),
                        vec![element_ref("node", *id)],
                    ));
                }
                if !valid_coordinates(*lat, *lon) {
                    issues.push(Issue::new(
                        format!("invalid-coordinates-{id}"),
                        Severity::Error,
                        "Node coordinates are outside valid WGS84 bounds.".into(),
                        None,
                        vec![element_ref("node", *id)],
                    ));
                } else if let Some(bounds) = bounds {
                    if is_near_bounds_edge(*lat, *lon, bounds) {
                        issues.push(Issue::new(
                            format!("edge-node-{id}"),
                            Severity::Info,
                            "Node lies at the edge of the downloaded area.".into(),
                            Some("Check beyond the boundary before connecting features."),
                            vec![element_ref("node", *id)],
                        ));
                    }
                }
            }
            Element::Way {
                id, nodes, tags, ..
            } => {
                if nodes.len() < 2 {
                    issues.push(Issue::new(
                        format!("short-way-{id}"),
                        Severity::Error,
                        format!("Way {} has fewer than two nodes.", id.abs()),
                        None,
                        vec![element_ref("way", *id)],
                    ));
                }
                for (index, pair) in nodes.windows(2).enumerate() {
                    if pair[0] == pair[1] {
                        issues.push(Issue::new(
                            format!("duplicate-node-{id}-{}", index + 1),
                            Severity::Error,
                            format!("Way {} visits the same node twice in a row.", id.abs()),
                            None,
                            vec![element_ref("way", *id), element_ref("node", pair[0])],
                        ));
                    }
                }
                let missing = nodes
                    .iter()
                    .filter(|node| graph.get("node", **node).is_none())
                    .count();
                if missing > 0 {
                    issues.push(Issue::new(
                        format!("missing-nodes-{id}"),
                        Severity::Error,
                        format!("Way {} references {missing} missing node(s).", id.abs()),
                        Some("Download the missing nodes before uploading this way."),
                        vec![element_ref("way", *id)],
                    ));
                }
                if tags
                    .get("building")
                    .map(|value| !value.is_empty())
                    .unwrap_or(false)
                    && !element.is_closed()
                {
                    issues.push(Issue::new(
                        format!("open-building-{id}"),
                        Severity::Warning,
                        "Building outline is not closed.".into(),
                        Some("The last node should be the same as the first node."),
                        vec![element_ref("way", *id)],
                    ));
                }
                if tags.is_empty() {
                    issues.push(Issue::new(
                        format!("untagged-way/{id}"),
                        Severity::Warning,
                        format!("Untagged way #{}.", id.abs()),
                        Some("What is it? Add tags with a preset so other mappers understand it."),
                        vec![element_ref("way", *id)],
                    ));
                }
                if let Some(highway) = tags.get("highway").filter(|value| !value.is_empty()) {
                    let minor = ["footway", "path", "cycleway", "service", "track", "steps"];
                    if !minor.contains(&highway.as_str())
                        && !tags
                            .get("name")
                            .map(|value| !value.is_empty())
                            .unwrap_or(false)
                        && !tags
                            .get("ref")
                            .map(|value| !value.is_empty())
                            .unwrap_or(false)
                    {
                        issues.push(Issue::new(
                            format!("unnamed-highway-{id}"),
                            Severity::Info,
                            format!("Major {highway} has no name or reference."),
                            None,
                            vec![element_ref("way", *id)],
                        ));
                    }
                }
            }
            Element::Relation {
                id, members, tags, ..
            } => {
                if tags.is_empty() {
                    issues.push(Issue::new(
                        format!("untagged-relation/{id}"),
                        Severity::Warning,
                        format!("Untagged relation #{}.", id.abs()),
                        Some("What is it? Add tags with a preset so other mappers understand it."),
                        vec![element_ref("relation", *id)],
                    ));
                }
                if members.is_empty() {
                    issues.push(Issue::new(
                        format!("empty-relation-{id}"),
                        Severity::Warning,
                        format!("Relation {} has no members.", id.abs()),
                        None,
                        vec![element_ref("relation", *id)],
                    ));
                }
                let missing = members
                    .iter()
                    .filter(|member| graph.get(&member.kind, member.ref_id).is_none())
                    .count();
                if missing > 0 {
                    issues.push(Issue::new(
                        format!("missing-members-{id}"),
                        Severity::Error,
                        format!(
                            "Relation {} references {missing} missing member(s).",
                            id.abs()
                        ),
                        None,
                        vec![element_ref("relation", *id)],
                    ));
                }
                if tags
                    .get("type")
                    .map(|value| value.is_empty())
                    .unwrap_or(true)
                {
                    issues.push(Issue::new(
                        format!("missing-type-{id}"),
                        Severity::Info,
                        format!("Relation {} has no type tag.", id.abs()),
                        None,
                        vec![element_ref("relation", *id)],
                    ));
                }
            }
        }
    }

    for element in graph.values() {
        for (key, value) in element.tags() {
            if ["none", "unknown", "fixme", "todo"]
                .iter()
                .any(|candidate| value.trim().eq_ignore_ascii_case(candidate))
            {
                issues.push(Issue::new(
                    format!("suspicious-{}-{key}", element.key()),
                    Severity::Info,
                    format!("{key}={value} may need a more specific value."),
                    None,
                    vec![element_ref(element.kind(), element.id())],
                ));
            }
            let deprecated = match key.as_str() {
                "created_by" => Some("Use changeset tags instead."),
                "tiger:county" => Some("TIGER import tag; usually not needed on new objects."),
                "source:ref" => Some("Consider a more descriptive source tag."),
                _ => None,
            };
            if deprecated.is_some() {
                issues.push(Issue::new(
                    format!("deprecated-{}-{key}", element.key()),
                    Severity::Info,
                    format!("Tag “{key}” is deprecated."),
                    deprecated,
                    vec![element_ref(element.kind(), element.id())],
                ));
            }
        }
    }

    issues.sort_by(|a, b| a.id.cmp(&b.id));
    issues
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::osm::{new_node, Element, Graph, Member, Meta, Tags};

    #[test]
    fn flags_open_building_and_duplicate_nodes_with_stable_ids() {
        let mut graph = Graph::new();
        graph.insert(new_node(1, 0.0, 0.0));
        graph.insert(new_node(2, 0.0, 1.0));
        graph.insert(Element::Way {
            id: 4,
            nodes: vec![1, 1, 2],
            tags: Tags::from([("building".into(), "yes".into())]),
            meta: Meta::default(),
        });
        let issues = validate(&graph, None);
        assert!(issues.iter().any(|issue| issue.id == "open-building-4"));
        assert!(issues.iter().any(|issue| issue.id == "duplicate-node-4-1"));
    }

    #[test]
    fn reports_missing_nodes_and_relation_members() {
        let mut graph = Graph::new();
        graph.insert(Element::Way {
            id: 8,
            nodes: vec![1, 2],
            tags: Tags::from([("highway".into(), "residential".into())]),
            meta: Meta::default(),
        });
        graph.insert(Element::Relation {
            id: 9,
            members: vec![Member {
                kind: "way".into(),
                ref_id: 99,
                role: String::new(),
            }],
            tags: Tags::from([("type".into(), "route".into())]),
            meta: Meta::default(),
        });
        let issues = validate(&graph, None);
        assert!(issues.iter().any(|issue| issue.id == "missing-nodes-8"));
        assert!(issues.iter().any(|issue| issue.id == "missing-members-9"));
    }

    #[test]
    fn flags_edge_nodes_and_invalid_coordinates() {
        let mut graph = Graph::new();
        // Place node 1 within the validator's 0.00005-degree edge margin.
        graph.insert(new_node(1, -0.99999, 0.0));
        // A node in the center of the same bounds must not be flagged.
        graph.insert(new_node(3, 0.0, 0.0));
        let bounds = Bounds {
            min_lat: -1.0,
            min_lon: -1.0,
            max_lat: 1.0,
            max_lon: 1.0,
        };
        let issues = validate(&graph, Some(&bounds));
        assert!(issues.iter().any(|issue| issue.id == "edge-node-1"));
        assert!(!issues.iter().any(|issue| issue.id == "edge-node-3"));
        graph.insert(new_node(2, 91.0, 0.0));
        assert!(validate(&graph, None)
            .iter()
            .any(|issue| issue.id == "invalid-coordinates-2"));
    }
}
