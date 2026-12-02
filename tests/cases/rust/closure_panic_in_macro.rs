// rewrite_macro catches a panic: the macro is kept as written (here the
// reuse impl's inverted span), and the rest is formatted. Inside a macro the
// closure takes no synthetic block, so the loop's inner attribute is just
// dropped, as loop bodies drop them.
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
