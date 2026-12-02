// parse_pat_with_range_pat parses a range after `&` and `box` too, and
// ban_pat_range_if_ambiguous lets the `...` form through.
fn  f() { match x { &1...2 => {} box a...b => {} &-1...C::D | &X...Y => {} _ => {} } }
