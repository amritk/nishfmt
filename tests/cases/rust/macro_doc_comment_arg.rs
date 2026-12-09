// parse_macro_arg (rustfmt 1.11.0): a macro argument that starts with a doc
// comment is tried as an expression too (nonterminal_may_begin_with alone
// sends it to the item parse only), with the doc comments as its attributes.
m!(
    /// A label.
    #[diagnostic::on_unimplemented(
        note = "consider annotating `{Self}`"
    )]
    AppLabel,
);
fn  f() { m!( /** d */ 1 ); }
