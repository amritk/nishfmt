// has_name sees `r#derive` as `derive`, and format_derive writes `derive`;
// format_extern writes the ABI's unescaped value, where nishfmt keeps a raw
// or escaped ABI string as written.
#[r#derive(r#Debug,   Clone)]
struct Test2(#[allow(dead_code)] u32);

extern "\x43" fn c_abi_escaped() {}
extern "\u{43}" fn c_abi_unicode() {}
extern r"C" fn c_abi_raw() {}
extern "sys\
          tem" fn continued() {}
type F = extern "\x43" fn(  u8);
extern "\x43" { fn  f(); }
