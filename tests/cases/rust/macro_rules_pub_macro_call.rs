// A branch whose body holds `pub priv_x!();` does not parse (rustc reports
// complain_if_pub_macro), so the definition is kept as written; `pub macro`
// (macros 2.0) is an item that takes a visibility.
macro_rules! pub_x { () => {
    pub priv_x!(); // a comment
}}

pub   macro m2() {}

fn  main( ) { }
