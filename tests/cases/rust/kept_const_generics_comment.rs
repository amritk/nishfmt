// rustfmt 1.11.0 formats a const's generics over the span from its name to its
// type, so a comment after the generics comes out before a second colon
// (`const Z<T> : /* c */: u32`), which does not parse: nishfmt keeps such a
// const as written, and formats the rest.
impl X {
    const Z: /* c */ u32 = 1+2;
    const W<T>: /* c */ u32 = 1+2;
    const V /* c */ : u32 = 1+2;
    const Y<T /* c */>: u32 = 1+2;
}
fn  f( ) {}
