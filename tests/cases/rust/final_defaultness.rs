// parse_defaultness: `final` before any item. A fn, a const item and a
// trait impl keep it (format_defaultness); rustfmt drops a type alias's
// (rewrite_type_alias) and an inherent impl's, which nishfmt keeps.
trait Uwu {
    final  type Ovo;
    final  const QwQ: ();
    final  fn  a(&self) {}
    final  async  unsafe fn b(&self);
    pub(crate) final const fn c() {}
}
impl S { final  fn d() {} final type T = u8; final const X: u8 = 1; }
final  impl Tr for S {}
final unsafe impl Tr for S {}
final const impl Tr for S {}
final  impl S {}
final fn  free() {}
final const Y: u8 = 1;
final type Z = u8;
extern "C" { final fn ext(); }
