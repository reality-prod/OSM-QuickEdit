//! OSM XML reading and OsmChange writing for API v0.6.
use crate::diff::Change;
use crate::osm::{Element, Graph, Id, Member, Meta, Tags};
use quick_xml::events::Event;
use quick_xml::reader::Reader;
use std::borrow::Cow;

pub fn escape_xml(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn attr<'a>(event: &'a quick_xml::events::BytesStart<'a>, name: &str) -> Option<String> {
    event
        .attributes()
        .filter_map(Result::ok)
        .find(|attribute| attribute.key.as_ref() == name)
        .and_then(|attribute| {
            attribute
                .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                .ok()
        })
        .map(|value: Cow<'_, str>| value.into_owned())
}

fn meta_from(attrs: &quick_xml::events::BytesStart<'_>) -> Meta {
    Meta {
        version: attr(attrs, "version")
            .and_then(|v| v.parse().ok())
            .unwrap_or(0),
        changeset: attr(attrs, "changeset").and_then(|v| v.parse().ok()),
        timestamp: attr(attrs, "timestamp"),
        user: attr(attrs, "user"),
        uid: attr(attrs, "uid").and_then(|v| v.parse().ok()),
        visible: attr(attrs, "visible").map(|v| v == "true"),
    }
}

fn start_element(event: &quick_xml::events::BytesStart<'_>) -> Option<Element> {
    let id: Id = attr(event, "id")?.parse().ok()?;
    let meta = meta_from(event);
    match event.name().as_ref() {
        "node" => Some(Element::Node {
            id,
            lat: attr(event, "lat")?.parse().ok()?,
            lon: attr(event, "lon")?.parse().ok()?,
            tags: Tags::new(),
            meta,
        }),
        "way" => Some(Element::Way {
            id,
            nodes: Vec::new(),
            tags: Tags::new(),
            meta,
        }),
        "relation" => Some(Element::Relation {
            id,
            members: Vec::new(),
            tags: Tags::new(),
            meta,
        }),
        _ => None,
    }
}

fn handle_start(
    event: &quick_xml::events::BytesStart<'_>,
    empty: bool,
    current: &mut Option<Element>,
    graph: &mut Graph,
) {
    match event.name().as_ref() {
        "node" | "way" | "relation" => {
            if let Some(element) = start_element(event) {
                *current = Some(element);
                if empty {
                    if let Some(element) = current.take() {
                        graph.insert(element);
                    }
                }
            }
        }
        "tag" => {
            if let Some(element) = current.as_mut() {
                if let (Some(key), Some(value)) = (attr(event, "k"), attr(event, "v")) {
                    element.tags_mut().insert(key, value);
                }
            }
        }
        "nd" => {
            if let Some(Element::Way { nodes, .. }) = current.as_mut() {
                if let Some(reference) = attr(event, "ref").and_then(|v| v.parse().ok()) {
                    nodes.push(reference);
                }
            }
        }
        "member" => {
            if let Some(Element::Relation { members, .. }) = current.as_mut() {
                if let Some(reference) = attr(event, "ref").and_then(|v| v.parse().ok()) {
                    members.push(Member {
                        kind: attr(event, "type").unwrap_or_else(|| "node".into()),
                        ref_id: reference,
                        role: attr(event, "role").unwrap_or_default(),
                    });
                }
            }
        }
        _ => {}
    }
}

/// Parse an <osm> document (bbox download, element fetch, etc.).
pub fn parse_osm_xml(xml: &str) -> Result<Graph, String> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut graph = Graph::new();
    let mut current: Option<Element> = None;

    loop {
        match reader.read_event() {
            Ok(Event::Start(event)) => handle_start(&event, false, &mut current, &mut graph),
            Ok(Event::Empty(event)) => handle_start(&event, true, &mut current, &mut graph),
            Ok(Event::End(event)) => {
                if matches!(event.name().as_ref(), "node" | "way" | "relation") {
                    if let Some(element) = current.take() {
                        graph.insert(element);
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(error) => return Err(format!("Invalid OSM XML: {error}")),
            _ => {}
        }
    }
    Ok(graph)
}

fn tags_to_xml(tags: &Tags, indent: &str) -> String {
    tags.iter()
        .map(|(key, value)| {
            format!(
                "{indent}<tag k=\"{}\" v=\"{}\"/>",
                escape_xml(key),
                escape_xml(value)
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn element_to_xml(
    element: &Element,
    indent: &str,
    include_version: bool,
    changeset: Id,
) -> String {
    let version = if include_version {
        format!(" version=\"{}\"", element.version())
    } else {
        String::new()
    };
    let meta = format!("id=\"{}\"{version} changeset=\"{changeset}\"", element.id());
    let tag_xml = tags_to_xml(element.tags(), &format!("{indent}  "));
    match element {
        Element::Node { lat, lon, .. } => {
            let inner = if tag_xml.is_empty() {
                String::new()
            } else {
                format!("\n{tag_xml}\n{indent}")
            };
            format!("{indent}<node {meta} lat=\"{lat:.7}\" lon=\"{lon:.7}\">{inner}</node>")
        }
        Element::Way { nodes, .. } => {
            let nds = nodes
                .iter()
                .map(|id| format!("{indent}  <nd ref=\"{id}\"/>"))
                .collect::<Vec<_>>()
                .join("\n");
            let body = [nds, tag_xml]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            let inner = if body.is_empty() {
                String::new()
            } else {
                format!("\n{body}\n{indent}")
            };
            format!("{indent}<way {meta}>{inner}</way>")
        }
        Element::Relation { members, .. } => {
            let members_xml = members
                .iter()
                .map(|member| {
                    format!(
                        "{indent}  <member type=\"{}\" ref=\"{}\" role=\"{}\"/>",
                        escape_xml(&member.kind),
                        member.ref_id,
                        escape_xml(&member.role)
                    )
                })
                .collect::<Vec<_>>()
                .join("\n");
            let body = [members_xml, tag_xml]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            let inner = if body.is_empty() {
                String::new()
            } else {
                format!("\n{body}\n{indent}")
            };
            format!("{indent}<relation {meta}>{inner}</relation>")
        }
    }
}

pub fn osm_change_xml(changes: &[Change], changeset_id: Id, generator: &str) -> String {
    let mut sections = Vec::new();
    for action in ["create", "modify", "delete"] {
        let selected: Vec<&Change> = changes
            .iter()
            .filter(|change| {
                matches!(
                    (change, action),
                    (Change::Create { .. }, "create")
                        | (Change::Update { .. }, "modify")
                        | (Change::Delete { .. }, "delete")
                )
            })
            .collect();
        if selected.is_empty() {
            continue;
        }
        let elements = selected
            .iter()
            .map(|change| {
                element_to_xml(change.element(), "    ", action != "create", changeset_id)
            })
            .collect::<Vec<_>>()
            .join("\n");
        let attribute = if action == "delete" {
            " if-unused=\"true\""
        } else {
            ""
        };
        sections.push(format!(
            "  <{action}{attribute}>\n{elements}\n  </{action}>"
        ));
    }
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<osmChange version=\"0.6\" generator=\"{}\">\n{}\n</osmChange>",
        escape_xml(generator),
        sections.join("\n")
    )
}

pub fn changeset_xml(tags: &Tags) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<osm version=\"0.6\" generator=\"QuickEdit\">\n  <changeset>\n{}\n  </changeset>\n</osm>",
        tags_to_xml(tags, "    ")
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"<?xml version="1.0"?>
    <osm version="0.6">
      <node id="1" version="3" lat="51.5" lon="-0.1" timestamp="2024-01-01T00:00:00Z">
        <tag k="amenity" v="bench"/>
      </node>
      <node id="2" version="1" lat="51.5001" lon="-0.1001"/>
      <way id="3" version="2">
        <nd ref="1"/><nd ref="2"/>
        <tag k="highway" v="footway"/>
      </way>
      <relation id="4" version="1">
        <member type="way" ref="3" role="outer"/>
        <tag k="type" v="multipolygon"/>
      </relation>
    </osm>"#;

    #[test]
    fn parses_nodes_ways_relations_and_tags() {
        let graph = parse_osm_xml(SAMPLE).expect("valid xml");
        assert_eq!(graph.len(), 4);
        match graph.get("node", 1).unwrap() {
            Element::Node { tags, meta, .. } => {
                assert_eq!(tags.get("amenity").map(String::as_str), Some("bench"));
                assert_eq!(meta.version, 3);
                assert_eq!(meta.timestamp.as_deref(), Some("2024-01-01T00:00:00Z"));
            }
            _ => panic!("expected node"),
        }
        match graph.get("way", 3).unwrap() {
            Element::Way { nodes, .. } => assert_eq!(nodes, &vec![1, 2]),
            _ => panic!("expected way"),
        }
        match graph.get("relation", 4).unwrap() {
            Element::Relation { members, .. } => assert_eq!(members[0].role, "outer"),
            _ => panic!("expected relation"),
        }
    }

    #[test]
    fn escapes_and_orders_changes() {
        let mut node = crate::osm::new_node(-1, 0.0, 0.0);
        node.tags_mut().insert("name".into(), "A & B <test>".into());
        let changes = vec![Change::Create { element: node }];
        let xml = osm_change_xml(&changes, 42, "QuickEdit");
        assert!(xml.contains("&amp; B &lt;test&gt;"));
        assert!(xml.contains("<create>"));
        assert!(!xml.contains("version=\"0\""));
    }

    #[test]
    fn rejects_broken_xml() {
        assert!(parse_osm_xml("<osm><node id='1'").is_err());
    }
}
