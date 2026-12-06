// check_trait_front_matter and parse_item_trait: an impl restriction, then
// `const`, `unsafe`, `auto`; format_trait writes them in that order, and
// format_impl_restriction drops a global path's `::`, which nishfmt keeps.
#![feature(impl_restriction, const_trait_impl, auto_traits)]
pub  impl(crate)   trait A {}
impl(in crate::m)   const unsafe auto trait B {}
pub(crate) impl(self) trait C: Copy { fn  f( ); }
impl(super) unsafe trait D {}
impl(in ::a::b) trait E {}
pub  const unsafe trait F: [const] Clone {}
const  auto trait G {}
unsafe   auto trait H {}
const trait  I = J;
fn  main( ) { assert_eq!(stringify!(pub impl(crate) trait Foo {}), ""); }
