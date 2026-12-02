// parse_fn_front_matter (FunctionPtrType) reads `safe` (parse_safety);
// FnPointerCannotBeSafe is AST validation's. format_safety writes it.
type  F = safe fn();
type  G = safe extern "C" fn(i32) -> u8;
type  H = for<'a> safe fn(&'a u8);
type  I = safe;
fn  f(x: safe fn()) -> Box<dyn Fn(safe extern "C" fn())> {}
