// rewrite_struct_field writes a field's visibility, name and `:` from the
// AST, which drops a comment among them (rustfmt#6551); nishfmt keeps the
// struct as written.
struct S { a /* c */ : u8 }
struct T { pub /* c */ a: u8, b:   u8 }
struct U(pub /* c */ u8);
fn  g( ) {}
