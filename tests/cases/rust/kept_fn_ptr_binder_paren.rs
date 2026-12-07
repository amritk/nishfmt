// rustfmt's format_function_type looks for the parameter list from the start
// of the whole type, so a `(` in the binder is taken for it; nishfmt looks
// from the parameters.
type FnNo = for<#[cfg_attr(FALSE, unknown)] 'a> fn( );
