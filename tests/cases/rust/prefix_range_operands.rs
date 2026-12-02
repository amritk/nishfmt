// parse_expr_prefix_common: a unary operator's or a borrow's operand may
// be a prefix range.
fn  f() {
    let reference = &..0;
    let r2 = &&..0;
    let r3 = &mut ..=x + 1;
    let r4 = !..a;
    let r5 = -..;
    let r6 = *..b.c;
    let r7 = &..0 + 1;
    let r8 = &..;
    f(&..x, &mut ..);
    let r9 = & ..   0 .. 1;
}
