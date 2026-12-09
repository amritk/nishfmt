// rustfmt 1.11.0 (parse_macro_arg) also tries a macro argument that starts
// with a doc comment as an expression, a type and a pattern: the doc comments
// and attributes go on the expression after them.
define_label!(
		/// A strongly-typed class of labels.
		///
		/// More about it.
		#[diagnostic::on_unimplemented(
				note = "consider annotating `{Self}` with `#[derive(ScheduleLabel)]`"
		)]
		ScheduleLabel,
);
foo!(
    /** block doc */ a+b, c
);
foo!(
    /// doc
    #[attr] x   *  y,
);
foo!(/// doc
   struct   X;);
foo!(
    /// doc
    union X { a: u32 }
);
fn main() {
    m!(/// d
       if   a { b } else { c });
}
