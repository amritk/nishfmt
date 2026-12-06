struct S: Equatable {
  let a: Int

  // MARK: - Equatable

  // Compares a.
  static func == (lhs: S, rhs: S) -> Bool {
    lhs.a == rhs.a
  }

  // MARK: - Other
  func z() {}
}
