# frozen_string_literal: true

# Errors under the compact style.
module CompactRaising
  def self.exploded
    # rubocop:disable Style/RaiseArgs
    raise  ArgumentError, 'reported'
    # rubocop:enable Style/RaiseArgs
  end

  def self.compact
    # rubocop:disable Style/RaiseArgs
    raise ArgumentError.new('fine')
    # rubocop:enable Style/RaiseArgs
  end

  def self.options
    # rubocop:disable Style/RaiseArgs
    raise build(key: 1), 'fine'
    # rubocop:enable Style/RaiseArgs
  end

  def self.alone
    # rubocop:disable Style/RaiseArgs
    raise ArgumentError
    # rubocop:enable Style/RaiseArgs
  end
end
