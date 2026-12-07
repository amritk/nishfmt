// format_trait recovers a comment from the first `/` in the item: before the
// name it writes the code after the comment twice (rustfmt#6160), and after
// generics it drops it. nishfmt keeps the trait as written.
pub /* c */ trait T {}
pub(crate) /* c */ trait U<A> { fn f(); }
trait /* c */ V {}
pub trait W<A> /* c */ {}
fn  g( ) {}
