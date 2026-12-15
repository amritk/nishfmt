# frozen_string_literal: true

# rubocop:disable Metrics/ClassLength
# Eight lines: comments counted, the array as one.
class AtMax
  # one
  # two
  LIST  = [
    1,
    2,
    3
  ].freeze
  A = 1
  B = 2
  C = 3
  D = 4
  E = 5
end
# rubocop:enable Metrics/ClassLength

# rubocop:disable Metrics/ClassLength
# Nine lines.
class OverMax
  # one
  # two
  # three
  LIST  = [
    1,
    2,
    3
  ].freeze
  A = 1
  B = 2
  C = 3
  D = 4
  E = 5
end
# rubocop:enable Metrics/ClassLength
