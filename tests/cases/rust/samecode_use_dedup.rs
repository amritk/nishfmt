// The code check counts a path written twice in one use tree once
// (UseTree::normalize).
use a::{b, c::d, b};
fn  f( ) {}
