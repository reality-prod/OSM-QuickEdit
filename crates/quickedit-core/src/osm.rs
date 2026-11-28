//! Typed OSM primitives and an in-memory graph shared with the TypeScript editor.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub type Tags = BTreeMap<String, String>;
pub type Id = i64;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Meta {
    pub version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changeset: Option<Id>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uid: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visible: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Element {
    Node {
        id: Id,
        lat: f64,
        lon: f64,
        tags: Tags,
        #[serde(flatten)]
        meta: Meta,
    },
    Way {
        id: Id,
        nodes: Vec<Id>,
        tags: Tags,
        #[serde(flatten)]
        meta: Meta,
    },
    Relation {
        id: Id,
        members: Vec<Member>,
        tags: Tags,
        #[serde(flatten)]
        meta: Meta,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Member {
    #[serde(rename = "type")]
    pub kind: String,
    // TypeScript calls this `ref`; older Rust fixtures used `ref_id`.
    #[serde(rename = "ref", alias = "ref_id")]
    pub ref_id: Id,
    #[serde(default)]
    pub role: String,
}

impl Element {
    pub fn id(&self) -> Id {
        match self {
            Element::Node { id, .. } | Element::Way { id, .. } | Element::Relation { id, .. } => {
                *id
            }
        }
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Element::Node { .. } => "node",
            Element::Way { .. } => "way",
            Element::Relation { .. } => "relation",
        }
    }

    pub fn version(&self) -> u32 {
        match self {
            Element::Node { meta, .. }
            | Element::Way { meta, .. }
            | Element::Relation { meta, .. } => meta.version,
        }
    }

    pub fn tags(&self) -> &Tags {
        match self {
            Element::Node { tags, .. }
            | Element::Way { tags, .. }
            | Element::Relation { tags, .. } => tags,
        }
    }

    pub fn tags_mut(&mut self) -> &mut Tags {
        match self {
            Element::Node { tags, .. }
            | Element::Way { tags, .. }
            | Element::Relation { tags, .. } => tags,
        }
    }

    pub fn key(&self) -> String {
        format!("{}/{}", self.kind(), self.id())
    }

    pub fn is_closed(&self) -> bool {
        match self {
            Element::Way { nodes, .. } => nodes.first() == nodes.last() && !nodes.is_empty(),
            _ => false,
        }
    }

    pub fn set_version(&mut self, version: u32) {
        match self {
            Element::Node { meta, .. }
            | Element::Way { meta, .. }
            | Element::Relation { meta, .. } => meta.version = version,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Graph {
    elements: BTreeMap<String, Element>,
}

impl Graph {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn insert(&mut self, element: Element) {
        self.elements.insert(element.key(), element);
    }

    pub fn get(&self, kind: &str, id: Id) -> Option<&Element> {
        self.elements.get(&format!("{kind}/{id}"))
    }

    pub fn remove(&mut self, kind: &str, id: Id) -> Option<Element> {
        self.elements.remove(&format!("{kind}/{id}"))
    }

    pub fn values(&self) -> impl Iterator<Item = &Element> {
        self.elements.values()
    }

    pub fn len(&self) -> usize {
        self.elements.len()
    }

    pub fn is_empty(&self) -> bool {
        self.elements.is_empty()
    }

    pub fn parent_ways(&self, node_id: Id) -> Vec<&Element> {
        self.values()
            .filter(
                |element| matches!(element, Element::Way { nodes, .. } if nodes.contains(&node_id)),
            )
            .collect()
    }

    pub fn from_json(json: &str) -> Result<Self, serde_json::Error> {
        let elements: Vec<Element> = serde_json::from_str(json)?;
        let mut graph = Self::new();
        for element in elements {
            graph.insert(element);
        }
        Ok(graph)
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.elements.values().collect::<Vec<_>>())
            .unwrap_or_else(|_| "[]".into())
    }
}

pub fn new_node(id: Id, lat: f64, lon: f64) -> Element {
    Element::Node {
        id,
        lat,
        lon,
        tags: Tags::new(),
        meta: Meta::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graph_keys_and_lookup() {
        let mut graph = Graph::new();
        graph.insert(new_node(-1, 51.5, -0.1));
        assert_eq!(graph.len(), 1);
        assert!(graph.get("node", -1).is_some());
        assert!(graph.get("node", 1).is_none());
        assert_eq!(graph.get("node", -1).unwrap().kind(), "node");
    }

    #[test]
    fn json_roundtrip() {
        let mut graph = Graph::new();
        graph.insert(new_node(42, 1.0, 2.0));
        let json = graph.to_json();
        let restored = Graph::from_json(&json).expect("valid json");
        assert_eq!(restored, graph);
    }

    #[test]
    fn parent_ways() {
        let mut graph = Graph::new();
        graph.insert(new_node(1, 0.0, 0.0));
        graph.insert(Element::Way {
            id: 2,
            nodes: vec![1, 3],
            tags: Tags::new(),
            meta: Meta::default(),
        });
        assert_eq!(graph.parent_ways(1).len(), 1);
        assert!(graph.parent_ways(99).is_empty());
    }
}
