// rustc rejects a range after `&` but `...` (ban_pat_range_if_ambiguous).
// `&1..=2` is laid out as `&1...2` is, but `..` has no form of its width
// that rustc takes.
fn  f() { match x { &1..2 => {} } }
