//! JOSM/iD-inspired validation rules, implemented over the typed graph.
use crate::osm::{Element, Graph};
use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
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

pub fn validate(graph: &Graph) -> Vec<Issue> {
    let mut issues = Vec::new();

    for element in graph.values() {
        for key in element.tags().keys() {
            if key.trim().is_empty() || key.contains(char::is_whitespace) || key.starts_with('=') {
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
                let used_by_way = graph.parent_ways(*id).iter().any(|_| true);
                let is_orphan = !used_by_way && tags.is_empty();
                if is_orphan && element.version() > 0 {
                    issues.push(Issue::new(
                        format!("orphan-node-{id}"),
                        Severity::Warning,
                        "Unconnected, untagged node.".into(),
                        Some("Connect it to a way, add tags, or delete it."),
                        vec![element_ref("node", *id)],
                    ));
                }
                if !lat.is_finite() || !lon.is_finite() || lat.abs() > 90.0 || lon.abs() > 180.0 {
                    issues.push(Issue::new(
                        format!("invalid-coordinates-{id}"),
                        Severity::Error,
                        "Node coordinates are outside valid WGS84 bounds.".into(),
                        None,
                        vec![element_ref("node", *id)],
                    ));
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
                for pair in nodes.windows(2) {
                    if pair[0] == pair[1] {
                        issues.push(Issue::new(
                            format!("duplicate-node-{id}-{}", pair[0]),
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
                        Some("Download the missing nodes before uploading."),
                        vec![element_ref("way", *id)],
                    ));
                }
                if tags.contains_key("building") && !element.is_closed() {
                    issues.push(Issue::new(
                        format!("open-building-{id}"),
                        Severity::Warning,
                        "Building outline is not closed.".into(),
                        Some("The last node should be the same as the first node."),
                        vec![element_ref("way", *id)],
                    ));
                }
                if tags.is_empty() && element.version() > 0 {
                    issues.push(Issue::new(
                        format!("untagged-way-{id}"),
                        Severity::Warning,
                        format!("Untagged way #{}.", id.abs()),
                        None,
                        vec![element_ref("way", *id)],
                    ));
                }
            }
            Element::Relation {
                id, members, tags, ..
            } => {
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
                if !tags.contains_key("type") {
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

    issues.sort_by(|a, b| a.id.cmp(&b.id));
    issues
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::osm::{new_node, Element, Graph, Meta, Tags};

    #[test]
    fn flags_open_building() {
        let mut graph = Graph::new();
        graph.insert(new_node(1, 0.0, 0.0));
        graph.insert(new_node(2, 0.0, 1.0));
        graph.insert(new_node(3, 1.0, 1.0));
        graph.insert(Element::Way {
            id: 4,
            nodes: vec![1, 2, 3],
            tags: Tags::from([("building".into(), "yes".into())]),
            meta: Meta::default(),
        });
        let issues = validate(&graph);
        assert!(issues.iter().any(|issue| issue.id == "open-building-4"));
    }

    #[test]
    fn flags_duplicate_nodes() {
        let mut graph = Graph::new();
        graph.insert(new_node(1, 0.0, 0.0));
        graph.insert(Element::Way {
            id: 2,
            nodes: vec![1, 1],
            tags: Tags::new(),
            meta: Meta::default(),
        });
        assert!(validate(&graph)
            .iter()
            .any(|issue| issue.id.starts_with("duplicate-node-2")));
    }
}
