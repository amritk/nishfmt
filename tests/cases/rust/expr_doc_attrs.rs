// parse_outer_attributes reads doc comments before an expression too.
// rewrite_static's comments span ends at expr.span.lo(), after the
// expression's attributes: a comment there or a doc comment makes the item
// lose a comment, so it is kept as written.
const Y: i32 =
    /// foo
    8;
const Z: i32 = /** foo */ 8;
const W: i32 = #[a] // c
 8;
const V: i32 = #[a]   8;
fn  f() { let x = /** comment */ 47; g(/// d
 8); x += /** d */ 1; }
