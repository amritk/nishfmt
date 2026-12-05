// A reserved word is no shorthand field (parse_expr_field takes it with
// parse_ident_common, which does not recover): rustc drops the field.
fn  f( ) { S { fn }; }
