// The code check takes `pub(in crate)` for `pub(crate)` (format_visibility).
pub(in crate) fn  f( ) {}
pub(in self) struct S;
pub(in super) const X: u8 = 1;
