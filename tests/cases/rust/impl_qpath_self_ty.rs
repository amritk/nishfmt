// parse_item_impl: generics only where choose_generics_over_qpath says so;
// otherwise `<` starts a qualified path.
impl <I8<{i8::MIN}> as Identity>::Identity { fn f() {} }
impl  <T as Tr>::A {}
impl <Vec<u8>>::X {}
impl < T > S<T> {}
impl <S> ::a::B for C {}
