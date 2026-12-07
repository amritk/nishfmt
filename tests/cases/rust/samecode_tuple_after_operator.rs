// One-element tuples where an operand starts, whose comma is code: after
// an operator, a keyword, an attribute or a visibility, and after generics
// that a type follows.
struct S(pub(crate) (u8,), #[a] (u8,));
impl<T> (T,) {}

fn tuples() {
    let a = x > (b,);
    let a = x >> ((b,));
    let a = x as Vec<u8> > (b,);
    let a = x < y && z > (b,);
    let a = !(b,);
    let a = #[a] (b,);
    let a = do yeet (b,);
    let a = x..(b,);
    let a = x..return (b,);
    return !((b,));
}

fn  f() {}
