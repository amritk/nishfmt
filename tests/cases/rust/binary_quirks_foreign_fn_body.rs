// A foreign fn with a body (rustc's parser takes it): its `attrs` hold the
// body's inner attributes, so the attribute rewrite prints them before the
// fn, and with no outer attribute the item is pushed from the inner one,
// after the fn's header, which goes out again first.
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
