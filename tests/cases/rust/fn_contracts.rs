// parse_contract: rustfmt keeps no node, so the contract is the text between
// the return type and the body. rewrite_fn_base drops it with no return type
// and no body, or before a where clause; nishfmt writes it there too.
fn  a(x: i32) contract_requires { x / 2 > 0 } { x }
fn  b(x: i32) -> i32 contract_requires { x / 2 > 0 } contract_ensures |r| *r > 0 { x }
fn  c<T>(x: T) -> T contract_requires { true } where T: Copy { x }
fn  d<T>(x: T) contract_ensures { |r| true } where T: Copy { x }
trait Tr { fn  e(&self) -> i32 contract_requires { true }; fn  f(&self) contract_requires { true }; }
impl S { fn  g(&self) -> i32 contract_requires { let y = 1; y > 0 } { 1 } }
fn  h() -> i32 /* c */ contract_requires { true } // d
{ 1 }
fn  i() { let contract_requires = 1; let contract_ensures = contract_requires; }
fn  j() -> i32
    contract_requires { true }
    contract_ensures { |r| *r > 0 } { 1 }
