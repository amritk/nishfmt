# frozen_string_literal: true

# Errors raised as objects.
module Raising
  def self.compact
    # rubocop:disable Style/RaiseArgs
    raise  CompactError.new('allowed')
    # rubocop:enable Style/RaiseArgs
  end

  def self.namespaced
    # rubocop:disable Style/RaiseArgs
    raise ::Errors::CompactError.new('reported: its const_name is Errors::CompactError')
    # rubocop:enable Style/RaiseArgs
  end

  def self.other
    # rubocop:disable Style/RaiseArgs
    raise OtherError.new('reported')
    # rubocop:enable Style/RaiseArgs
  end
end
