# frozen_string_literal: true

# Doc.
class D
  # rubocop:disable Lint/UnusedMethodArgument
  def call(value, &blk)
    value
  end
  # rubocop:enable Lint/UnusedMethodArgument

  def other(value, &blk)
    value
  end
end
