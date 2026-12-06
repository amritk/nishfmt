extension A {
  @available(*, deprecated, message: "Use g")
  func f() {}

  @available(*, deprecated, message: "Use g")
  func h() {}
}

func k() {
  guard a else { fatalError("no a") }
  guard b else { fatalError("no a") }
  print(a)
}
