// format_extern writes an ABI string's value between quotes, which for a
// value holding a `"` or a `\` is other code (`extern "a"b"`); nishfmt keeps
// those literals as written, and writes the rest by their value.
extern "a\"b" fn  f1() {}
extern r#"a"b"# fn f2() {}
extern "a\\b" fn f3() {}
extern r"a\b" fn  f4() {}
extern "a\tb" fn f5() {}
extern r"C-unwind" fn f6() {}
