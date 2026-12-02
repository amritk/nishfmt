// nonterminal_may_begin_with: a doc comment begins no expression, type or
// pattern, so a macro argument starting with one is tried only as an item,
// which fails, and the call is kept as written.
m!(
    /// A label.
    #[diagnostic::on_unimplemented(
        note = "consider annotating `{Self}`"
    )]
    AppLabel,
);
fn  f() { m!( /** d */ 1 ); }
