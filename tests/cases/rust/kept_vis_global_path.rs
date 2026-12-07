// rustfmt's format_visibility joins the path's segments, and a global path
// loses its `::`; nishfmt keeps it.
pub(in ::a::b) fn  f( ) {}
