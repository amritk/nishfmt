func makeParamNestedBound(@GenericContainer<Int>.Maker
                          fn: () -> ()) {}
func q(@escaping
       a: () -> ()) {}
func t(x: Int, @Maker
       fn: () -> ()) {}
