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

fn parse_attr<T>(event: &quick_xml::events::BytesStart<'_>, name: &str) -> Result<Option<T>, String>
where
    T: std::str::FromStr,
    T::Err: std::fmt::Display,
{
    attr(event, name)
        .map(|raw| {
            raw.parse::<T>().map_err(|error| {
                format!("Invalid OSM XML: attribute {name} has an invalid value ({error}).")
            })
        })
        .transpose()
}

fn meta_from(attrs: &quick_xml::events::BytesStart<'_>) -> Result<Meta, String> {
    let visible = match attr(attrs, "visible").as_deref() {
        Some("true") => Some(true),
        Some("false") => Some(false),
        Some(_) => return Err("Invalid OSM XML: visible must be true or false.".into()),
        None => None,
    };
    Ok(Meta {
        version: parse_attr::<u32>(attrs, "version")?.unwrap_or(0),
        changeset: parse_attr::<Id>(attrs, "changeset")?,
        timestamp: attr(attrs, "timestamp"),
        user: attr(attrs, "user"),
        uid: parse_attr::<u64>(attrs, "uid")?,
        visible,
    })
}
fn is_primitive(name: &[u8]) -> bool {
    name == b"node" || name == b"way" || name == b"relation"
}

fn start_element(event: &quick_xml::events::BytesStart<'_>) -> Result<Element, String> {
    let name = String::from_utf8_lossy(event.name().as_ref()).into_owned();
    let id: Id = attr(event, "id")
        .ok_or_else(|| format!("Invalid OSM XML: {name} is missing id."))?
        .parse()
        .map_err(|_| format!("Invalid OSM XML: {name} has an invalid id."))?;
    let meta = meta_from(event)?;
    match event.name().as_ref() {
        b"node" => {
            let lat: f64 = attr(event, "lat")
                .ok_or_else(|| format!("Invalid OSM XML: node {id} is missing lat."))?
                .parse()
                .map_err(|_| format!("Invalid OSM XML: node {id} has an invalid lat."))?;
            let lon: f64 = attr(event, "lon")
                .ok_or_else(|| format!("Invalid OSM XML: node {id} is missing lon."))?
                .parse()
                .map_err(|_| format!("Invalid OSM XML: node {id} has an invalid lon."))?;
            if !lat.is_finite() || !lon.is_finite() || lat.abs() > 90.0 || lon.abs() > 180.0 {
                return Err(format!(
                    "Invalid OSM XML: node {id} has coordinates outside WGS84 bounds."
                ));
            }
            Ok(Element::Node {
                id,
                lat,
                lon,
                tags: Tags::new(),
                meta,
            })
        }
        b"way" => Ok(Element::Way {
            id,
            nodes: Vec::new(),
            tags: Tags::new(),
            meta,
        }),
        b"relation" => Ok(Element::Relation {
            id,
            members: Vec::new(),
            tags: Tags::new(),
            meta,
        }),
        _ => Err(format!("Invalid OSM XML: unsupported primitive <{name}>.")),
    }
}

fn handle_child(
    event: &quick_xml::events::BytesStart<'_>,
    current: &mut Option<Element>,
) -> Result<(), String> {
    match event.name().as_ref() {
        b"tag" => {
            let element = current
                .as_mut()
                .ok_or_else(|| "Invalid OSM XML: tag outside an element.".to_string())?;
            let key =
                attr(event, "k").ok_or_else(|| "Invalid OSM XML: tag is missing k.".to_string())?;
            let value =
                attr(event, "v").ok_or_else(|| "Invalid OSM XML: tag is missing v.".to_string())?;
            element.tags_mut().insert(key, value);
        }
        b"nd" => {
            let Some(Element::Way { nodes, .. }) = current.as_mut() else {
                return Err("Invalid OSM XML: nd outside a way.".into());
            };
            let reference = attr(event, "ref")
                .ok_or_else(|| "Invalid OSM XML: nd is missing ref.".to_string())?
                .parse()
                .map_err(|_| "Invalid OSM XML: nd has an invalid ref.".to_string())?;
            nodes.push(reference);
        }
        b"member" => {
            let Some(Element::Relation { members, .. }) = current.as_mut() else {
                return Err("Invalid OSM XML: member outside a relation.".into());
            };
            let kind = attr(event, "type")
                .ok_or_else(|| "Invalid OSM XML: member is missing type.".to_string())?;
            if !matches!(kind.as_str(), "node" | "way" | "relation") {
                return Err(format!(
                    "Invalid OSM XML: invalid relation member type {kind}."
                ));
            }
            let ref_id = attr(event, "ref")
                .ok_or_else(|| "Invalid OSM XML: member is missing ref.".to_string())?
                .parse()
                .map_err(|_| "Invalid OSM XML: member has an invalid ref.".to_string())?;
            members.push(Member {
                kind,
                ref_id,
                role: attr(event, "role").unwrap_or_default(),
            });
        }
        other => {
            let name = String::from_utf8_lossy(other).into_owned();
            return Err(format!(
                "Invalid OSM XML: unexpected <{name}> inside an OSM primitive."
            ));
        }
    }
    Ok(())
}

/// Parse a standard OSM document. Reject malformed primitives and stray XML
/// rather than silently returning a partial graph.
pub fn parse_osm_xml(xml: &str) -> Result<Graph, String> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut graph = Graph::new();
    let mut current: Option<Element> = None;
    let mut depth = 0usize;
    let mut root_seen = false;
    let mut root_closed = false;

    loop {
        match reader.read_event() {
            Ok(Event::Start(event)) => {
                if depth == 0 {
                    if root_seen || event.name().as_ref() != b"osm" {
                        return Err("Invalid OSM XML: expected a single <osm> root element.".into());
                    }
                    root_seen = true;
                    depth = 1;
                } else {
                    depth += 1;
                    if depth == 2 && is_primitive(event.name().as_ref()) {
                        if current.is_some() {
                            return Err(
                                "Invalid OSM XML: nested OSM primitives are not allowed.".into()
                            );
                        }
                        current = Some(start_element(&event)?);
                    } else if depth == 3 {
                        handle_child(&event, &mut current)?;
                    }
                }
            }
            Ok(Event::Empty(event)) => {
                if depth == 0 {
                    if root_seen || event.name().as_ref() != b"osm" {
                        return Err("Invalid OSM XML: expected a single <osm> root element.".into());
                    }
                    root_seen = true;
                    root_closed = true;
                } else if depth == 1 && is_primitive(event.name().as_ref()) {
                    let element = start_element(&event)?;
                    if graph.get(element.kind(), element.id()).is_some() {
                        return Err(format!(
                            "Invalid OSM XML: duplicate {} ID {}.",
                            element.kind(),
                            element.id()
                        ));
                    }
                    graph.insert(element);
                } else if depth == 2 {
                    handle_child(&event, &mut current)?;
                }
            }
            Ok(Event::End(event)) => {
                if depth == 0 {
                    return Err("Invalid OSM XML: unexpected closing element.".into());
                }
                if depth == 2 && is_primitive(event.name().as_ref()) {
                    let element = current.take().ok_or_else(|| {
                        "Invalid OSM XML: primitive ended without a start element.".to_string()
                    })?;
                    if graph.get(element.kind(), element.id()).is_some() {
                        return Err(format!(
                            "Invalid OSM XML: duplicate {} ID {}.",
                            element.kind(),
                            element.id()
                        ));
                    }
                    graph.insert(element);
                }
                if depth == 1 && event.name().as_ref() == b"osm" {
                    root_closed = true;
                }
                depth -= 1;
            }
            Ok(Event::Eof) => break,
            Err(error) => return Err(format!("Invalid OSM XML: {error}")),
            _ => {}
        }
    }
    if !root_seen || !root_closed || depth != 0 || current.is_some() {
        return Err("Invalid OSM XML: document has an incomplete <osm> root or primitive.".into());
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
        let mut selected: Vec<&Change> = changes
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
        selected.sort_by_key(|change| {
            let rank = match change.element().kind() {
                "node" => 0,
                "way" => 1,
                _ => 2,
            };
            if action == "delete" {
                2 - rank
            } else {
                rank
            }
        });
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
    #[test]
    fn rejects_wrong_roots_missing_attributes_invalid_coordinates_and_duplicate_ids() {
        assert!(parse_osm_xml("<not-osm/>").is_err());
        assert!(parse_osm_xml("<osm><node id='1' lon='0'/></osm>").is_err());
        assert!(parse_osm_xml("<osm><way id='1'><nd/></way></osm>").is_err());
        assert!(parse_osm_xml("<osm><node id='1' lat='NaN' lon='0'/></osm>").is_err());
        assert!(parse_osm_xml(
            "<osm><node id='1' lat='0' lon='0'/><node id='1' lat='1' lon='1'/></osm>"
        )
        .is_err());
    }

    #[test]
    fn sorts_primitives_in_dependency_order_inside_osm_change_sections() {
        let node = crate::osm::new_node(-1, 0.0, 0.0);
        let way = Element::Way {
            id: -2,
            nodes: vec![-1, -1],
            tags: Tags::new(),
            meta: Meta::default(),
        };
        let relation = Element::Relation {
            id: -3,
            members: vec![Member {
                kind: "way".into(),
                ref_id: -2,
                role: String::new(),
            }],
            tags: Tags::new(),
            meta: Meta::default(),
        };
        let changes = vec![
            Change::Create {
                element: relation.clone(),
            },
            Change::Create {
                element: way.clone(),
            },
            Change::Create {
                element: node.clone(),
            },
            Change::Delete { element: node },
            Change::Delete { element: way },
            Change::Delete { element: relation },
        ];
        let xml = osm_change_xml(&changes, 42, "QuickEdit");
        let create = xml
            .split("<create>")
            .nth(1)
            .unwrap()
            .split("</create>")
            .next()
            .unwrap();
        let delete = xml
            .split("<delete if-unused=\"true\">")
            .nth(1)
            .unwrap()
            .split("</delete>")
            .next()
            .unwrap();
        let node_at = create.find("<node ").unwrap();
        let way_at = create.find("<way ").unwrap();
        let relation_at = create.find("<relation ").unwrap();
        assert!(node_at < way_at && way_at < relation_at);
        let relation_at = delete.find("<relation ").unwrap();
        let way_at = delete.find("<way ").unwrap();
        let node_at = delete.find("<node ").unwrap();
        assert!(relation_at < way_at && way_at < node_at);
    }
}
