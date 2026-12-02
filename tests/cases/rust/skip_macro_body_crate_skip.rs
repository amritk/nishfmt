// rustfmt writes this macro body to its own stdout (format_snippet takes it
// as stdin and echo_back_stdin echoes it), ahead of the formatted file.
macro_rules! m {
    () => {
        #![rustfmt::skip]
        fn  g() {}  
    };
}
fn  x() {}
