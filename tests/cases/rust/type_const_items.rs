// parse_item_kind: `type const` is a const item of ConstItemKind::TypeConst,
// which StaticParts writes with the prefix `type const`.
type  const FOO: i32 = 2;
pub type const X<T>: u8 = 1;
trait T { type  const A: u8; type const B: u8 = 1; }
impl S { default type const A: u8 = 1; final type const B: u8 = 2; }
