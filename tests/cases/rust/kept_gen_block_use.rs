// rustfmt's ExprKind::Gen rewrite drops a gen block's `use` capture clause;
// nishfmt keeps it.
#![feature(gen_blocks)]
fn f() {
    let a = gen use {   1 };
}
