func f() {
    DispatchQueue.main.async(execute: { // inside
        print(1)
    })
    items.map({ $0 + 1 }) // after
}
