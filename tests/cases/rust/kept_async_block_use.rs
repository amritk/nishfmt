// rustfmt's ExprKind::Gen rewrite drops an async block's `use` capture
// clause; nishfmt keeps it.
fn f() {
    let c = async use {   1 };
}
