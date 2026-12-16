# frozen_string_literal: true

# Blocks each side of BlockLength's Max: 5, comments counted.

# rubocop:disable Metrics/BlockLength
[1].each do |x|
  a  = x
  # one
  b = 2
  # two
  a + b
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
[2].each do |x|
  a  = x
  # one
  b = 2
  # two
  # three
  a + b
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
[3].map do |x|
  total  = sum(
    x,
    2,
    3,
    4
  )
  total + 1
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
[4].map do |x|
  total  = [
    x,
    2,
    3,
    4
  ]
  total.sum
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
configure do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
Builder.setup do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
Other.setup do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
setup do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
build(1, 2).setup do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
items_each do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
refine String do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/BlockLength

# rubocop:disable Metrics/BlockLength
Any.tagged do
  a  = 1
  b = 2
  c = 3
  d = 4
  e = 5
  a + b + c + d + e
end
# rubocop:enable Metrics/BlockLength
