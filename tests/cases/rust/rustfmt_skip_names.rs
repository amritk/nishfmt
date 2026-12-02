#![rustfmt::skip::attributes(crate_attr)]
// SkipContext: the crate's and each item's (visit_item's, not an assoc
// item's) rustfmt::skip::macros/attributes names, kept as written inside it.
#[crate_attr(a,   b)]
fn  c() {}
impl S {
    #[rustfmt::skip::macros(m)]
    fn f() { m!( a ,  b ); }
    #[rustfmt::skip::attributes(foo)]
    #[foo(a,   b)]
    fn g() {}
}
#[rustfmt::skip::macros(m, a::n, "lit", k = 1, j(x))]
impl T {
    fn f() { m!( a ,  b ); n!( a ,  b ); a::n!( a ,  b ); k!( a ,  b ); j!( a ,  b ); lit!( a ,  b ); }
}
fn  outer() {
    #![rustfmt::skip::macros(inner)]
    inner!( a ,  b );
    fn  nested() { inner!( a ,  b ); }
    #[rustfmt::skip::macros(stm)]
    let x = stm!( a ,  b );
    #[rustfmt::skip::macros(itm)]
    fn  itm_fn() { itm!( a ,  b ); }
    itm!( a ,  b );
}
mod m {
    #![rustfmt::skip::macros(mm)]
    #![rustfmt::skip::attributes(derive)]
    #[derive(A)]
    #[derive(B)]
    struct X;
    fn  f() { mm!( a ,  b ); }
}
#[derive(A)]
#[derive(B)]
struct Y;
trait Tr {
    #[rustfmt::skip::macros(t)]
    fn f() { t!( a ,  b ); }
}
#[rustfmt::skip::attributes(doc, allow)]
#[allow(a,  b)]
/// doc
#[doc = "x"]
#[r#allow(a,  b)]
fn  dd() {}
#[rustfmt::skip::macros(vec)]
fn  v() { let a = vec![ 1 ,2 ]; }
#[rustfmt::skip::macros(m)]
macro_rules! foo { () => { m!( a ,  b ) }; }
#[rustfmt::skip::macros(m)]
const  C: i32 = m!( a ,  b );
