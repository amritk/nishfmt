// `::m` has a `{{root}}` segment in rustc, so rewrite_macro_name prints
// the path with pprust, `::` and all.
mod inner {
    ::exported!(  );
    crate::exported!();
    fn f() { ::m!(S,   x); }
}
