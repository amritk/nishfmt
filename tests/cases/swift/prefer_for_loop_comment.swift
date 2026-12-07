func f() {
    items /* subject */ .forEach { item in
        print(item)
    }
    items.forEach /* call */ { item in
        print(item)
    }
    items.forEach { item // element
        in
        print(item)
    }
    pairs.forEach { (a, /* second */ b) in
        print(a, b)
    }
    items.forEach({ // anonymous
        print($0)
    })
}
