//! Compute the difference between a server baseline and the edited graph.
use crate::osm::{Element, Graph};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum Change {
    Create { element: Element },
    Update { element: Element },
    Delete { element: Element },
}

impl Change {
    pub fn element(&self) -> &Element {
        match self {
            Change::Create { element }
            | Change::Update { element }
            | Change::Delete { element } => element,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Summary {
    pub created: usize,
    pub updated: usize,
    pub deleted: usize,
    pub total: usize,
}

fn same_element(a: &Element, b: &Element) -> bool {
    serde_json::to_string(a).ok() == serde_json::to_string(b).ok()
}

/// Creates first, updates second, deletes last — the order required for upload.
/// Net-zero edits (created then deleted, or changed back) are suppressed.
pub fn diff(base: &Graph, head: &Graph) -> Vec<Change> {
    let mut created = Vec::new();
    let mut updated = Vec::new();
    let mut deleted = Vec::new();

    for element in head.values() {
        match base.get(element.kind(), element.id()) {
            None => created.push(Change::Create {
                element: element.clone(),
            }),
            Some(original) if !same_element(original, element) => updated.push(Change::Update {
                element: element.clone(),
            }),
            Some(_) => {}
        }
    }

    for element in base.values() {
        match head.get(element.kind(), element.id()) {
            None => {
                // A negative-id object that was created and then undone never reaches the server.
                if element.id() < 0 {
                    continue;
                }
                deleted.push(Change::Delete {
                    element: element.clone(),
                })
            }
            Some(_) => {}
        }
    }

    let order = |element: &Element| match element {
        Element::Node { .. } => 0,
        Element::Way { .. } => 1,
        Element::Relation { .. } => 2,
    };
    created.sort_by_key(|change| order(change.element()));
    updated.sort_by_key(|change| order(change.element()));
    deleted.sort_by_key(|change| -order(change.element()));

    created.into_iter().chain(updated).chain(deleted).collect()
}

pub fn summary(changes: &[Change]) -> Summary {
    let mut result = Summary {
        total: changes.len(),
        ..Summary::default()
    };
    for change in changes {
        match change {
            Change::Create { .. } => result.created += 1,
            Change::Update { .. } => result.updated += 1,
            Change::Delete { .. } => result.deleted += 1,
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::osm::{new_node, Element, Graph, Meta, Tags};

    #[test]
    fn detects_create_update_delete() {
        let mut base = Graph::new();
        base.insert(new_node(1, 0.0, 0.0));
        base.insert(Element::Way {
            id: 2,
            nodes: vec![1],
            tags: Tags::new(),
            meta: Meta::default(),
        });
        let mut head = base.clone();
        head.insert(new_node(1, 0.0, 0.001));
        head.remove("way", 2);
        head.insert(new_node(-1, 1.0, 1.0));

        let changes = diff(&base, &head);
        assert_eq!(
            summary(&changes),
            Summary {
                created: 1,
                updated: 1,
                deleted: 1,
                total: 3
            }
        );
        assert!(matches!(changes[0], Change::Create { .. }));
        assert!(matches!(changes[2], Change::Delete { .. }));
    }

    #[test]
    fn net_zero_edits_are_suppressed() {
        let base = Graph::new();
        let mut head = base.clone();
        head.insert(new_node(-1, 1.0, 1.0));
        head.remove("node", -1);
        assert!(diff(&base, &head).is_empty());
    }

    #[test]
    fn identical_graphs_have_no_changes() {
        let mut graph = Graph::new();
        graph.insert(new_node(1, 1.0, 1.0));
        assert!(diff(&graph, &graph.clone()).is_empty());
    }
}
