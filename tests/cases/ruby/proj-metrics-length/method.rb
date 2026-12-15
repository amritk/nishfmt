# frozen_string_literal: true

# Methods each side of MethodLength's Max: 5, comments counted.

# rubocop:disable Metrics/MethodLength
def five_with_comments
  a  = 1
  # one
  b = 2
  # two
  a + b
end
# rubocop:enable Metrics/MethodLength

# rubocop:disable Metrics/MethodLength
def six_with_comments
  a  = 1
  # one
  b = 2
  # two
  # three
  a + b
end
# rubocop:enable Metrics/MethodLength

# rubocop:disable Metrics/MethodLength
def folded_array
  list  = [
    1,
    2,
    3,
    4,
    5
  ]
  list.sum
end
# rubocop:enable Metrics/MethodLength

# rubocop:disable Metrics/MethodLength
def folded_heredoc
  text  = <<~TEXT
    one
    two
    three
    four
  TEXT
  text.size
end
# rubocop:enable Metrics/MethodLength

# rubocop:disable Metrics/MethodLength
def unfolded_hash
  map  = {
    a: 1,
    b: 2,
    c: 3,
    d: 4
  }
  map.size
end
# rubocop:enable Metrics/MethodLength

# rubocop:disable Metrics/MethodLength
def allowed_long
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/MethodLength

# rubocop:disable Metrics/MethodLength
def skip_this_one
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/MethodLength

# rubocop:disable Metrics/MethodLength
def not_skip_this
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/MethodLength

# rubocop:disable Metrics/MethodLength, Metrics/BlockLength
define_method(:allowed_long) do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/MethodLength, Metrics/BlockLength

# rubocop:disable Metrics/MethodLength, Metrics/BlockLength
define_method('skip_by_string') do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/MethodLength, Metrics/BlockLength

# rubocop:disable Metrics/MethodLength, Metrics/BlockLength
define_method(:other_long) do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/MethodLength, Metrics/BlockLength
