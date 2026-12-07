// rustfmt's ForeignItemKind::Static rewrite drops a value (rustfmt#6267),
// which rustc rejects later; nishfmt writes it as an item static's.
extern "C" {   pub   safe static   mut X: u8 =   1; static Y: u8; }
