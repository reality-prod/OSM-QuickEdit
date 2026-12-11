//! QuickEdit core: geometry, OSM data, diffs, validation and XML processing.
//! Compiles natively for tests and to WebAssembly for the browser.

pub mod diff;
pub mod geometry;
pub mod osm;
pub mod validation;
pub mod vector;
pub mod wasm;
pub mod xml;

pub use diff::{diff, summary, Change};
pub use geometry::{haversine, polygon_area, way_length, Bounds};
pub use osm::{Element, Graph};
pub use validation::{validate, Issue, Severity};
