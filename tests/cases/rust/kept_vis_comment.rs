// rustfmt's format_visibility drops a comment inside `pub(..)`; nishfmt
// keeps the visibility as written.
pub(/* c */ crate) fn  f( ) {}
