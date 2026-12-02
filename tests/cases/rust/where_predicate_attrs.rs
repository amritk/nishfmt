// parse_where_clause_common: outer attributes before each predicate, which
// the predicate's span leaves out; rewrite puts each on its own line
// (inline_attribute_width is 0) or keeps a comment after the last.
fn  f<T, U>() where #[cfg(a)] T: Copy, #[cfg(b)] #[cfg(c)] U: Clone {}
fn  g<'a, T>() where
    #[cfg(a)] // c1
    'a: 'static,
    #[cfg(b)] /* c2 */ T: Copy,
    /// doc
    T: Clone,
    /** doc2 */ T: Send,
{}
struct S<T> where #[cfg(x)] T: Copy { a: T }
trait Tr { type A<T> where #[cfg(x)] T: Copy; fn f<T>() where #[cfg(y)] for<'a> &'a T: Copy, #[doc = "x"] T: Clone; }
impl<T> Tr for T where #[cfg(x)] T:  Copy, #[cfg(all(feature = "a_very_long_feature_name", feature = "another_very_long_feature_name_here"))] T: Clone {}
fn h<T>() where /* before */ #[cfg(a)] T: Copy {}
struct S<T>(T) where #[cfg(a)] T: Copy;
enum E<T> where #[cfg(a)] T: Copy, { A(T) }
union U<T> where #[cfg(a)] T: Copy { a: T }
type X<T> where #[cfg(a)] T: Copy = T;
