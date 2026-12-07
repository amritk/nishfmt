// A const block as a generic arg (check_const_arg's is_mgca_arg) and as a
// module item (ItemKind::ConstBlock, pushed over the item's span: rustfmt
// loses its `pub`, which nishfmt keeps).
fn  f( ) {
    foo::<const {   N + 1 }>( );
    let x: Inner<const {   1 }> = 1;
}
fn g<T>() where T: Trait<const { let a: u8 = 1; 1 }> {}
fn h(_: impl Trait<K = const {   () }>) {}
const {
    assert!(true);
}
pub   const { 1 }
fn  m( ) { const { 1 }; }
