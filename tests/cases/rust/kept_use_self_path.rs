// UseTree::normalize writes `a::self` as `a` (rustfmt#7138), which changes
// an error (E0429) into an import; nishfmt keeps the `self`.
use  a::b::self;
use a::{c::self,   d};
