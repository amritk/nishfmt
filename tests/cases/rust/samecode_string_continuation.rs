// The code check leaves out the whitespace after a string's line
// continuation, which rustfmt re-indents in a macro's arguments.
fn f() {
	if x {
		warn!(
			target: T,
			"aaaa \
			 bbbb {x}",
		);
	}
}
