func f() {
    DispatchQueue.main.async( /* label */ execute: { print(1) })
    DispatchQueue.main.async(execute /* colon */ : { print(2) })
}
