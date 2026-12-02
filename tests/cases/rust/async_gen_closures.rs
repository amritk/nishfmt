// parse_closure_expr: parse_coroutine_kind reads `async`, `async gen` or
// `gen` (edition 2024); rewrite_closure_fn_decl writes each.
fn  f() {
    let _ = async  gen || {};
    let _ = async gen move |x| x;
    let _ = static gen || {};
    let _ = static async gen move || {};
}
