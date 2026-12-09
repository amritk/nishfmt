// rustfmt 1.11.0's format_function_type looks for the parameter list from
// the end of the binder (decl_span), so a `(` in the binder is not taken for
// it (1.10.0 looked from the start of the whole type).
type FnNo = for<#[cfg_attr(FALSE, unknown)] 'a> fn( );
