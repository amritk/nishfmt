// The code check reads a doc comment by its non-whitespace text: rustfmt
// re-indents a block doc comment's lines.
mod m {
        /** a
          * b */
        fn f() {}
}
