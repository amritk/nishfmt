# frozen_string_literal: true

# Hash iteration over keys and values.
module Iterating
  def self.allowed
    # rubocop:disable Style/HashEachMethods
    Registry.store.keys.each { |k|  puts k }
    # rubocop:enable Style/HashEachMethods
  end

  def self.thread
    # rubocop:disable Style/HashEachMethods
    Thread.current.keys.each { |k| puts k }
    # rubocop:enable Style/HashEachMethods
  end

  def self.passed
    # rubocop:disable Style/HashEachMethods
    Registry.store.values.each(&:freeze)
    # rubocop:enable Style/HashEachMethods
  end
end
