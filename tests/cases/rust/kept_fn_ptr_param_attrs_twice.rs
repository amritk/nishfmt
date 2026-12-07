// rustfmt starts an unnamed fn pointer param's list item at its type, so a
// block comment after its attributes writes them twice; nishfmt starts it at
// the attributes.
type C = fn(#[a]   /* c */   i32);
