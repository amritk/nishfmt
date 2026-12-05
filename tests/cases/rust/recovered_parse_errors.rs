// Errors that rustc reports and goes on from, with the tree it builds for the
// same file with another name, label or range of the same width there: a
// reserved word as a name (parse_ident) or a label (KeywordLabel), a keyword
// lifetime (KeywordLifetime), `..=` after `&` or `box`. rustfmt rejects the
// file, and nishfmt formats it as rustfmt formats that file. In a macro
// argument or a macro_rules body rustfmt takes the error as a parse failure
// and keeps the code as written.
use  foo as self;
use bar::{b, a as match};
extern crate  baz as fn;
fn  match<'let, _, const fn: u8>(x: &'let u8) {
    'static: loop { break 'static ; }
    '_: loop { continue '_; }
    loop { continue 'fn; }
    42._;
    x.fn(1,2);
    x . loop;
    S { match: 1, fn : 2 };
    let S { match: y , .. } = z;
    match w { &1..=2 => {} , box 3..=4 => {} _ => {} }
    m!(x . fn);
    n!(&'let  u8);
}
struct  match<T>(T);
enum  fn { A }
trait  loop {}
mod  if {}
type  while = u8;
const  for: u8 = 1;
static  in: u8 = 1;
macro_rules!  try { () => { loop { break ; } }; }
macro_rules!  m { () => { 'fn: loop { break  'fn; } }; }
reuse  a::{b as fn};
