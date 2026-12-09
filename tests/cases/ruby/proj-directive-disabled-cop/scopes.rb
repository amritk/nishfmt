# frozen_string_literal: true

# Doc.
module C
  def self.a(x) = 1

  # rubocop:enable Lint/UnusedMethodArgument
  def self.b(y) = 2

  # rubocop:disable Lint/UnusedMethodArgument
  def self.c(z) = 3
  # rubocop:enable Lint/UnusedMethodArgument

  def self.d(w, &blk) = 4

  # rubocop:push
  # rubocop:disable Lint/UnusedMethodArgument
  def self.e(v) = 5
  # rubocop:pop

  def self.f(u) = 6
end
