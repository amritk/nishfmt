// rewrite_macro catches a panic: the macro is kept as written (here the
// reuse impl's inverted span), and the rest is formatted. Inside a macro the
// closure takes no synthetic block, so rustfmt drops the loop's inner
// attribute, as loop bodies drop them; nishfmt keeps it.
#![feature(fn_delegation)]
fn  f( ) {
    format!("{}", || { reuse impl   Trait for S { self.0 } });
    let v = vec![|| { while c {
        #![a]
        y;
    }}];
    g(|| { #[a] while c {
        y;
    }});
    trait  E = Eq;
}
