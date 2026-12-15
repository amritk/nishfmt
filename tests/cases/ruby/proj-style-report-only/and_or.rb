# frozen_string_literal: true

# Semantic operators outside conditions.
module Operators
  def self.both(left, right)
    # rubocop:disable Style/AndOr
    left.valid?  and right.valid?
    # rubocop:enable Style/AndOr
  end

  def self.either(left, right)
    # rubocop:disable Style/AndOr
    left.valid? || right.valid?
    # rubocop:enable Style/AndOr
  end
end
