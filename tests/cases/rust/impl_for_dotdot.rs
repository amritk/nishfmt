// parse_item_impl: `impl Trait for .. {}` has a TyKind::Dummy self type,
// which rustfmt writes as its snippet.
impl  Trait2 for .. {}
unsafe impl<T> Send for .. where T: Copy { fn  f() {} }
impl  !Send for .. {}
