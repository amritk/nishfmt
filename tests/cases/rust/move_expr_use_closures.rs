// `move(expr)` (rewrite_call of `move`), and `use` closures (CaptureBy::Use,
// is_use_closure: a statement may start with one).
#![feature(move_expr, ergonomic_clones)]
fn  f( ) {
    let y = move( x );
    let c = || move({ x });
    foo(use || { foo(use || { work(a) }) });
    let x = use || { use || { Foo } };
    let z = use |a|   a + 1;
    use std::mem;
}
