func f() -> Int {
  let a = 1 + 2
  return a // ok
}

func g() -> Int {
  let b /* the sum */ = 3 + 4
  return b
}
