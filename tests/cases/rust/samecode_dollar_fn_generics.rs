// The `(` after `fn $name<..>` and `struct $name<..>` opens a list, whose trailing comma may go.
macro_rules! m {
    ($name:ident) => {
        pub fn $name<S: Into<Span>>(
            span: S,
        ) -> $name {
        }
        struct $name<T>((T,),);
    };
}
