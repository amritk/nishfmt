func f() {
  if a {
    if b, let {
      g()
    }
  }
  if c {
    if d, let x = y {
      g()
    }
  }
}
