// A struct variant with a default field value fails rustfmt's field rewrite
// (FIXME(default_field_values)), so the enum's body is kept as written; the
// header keeps the item's own indent.
#[derive(Default)]
pub enum Bar {
    #[default]
    Foo { bar: S = S,   baz: i32 = 42 + 3 },
}

mod inner {
    #[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
    pub(crate) enum ErrorOutputType<T> {
        /// Output meant for the consumption of humans.
        #[default]
        HumanReadable {
            kind: HumanReadableErrorType = HumanReadableErrorType { no_graphics: false, short: false },
            color_config: ColorConfig = ColorConfig::Auto,
        },
        Json { pretty: bool,  t: T },
    }

    fn  after( ) { }
}

enum Plain { A,   B }
