// rustfmt 1.11.0 (pop_expr_chain) adds parentheses around a closure that
// receives a field access or `.await` too, not only a method call.
async fn f() {
    || 1.. .method();
    || 1.. .field;
    || 1.. .await;
    || 1.. .x.y();
    || x  .field;
}
