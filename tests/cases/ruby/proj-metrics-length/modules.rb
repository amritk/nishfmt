# frozen_string_literal: true

# rubocop:disable Metrics/ModuleLength
# A hash folded, its parentheses omitted.
module AtMax
  # one
  setup(
    a: 1,
    b: 2,
    c: 3
  )
  TEXT  = <<~DOC
    one
    two
  DOC
  A = 1
  B = 2
  C = 3
  D = 4
  E = 5
end
# rubocop:enable Metrics/ModuleLength

# rubocop:disable Metrics/ModuleLength
# One line more.
module OverMax
  # one
  # two
  setup(
    a: 1,
    b: 2,
    c: 3
  )
  TEXT  = <<~DOC
    one
    two
  DOC
  A = 1
  B = 2
  C = 3
  D = 4
  E = 5
end
# rubocop:enable Metrics/ModuleLength

# rubocop:disable Metrics/ModuleLength
# Nine lines: the hash fills its parentheses, so none are omitted.
module OpenParen
  # one
  # two
  setup(a: 1,
        b: 2,
        c: 3)
  TEXT  = <<~DOC
    one
    two
  DOC
  A = 1
  B = 2
  C = 3
  D = 4
  E = 5
end
# rubocop:enable Metrics/ModuleLength
