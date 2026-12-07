// A foreign fn with a body (rustc's parser takes it): its `attrs` hold the
// body's inner attributes, so rustfmt's attribute rewrite prints them before
// the fn, and with no outer attribute the item is pushed from the inner one,
// after the fn's header, which goes out again first. nishfmt writes the
// outer attributes only, and the inner ones stay in the body.
extern {
    fn weird_extern() {
        #![print_target_and_args_consume(tenth)]
    }
}

extern "C" {
    #[outer]
    fn with_outer() {
        #![inner]
    }
    fn  plain( ) { }
}
