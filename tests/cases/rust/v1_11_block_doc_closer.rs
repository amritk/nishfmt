// rustfmt 1.11.0 (light_rewrite_comment): a block comment's line that starts
// with `*` gets one space before it, at column 0 too, to align with the `*` of
// `/*` (1.10.0 kept the whitespace char before it, none at column 0).
pub mod outer {
    /**First comment.
*/
    pub struct Inner {
        pub octets: Vec<u8>,
    }
}

/*
* A comment whose stars start the line.
	* And one after a tab.
*/
fn  g( ) {}
